"""Admin / Assessor portal endpoints."""

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import create_admin_token, get_current_admin, verify_password
from app.database import get_db
from app.models import Admin, Assessment, BatchLink, CompanyProfile, Curriculum
from app.schemas import (
    AdminLoginRequest,
    AdminTokenResponse,
    AssessmentCreateRequest,
    AssessmentReportDetailOut,
    AssessmentSummaryOut,
    BatchLinkCreateRequest,
    BatchLinkOut,
    CodingSubmissionOut,
    CompanyProfileCreateRequest,
    CompanyProfileOut,
    CompanyProfileUpdateRequest,
    CurriculumCreateTextRequest,
    CurriculumOut,
    FinalReportOut,
    InterviewTurnOut,
    ResumeUploadResponse,
)
from app.services.gemini_service import parse_resume_text, parse_syllabus_to_topics
from app.services.pdf_parser import extract_text_from_pdf

router = APIRouter(prefix="/api/admin", tags=["Admin"])


def _to_assessment_summary(a: Assessment) -> AssessmentSummaryOut:
    return AssessmentSummaryOut(
        id=a.id,
        invite_token=a.invite_token,
        batch_link_id=a.batch_link_id,
        candidate_name=a.candidate_name,
        candidate_email=a.candidate_email,
        interviewer_name=a.interviewer_name,
        status=a.status,
        duration_minutes=a.duration_minutes,
        academic_year=a.academic_year,
        custom_topics_text=a.custom_topics_text,
        custom_company_name=a.custom_company_name,
        evaluation_weights=a.evaluation_weights or {},
        assessment_mode=a.assessment_mode,
        oa_pattern=a.oa_pattern,
        negative_marking=a.negative_marking,
        oa_exam_state_json=a.oa_exam_state_json or {},
        auto_completed_reason=str((a.session_state_json or {}).get("auto_completed_reason") or ""),
        max_violations=a.max_violations,
        integrity_violations_count=a.integrity_violations_count,
        proctoring_events=a.proctoring_events or [],
        curriculum_title=a.curriculum.title if a.curriculum else "",
        company_name=(a.custom_company_name or "").strip() or (a.company_profile.name if a.company_profile else ""),
        started_at=a.started_at,
        completed_at=a.completed_at,
        readiness_score=a.final_report.readiness_score if a.final_report else None,
        token_usage_log=a.token_usage_log
        or {"total_input_tokens": 0, "total_output_tokens": 0, "compiler_runs_count": 0},
    )


@router.post("/login", response_model=AdminTokenResponse)
async def admin_login(
    payload: AdminLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> AdminTokenResponse:
    """Authenticate an admin user and issue a Bearer JWT."""
    result = await db.execute(select(Admin).where(Admin.email == payload.email.lower().strip()))
    admin = result.scalar_one_or_none()
    if admin is None or not verify_password(payload.password, admin.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    token = create_admin_token(admin.id, admin.email)
    return AdminTokenResponse(access_token=token, admin_email=admin.email)


@router.get("/company-profiles", response_model=list[CompanyProfileOut])
@router.get("/companies", response_model=list[CompanyProfileOut])
async def list_company_profiles(
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[CompanyProfileOut]:
    result = await db.execute(select(CompanyProfile).order_by(CompanyProfile.is_preset.asc(), CompanyProfile.id.asc()))
    return [CompanyProfileOut.model_validate(c) for c in result.scalars().all()]


@router.post("/company-profiles", response_model=CompanyProfileOut, status_code=status.HTTP_201_CREATED)
@router.post("/companies", response_model=CompanyProfileOut, status_code=status.HTTP_201_CREATED)
async def create_company_profile(
    payload: CompanyProfileCreateRequest,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileOut:
    """Create a custom Company Calibration Profile."""
    existing = (
        await db.execute(select(CompanyProfile).where(CompanyProfile.name == payload.name.strip()))
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="A company profile with this name already exists.")

    comp = CompanyProfile(
        name=payload.name.strip(),
        style_prompt=payload.style_prompt.strip(),
        custom_notes=payload.custom_notes.strip(),
        is_preset=False,
        oa_exam_weight=payload.oa_exam_weight,
        dsa_weight=payload.dsa_weight,
        machine_coding_lld_weight=payload.machine_coding_lld_weight,
        cs_fundamentals_weight=payload.cs_fundamentals_weight,
        system_design_weight=payload.system_design_weight,
        debugging_code_review_weight=payload.debugging_code_review_weight,
        behavioral_weight=payload.behavioral_weight,
    )
    db.add(comp)
    await db.commit()
    await db.refresh(comp)
    return CompanyProfileOut.model_validate(comp)


@router.put("/company-profiles/{profile_id}", response_model=CompanyProfileOut)
@router.put("/companies/{profile_id}", response_model=CompanyProfileOut)
async def update_company_profile_weights(
    profile_id: int,
    payload: CompanyProfileUpdateRequest,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileOut:
    """Update percentage weights and notes on a Company Profile."""
    comp = await db.get(CompanyProfile, profile_id)
    if comp is None:
        raise HTTPException(status_code=404, detail="Company profile not found.")
    if payload.name is not None:
        comp.name = payload.name.strip()
    if payload.style_prompt is not None:
        comp.style_prompt = payload.style_prompt.strip()
    if payload.custom_notes is not None:
        comp.custom_notes = payload.custom_notes.strip()
    comp.oa_exam_weight = payload.oa_exam_weight
    comp.dsa_weight = payload.dsa_weight
    comp.machine_coding_lld_weight = payload.machine_coding_lld_weight
    comp.cs_fundamentals_weight = payload.cs_fundamentals_weight
    comp.system_design_weight = payload.system_design_weight
    comp.debugging_code_review_weight = payload.debugging_code_review_weight
    comp.behavioral_weight = payload.behavioral_weight
    await db.commit()
    await db.refresh(comp)
    return CompanyProfileOut.model_validate(comp)


@router.delete("/company-profiles/{profile_id}", status_code=status.HTTP_204_NO_CONTENT)
@router.delete("/companies/{profile_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_company_profile(
    profile_id: int,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a company profile if not currently linked to existing assessments/batches."""
    comp = await db.get(CompanyProfile, profile_id)
    if comp is None:
        raise HTTPException(status_code=404, detail="Company profile not found.")
    linked = (
        await db.execute(select(Assessment.id).where(Assessment.company_profile_id == profile_id).limit(1))
    ).scalar_one_or_none()
    if linked is not None:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete a company profile that is referenced by existing assessments.",
        )
    await db.delete(comp)
    await db.commit()


@router.get("/curricula", response_model=list[CurriculumOut])
async def list_curricula(
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[CurriculumOut]:
    result = await db.execute(
        select(Curriculum).order_by(Curriculum.is_preset.desc(), Curriculum.created_at.desc())
    )
    return [CurriculumOut.model_validate(c) for c in result.scalars().all()]


@router.post("/curricula/from-text", response_model=CurriculumOut, status_code=status.HTTP_201_CREATED)
async def create_curriculum_from_text(
    payload: CurriculumCreateTextRequest,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> CurriculumOut:
    """Parse pasted syllabus / job description text into structured interview topics."""
    topics = await parse_syllabus_to_topics(payload.title, payload.raw_source_text)
    curriculum = Curriculum(
        title=payload.title.strip(),
        is_preset=False,
        raw_source_text=payload.raw_source_text.strip(),
        parsed_topics_json=topics,
    )
    db.add(curriculum)
    await db.commit()
    await db.refresh(curriculum)
    return CurriculumOut.model_validate(curriculum)


@router.post("/curricula/from-pdf", response_model=CurriculumOut, status_code=status.HTTP_201_CREATED)
async def create_curriculum_from_pdf(
    title: str = Form(...),
    file: UploadFile = File(...),
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> CurriculumOut:
    """Extract text from an uploaded syllabus/JD PDF and parse into structured topics."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid PDF file.")

    file_bytes = await file.read()
    raw_text = extract_text_from_pdf(file_bytes)
    if not raw_text:
        raise HTTPException(status_code=400, detail="Could not extract text from the uploaded PDF.")

    topics = await parse_syllabus_to_topics(title, raw_text)
    curriculum = Curriculum(
        title=title.strip(),
        is_preset=False,
        raw_source_text=raw_text,
        parsed_topics_json=topics,
    )
    db.add(curriculum)
    await db.commit()
    await db.refresh(curriculum)
    return CurriculumOut.model_validate(curriculum)


@router.post("/upload-resume", response_model=ResumeUploadResponse)
async def upload_candidate_resume(
    file: UploadFile = File(...),
    _: Admin = Depends(get_current_admin),
) -> ResumeUploadResponse:
    """Extract and structure candidate resume details from a PDF upload."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a PDF resume.")

    file_bytes = await file.read()
    raw_text = extract_text_from_pdf(file_bytes)
    if not raw_text:
        raise HTTPException(status_code=400, detail="Unable to extract readable text from resume PDF.")

    parsed = await parse_resume_text(raw_text)
    return ResumeUploadResponse(raw_text=raw_text, parsed=parsed)


@router.post("/assessments", response_model=AssessmentSummaryOut, status_code=status.HTTP_201_CREATED)
async def create_assessment(
    payload: AssessmentCreateRequest,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AssessmentSummaryOut:
    """Create a candidate assessment and generate a unique single-use invite token."""
    curr = await db.get(Curriculum, payload.curriculum_id)
    if curr is None:
        raise HTTPException(status_code=404, detail="Selected curriculum not found.")

    comp = await db.get(CompanyProfile, payload.company_profile_id)
    if comp is None:
        raise HTTPException(status_code=404, detail="Selected company profile not found.")

    parsed_resume = payload.resume_parsed_json or {}
    if payload.resume_raw_text.strip() and not parsed_resume:
        parsed_resume = await parse_resume_text(payload.resume_raw_text)

    weights_dict = (
        payload.evaluation_weights.model_dump()
        if payload.evaluation_weights is not None
        else {
            "oa_exam": comp.oa_exam_weight,
            "dsa": comp.dsa_weight,
            "machine_coding_lld": comp.machine_coding_lld_weight,
            "cs_fundamentals": comp.cs_fundamentals_weight,
            "system_design": comp.system_design_weight,
            "debugging_code_review": comp.debugging_code_review_weight,
            "behavioral": comp.behavioral_weight,
        }
    )

    assessment = Assessment(
        candidate_name=payload.candidate_name.strip(),
        candidate_email=(payload.candidate_email or "").lower().strip(),
        interviewer_name=payload.interviewer_name.strip() or "Karthik Rao, Principal Engineer",
        resume_raw_text=payload.resume_raw_text.strip(),
        resume_parsed_json=parsed_resume,
        curriculum_id=payload.curriculum_id,
        company_profile_id=payload.company_profile_id,
        duration_minutes=payload.duration_minutes,
        academic_year=payload.academic_year,
        custom_topics_text=payload.custom_topics_text.strip(),
        custom_company_name=payload.custom_company_name.strip(),
        evaluation_weights=weights_dict,
        assessment_mode=payload.assessment_mode,
        oa_pattern=payload.oa_pattern,
        negative_marking=payload.negative_marking,
        oa_exam_state_json={"oa_pattern": payload.oa_pattern},
        max_violations=payload.max_violations,
        status="PENDING",
    )
    db.add(assessment)
    await db.commit()

    stmt = (
        select(Assessment)
        .options(
            selectinload(Assessment.curriculum),
            selectinload(Assessment.company_profile),
            selectinload(Assessment.final_report),
        )
        .where(Assessment.id == assessment.id)
    )
    created = (await db.execute(stmt)).scalar_one()
    return _to_assessment_summary(created)


@router.get("/assessments", response_model=list[AssessmentSummaryOut])
async def list_assessments(
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[AssessmentSummaryOut]:
    """List all assessments for the Admin Analytics Dashboard."""
    stmt = (
        select(Assessment)
        .options(
            selectinload(Assessment.curriculum),
            selectinload(Assessment.company_profile),
            selectinload(Assessment.final_report),
        )
        .order_by(Assessment.id.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_assessment_summary(a) for a in rows]


@router.get("/assessments/{assessment_id}/report", response_model=AssessmentReportDetailOut)
async def get_assessment_report(
    assessment_id: int,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AssessmentReportDetailOut:
    """Retrieve complete interview transcript, coding results, and readiness report."""
    stmt = (
        select(Assessment)
        .options(
            selectinload(Assessment.curriculum),
            selectinload(Assessment.company_profile),
            selectinload(Assessment.turns),
            selectinload(Assessment.coding_submissions),
            selectinload(Assessment.final_report),
        )
        .where(Assessment.id == assessment_id)
    )
    assessment = (await db.execute(stmt)).scalar_one_or_none()
    if assessment is None:
        raise HTTPException(status_code=404, detail="Assessment not found.")

    return AssessmentReportDetailOut(
        assessment=_to_assessment_summary(assessment),
        resume_parsed_json=assessment.resume_parsed_json or {},
        curriculum=CurriculumOut.model_validate(assessment.curriculum),
        company_profile=CompanyProfileOut.model_validate(assessment.company_profile),
        turns=[InterviewTurnOut.model_validate(t) for t in assessment.turns],
        coding_submissions=[CodingSubmissionOut.model_validate(c) for c in assessment.coding_submissions],
        final_report=FinalReportOut.model_validate(assessment.final_report)
        if assessment.final_report
        else None,
    )


@router.delete("/assessments/{assessment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assessment(
    assessment_id: int,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    assessment = await db.get(Assessment, assessment_id)
    if assessment is None:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    await db.delete(assessment)
    await db.commit()


def _to_batch_link_out(b: BatchLink) -> BatchLinkOut:
    return BatchLinkOut(
        id=b.id,
        batch_code=b.batch_code,
        title=b.title,
        interviewer_name=b.interviewer_name,
        curriculum_id=b.curriculum_id,
        curriculum_title=b.curriculum.title if b.curriculum else "",
        company_profile_id=b.company_profile_id,
        company_name=(b.custom_company_name or "").strip() or (b.company_profile.name if b.company_profile else ""),
        duration_minutes=b.duration_minutes,
        academic_year=b.academic_year,
        custom_topics_text=b.custom_topics_text,
        custom_company_name=b.custom_company_name,
        evaluation_weights=b.evaluation_weights or {},
        assessment_mode=b.assessment_mode,
        oa_pattern=b.oa_pattern,
        negative_marking=b.negative_marking,
        max_violations=b.max_violations,
        max_uses=b.max_uses,
        used_count=b.used_count,
        is_active=b.is_active,
        created_at=b.created_at,
    )


@router.post("/batch-links", response_model=BatchLinkOut, status_code=status.HTTP_201_CREATED)
async def create_batch_link(
    payload: BatchLinkCreateRequest,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> BatchLinkOut:
    """Create a reusable multi-candidate batch link with a configurable max-uses cap."""
    curr = await db.get(Curriculum, payload.curriculum_id)
    if curr is None:
        raise HTTPException(status_code=404, detail="Selected curriculum not found.")
    comp = await db.get(CompanyProfile, payload.company_profile_id)
    if comp is None:
        raise HTTPException(status_code=404, detail="Selected company profile not found.")

    weights_dict = (
        payload.evaluation_weights.model_dump()
        if payload.evaluation_weights is not None
        else {
            "oa_exam": comp.oa_exam_weight,
            "dsa": comp.dsa_weight,
            "machine_coding_lld": comp.machine_coding_lld_weight,
            "cs_fundamentals": comp.cs_fundamentals_weight,
            "system_design": comp.system_design_weight,
            "debugging_code_review": comp.debugging_code_review_weight,
            "behavioral": comp.behavioral_weight,
        }
    )

    batch = BatchLink(
        title=payload.title.strip() or "Group Technical Assessment",
        interviewer_name=payload.interviewer_name.strip() or "Karthik Rao, Principal Engineer",
        curriculum_id=payload.curriculum_id,
        company_profile_id=payload.company_profile_id,
        duration_minutes=payload.duration_minutes,
        academic_year=payload.academic_year,
        custom_topics_text=payload.custom_topics_text.strip(),
        custom_company_name=payload.custom_company_name.strip(),
        evaluation_weights=weights_dict,
        assessment_mode=payload.assessment_mode,
        oa_pattern=payload.oa_pattern,
        negative_marking=payload.negative_marking,
        oa_exam_state_json={"oa_pattern": payload.oa_pattern},
        max_violations=payload.max_violations,
        max_uses=payload.max_uses,
    )
    db.add(batch)
    await db.commit()

    stmt = (
        select(BatchLink)
        .options(selectinload(BatchLink.curriculum), selectinload(BatchLink.company_profile))
        .where(BatchLink.id == batch.id)
    )
    created = (await db.execute(stmt)).scalar_one()
    return _to_batch_link_out(created)


@router.get("/batch-links", response_model=list[BatchLinkOut])
async def list_batch_links(
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[BatchLinkOut]:
    """List all reusable multi-candidate batch links."""
    stmt = (
        select(BatchLink)
        .options(selectinload(BatchLink.curriculum), selectinload(BatchLink.company_profile))
        .order_by(BatchLink.id.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_batch_link_out(b) for b in rows]


@router.delete("/batch-links/{batch_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_batch_link(
    batch_id: int,
    _: Admin = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    batch = await db.get(BatchLink, batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail="Batch link not found.")
    await db.delete(batch)
    await db.commit()
