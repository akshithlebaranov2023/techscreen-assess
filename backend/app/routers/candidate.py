"""Candidate Portal endpoints with zero-credit guards, caching, and token accounting."""

import re
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import (
    Assessment,
    BatchLink,
    CachedCodingProblem,
    CachedOAExam,
    CodingSubmission,
    Curriculum,
    FinalReport,
    InterviewTurn,
)
from app.schemas import (
    BatchJoinInfoOut,
    BatchJoinRequest,
    BatchJoinResponse,
    BatchTrackOption,
    CandidateAnswerRequest,
    CandidateAnswerResponse,
    CandidateFinishResponse,
    CandidateStartResponse,
    CandidateValidateOut,
    CodeRunRequest,
    CodeRunResponse,
    CodeSubmitRequest,
    CodeSubmitResponse,
    CodingProblemSpec,
    CodingSubmissionOut,
    InterviewTurnOut,
    OACodingProblemOut,
    OAMCQQuestionOut,
    OARunProblemRequest,
    OAStartResponse,
    OASubmitRequest,
    OASubmitResponse,
    ProctorEventRequest,
    ProctorEventResponse,
    SampleTestsRunRequest,
    SampleTestsRunResponse,
)
from app.services.code_runner import execute_code, grade_test_cases
from app.services.gemini_service import (
    build_deterministic_report,
    evaluate_and_next_turn,
    generate_coding_problem,
    generate_final_report,
    generate_oa_exam,
    generate_opening_question,
    review_coding_submission,
)

router = APIRouter(prefix="/api/candidate", tags=["Candidate"])

REPEAT_PHRASES = (
    "repeat",
    "say that again",
    "can you hear me",
    "are you there",
    "pardon",
    "come again",
    "one more time",
    "didn't catch",
    "did not catch",
    "audible",
)


def _is_noise_or_repeat(answer_text: str) -> tuple[bool, str]:
    """Filter empty, <3-word filler, or repeat/audio-check phrases locally at 0 API cost."""
    cleaned = re.sub(r"[^\w\s']", " ", answer_text.lower()).strip()
    words = [w for w in cleaned.split() if w]
    if not words:
        return True, "I didn't catch a response there. Could you walk me through your thoughts?"

    if len(words) <= 8 and any(phrase in cleaned for phrase in REPEAT_PHRASES):
        return True, "Sure, let me repeat that question."

    if len(words) < 3:
        return (
            True,
            "Could you elaborate a bit more on that? Take your time and share a complete thought.",
        )

    return False, ""


def _record_usage(
    assessment: Assessment,
    input_tokens: int = 0,
    output_tokens: int = 0,
    compiler_runs: int = 0,
) -> None:
    """Increment token_usage_log counters on the assessment row."""
    log = dict(
        assessment.token_usage_log
        or {"total_input_tokens": 0, "total_output_tokens": 0, "compiler_runs_count": 0}
    )
    log["total_input_tokens"] = int(log.get("total_input_tokens", 0)) + int(input_tokens)
    log["total_output_tokens"] = int(log.get("total_output_tokens", 0)) + int(output_tokens)
    log["compiler_runs_count"] = int(log.get("compiler_runs_count", 0)) + int(compiler_runs)
    assessment.token_usage_log = log


def _elapsed_minutes(assessment: Assessment) -> int:
    if assessment.started_at is None:
        return 0
    started = assessment.started_at
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    return max(0, int((datetime.now(timezone.utc) - started).total_seconds() // 60))


async def _auto_complete_on_quota_exhaustion(
    assessment: Assessment,
    db: AsyncSession,
) -> None:
    """Gracefully finalize assessment with deterministic 0-token scoring if daily Gemini quota is exhausted."""
    await db.flush()
    assessment.status = "COMPLETED"
    assessment.completed_at = datetime.now(timezone.utc)

    state = dict(assessment.session_state_json or {})
    state["auto_completed_reason"] = "API_QUOTA_EXHAUSTED"
    assessment.session_state_json = state

    turns_rows = (
        await db.execute(
            select(InterviewTurn)
            .where(InterviewTurn.assessment_id == assessment.id)
            .order_by(InterviewTurn.turn_number.asc())
        )
    ).scalars().all()
    subs_rows = (
        await db.execute(
            select(CodingSubmission)
            .where(CodingSubmission.assessment_id == assessment.id)
            .order_by(CodingSubmission.id.asc())
        )
    ).scalars().all()

    turns_data = [
        {
            "turn_number": t.turn_number,
            "round_type": t.round_type,
            "topic_tag": t.topic_tag,
            "difficulty_level": t.difficulty_level,
            "ai_question": t.ai_question,
            "candidate_answer": t.candidate_answer,
            "ai_evaluation_json": t.ai_evaluation_json,
        }
        for t in turns_rows
    ]
    subs_data = [
        {
            "problem_title": s.problem_title,
            "language": s.language,
            "passed_count": s.passed_count,
            "total_count": s.total_count,
            "ai_code_review": s.ai_code_review,
        }
        for s in subs_rows
    ]

    report_payload = build_deterministic_report(
        candidate_name=assessment.candidate_name,
        company_name=_effective_company_name(assessment),
        topics=assessment.curriculum.parsed_topics_json or [],
        turns=turns_data,
        coding_submissions=subs_data,
        oa_state=assessment.oa_exam_state_json or {},
    )
    if assessment.final_report is None:
        db.add(FinalReport(assessment_id=assessment.id, **report_payload))
    else:
        for k, v in report_payload.items():
            setattr(assessment.final_report, k, v)


def _effective_company_name(assessment: Assessment) -> str:
    return (assessment.custom_company_name or "").strip() or assessment.company_profile.name


def _effective_weights(assessment: Assessment) -> dict[str, int]:
    if assessment.evaluation_weights:
        return assessment.evaluation_weights
    return {
        "dsa": assessment.company_profile.dsa_weight,
        "cs_fundamentals": assessment.company_profile.cs_fundamentals_weight,
        "system_design": assessment.company_profile.system_design_weight,
        "behavioral": assessment.company_profile.behavioral_weight,
    }


async def _get_or_create_coding_problem(
    assessment: Assessment,
    db: AsyncSession,
) -> dict:
    """Reuse cached coding problem for default 4th-year presets; tailor when custom topics/year set."""
    use_preset_cache = not (assessment.custom_topics_text or "").strip() and assessment.academic_year == "4th Year"
    if use_preset_cache:
        stmt = select(CachedCodingProblem).where(
            CachedCodingProblem.curriculum_id == assessment.curriculum_id,
            CachedCodingProblem.company_profile_id == assessment.company_profile_id,
        )
        cached = (await db.execute(stmt)).scalar_one_or_none()
        if cached is not None and cached.problem_json:
            return cached.problem_json

    problem, usage = await generate_coding_problem(
        company_name=_effective_company_name(assessment),
        company_style_prompt=assessment.company_profile.style_prompt,
        topics=assessment.curriculum.parsed_topics_json or [],
        academic_year=assessment.academic_year,
        custom_topics_text=assessment.custom_topics_text,
    )
    _record_usage(
        assessment,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
    )

    if use_preset_cache:
        db.add(
            CachedCodingProblem(
                curriculum_id=assessment.curriculum_id,
                company_profile_id=assessment.company_profile_id,
                problem_json=problem,
            )
        )
    return problem


async def _load_assessment_by_token(
    invite_token: str,
    db: AsyncSession,
) -> Assessment:
    stmt = (
        select(Assessment)
        .options(
            selectinload(Assessment.curriculum),
            selectinload(Assessment.company_profile),
            selectinload(Assessment.turns),
            selectinload(Assessment.coding_submissions),
            selectinload(Assessment.final_report),
        )
        .where(Assessment.invite_token == invite_token)
    )
    assessment = (await db.execute(stmt)).scalar_one_or_none()
    if assessment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assessment invitation link is invalid or expired.",
        )
    return assessment


@router.get("/batch/{batch_code}", response_model=BatchJoinInfoOut)
async def get_batch_join_info(
    batch_code: str,
    db: AsyncSession = Depends(get_db),
) -> BatchJoinInfoOut:
    """Validate a reusable batch link and return track options for the check-in screen."""
    code = batch_code.strip().upper()
    stmt = (
        select(BatchLink)
        .options(selectinload(BatchLink.curriculum), selectinload(BatchLink.company_profile))
        .where(BatchLink.batch_code == code)
    )
    batch = (await db.execute(stmt)).scalar_one_or_none()
    if batch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assessment batch link is invalid.",
        )

    curricula_rows = (
        await db.execute(
            select(Curriculum).order_by(Curriculum.is_preset.desc(), Curriculum.created_at.desc())
        )
    ).scalars().all()
    remaining = max(0, batch.max_uses - batch.used_count)

    return BatchJoinInfoOut(
        batch_code=batch.batch_code,
        title=batch.title,
        interviewer_name=batch.interviewer_name,
        company_name=(batch.custom_company_name or "").strip() or batch.company_profile.name,
        default_curriculum_id=batch.curriculum_id,
        default_curriculum_title=batch.curriculum.title,
        duration_minutes=batch.duration_minutes,
        academic_year=batch.academic_year,
        custom_topics_text=batch.custom_topics_text,
        remaining_uses=remaining,
        is_available=bool(batch.is_active and remaining > 0),
        available_tracks=[BatchTrackOption(id=c.id, title=c.title) for c in curricula_rows],
    )


@router.post("/batch/{batch_code}/join", response_model=BatchJoinResponse)
async def join_batch_assessment(
    batch_code: str,
    payload: BatchJoinRequest,
    db: AsyncSession = Depends(get_db),
) -> BatchJoinResponse:
    """Atomically claim a slot on a batch link and create an isolated candidate assessment."""
    code = batch_code.strip().upper()
    batch = (
        await db.execute(select(BatchLink).where(BatchLink.batch_code == code))
    ).scalar_one_or_none()
    if batch is None:
        raise HTTPException(status_code=404, detail="Assessment batch link is invalid.")

    chosen_curriculum_id = payload.curriculum_id or batch.curriculum_id
    curr = await db.get(Curriculum, chosen_curriculum_id)
    if curr is None:
        raise HTTPException(status_code=404, detail="Selected topic track not found.")

    # Atomic conditional increment protects max_uses under concurrent student joins
    upd = await db.execute(
        update(BatchLink)
        .where(
            BatchLink.id == batch.id,
            BatchLink.is_active.is_(True),
            BatchLink.used_count < BatchLink.max_uses,
        )
        .values(used_count=BatchLink.used_count + 1)
    )
    if upd.rowcount == 0:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This assessment batch link has reached its maximum participant limit or is inactive.",
        )

    assessment = Assessment(
        batch_link_id=batch.id,
        candidate_name=payload.candidate_name.strip(),
        candidate_email=str(payload.candidate_email).lower().strip(),
        interviewer_name=batch.interviewer_name,
        resume_raw_text="",
        resume_parsed_json={},
        curriculum_id=chosen_curriculum_id,
        company_profile_id=batch.company_profile_id,
        duration_minutes=batch.duration_minutes,
        academic_year=batch.academic_year,
        custom_topics_text=batch.custom_topics_text,
        custom_company_name=batch.custom_company_name,
        evaluation_weights=batch.evaluation_weights or {},
        assessment_mode=batch.assessment_mode,
        oa_pattern=batch.oa_pattern,
        negative_marking=batch.negative_marking,
        oa_exam_state_json={"oa_pattern": batch.oa_pattern},
        max_violations=batch.max_violations,
        status="PENDING",
    )
    db.add(assessment)
    await db.commit()
    await db.refresh(assessment)

    return BatchJoinResponse(
        invite_token=assessment.invite_token,
        redirect_path=f"/assess/{assessment.invite_token}",
    )


@router.get("/{invite_token}", response_model=CandidateValidateOut)
async def validate_invite(
    invite_token: str,
    db: AsyncSession = Depends(get_db),
) -> CandidateValidateOut:
    """Validate candidate invite token for the Pre-Flight Check page."""
    assessment = await _load_assessment_by_token(invite_token, db)
    return CandidateValidateOut(
        invite_token=assessment.invite_token,
        candidate_name=assessment.candidate_name,
        candidate_email=assessment.candidate_email,
        interviewer_name=assessment.interviewer_name,
        company_name=_effective_company_name(assessment),
        curriculum_title=assessment.curriculum.title,
        duration_minutes=assessment.duration_minutes,
        academic_year=assessment.academic_year,
        assessment_mode=assessment.assessment_mode,
        negative_marking=assessment.negative_marking,
        oa_completed=bool((assessment.oa_exam_state_json or {}).get("oa_submitted", False)),
        max_violations=assessment.max_violations,
        integrity_violations_count=assessment.integrity_violations_count,
        status=assessment.status,
        started_at=assessment.started_at,
    )


@router.post("/{invite_token}/start", response_model=CandidateStartResponse)
async def start_interview(
    invite_token: str,
    db: AsyncSession = Depends(get_db),
) -> CandidateStartResponse:
    """Start or resume an active interview session and return the current question."""
    assessment = await _load_assessment_by_token(invite_token, db)

    if assessment.status == "COMPLETED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This assessment invitation has already been completed and submitted.",
        )

    if assessment.status == "PENDING" or not assessment.turns:
        assessment.status = "IN_PROGRESS"
        if assessment.started_at is None:
            assessment.started_at = datetime.now(timezone.utc)

        opening = await generate_opening_question(
            candidate_name=assessment.candidate_name,
            interviewer_name=assessment.interviewer_name,
            company_name=_effective_company_name(assessment),
            company_style_prompt=assessment.company_profile.style_prompt,
            topics=assessment.curriculum.parsed_topics_json or [],
            resume_parsed=assessment.resume_parsed_json or {},
            academic_year=assessment.academic_year,
            custom_topics_text=assessment.custom_topics_text,
            evaluation_weights=_effective_weights(assessment),
        )
        usage = opening.pop("_usage", {})
        quota_exhausted = bool(opening.pop("quota_exhausted", False))
        _record_usage(
            assessment,
            input_tokens=usage.get("input_tokens", 0),
            output_tokens=usage.get("output_tokens", 0),
        )

        assessment.session_state_json = {
            "covered_topics": [opening["topic_tag"]],
            "current_difficulty": opening["difficulty_level"],
            "identified_gaps": [],
            "last_question": opening["ai_question"][:140],
            "last_answer": "",
        }

        first_turn = InterviewTurn(
            assessment_id=assessment.id,
            turn_number=1,
            round_type=opening["round_type"],
            topic_tag=opening["topic_tag"],
            difficulty_level=opening["difficulty_level"],
            ai_question=opening["ai_question"],
            candidate_answer="",
            ai_evaluation_json={},
        )
        db.add(first_turn)
        if quota_exhausted:
            await _auto_complete_on_quota_exhaustion(assessment, db)
        await db.commit()
        await db.refresh(first_turn)
        turns = [first_turn]
        if quota_exhausted:
            return CandidateStartResponse(
                status=assessment.status,
                started_at=assessment.started_at or datetime.now(timezone.utc),
                duration_minutes=assessment.duration_minutes,
                interviewer_name=assessment.interviewer_name,
                current_turn=InterviewTurnOut.model_validate(first_turn),
                coding_problem=None,
                turns=[InterviewTurnOut.model_validate(first_turn)],
                quota_exhausted=True,
            )
    else:
        turns = list(assessment.turns)

    current_turn = turns[-1]
    coding_problem = None
    if current_turn.round_type == "CODING" and isinstance(current_turn.ai_evaluation_json, dict):
        raw_prob = current_turn.ai_evaluation_json.get("pending_coding_problem")
        if raw_prob:
            coding_problem = CodingProblemSpec.model_validate(raw_prob)

    return CandidateStartResponse(
        status=assessment.status,
        started_at=assessment.started_at or datetime.now(timezone.utc),
        duration_minutes=assessment.duration_minutes,
        interviewer_name=assessment.interviewer_name,
        current_turn=InterviewTurnOut.model_validate(current_turn),
        coding_problem=coding_problem,
        turns=[InterviewTurnOut.model_validate(t) for t in turns],
    )


@router.post("/{invite_token}/answer", response_model=CandidateAnswerResponse)
async def submit_answer(
    invite_token: str,
    payload: CandidateAnswerRequest,
    db: AsyncSession = Depends(get_db),
) -> CandidateAnswerResponse:
    """Evaluate answer using rolling session_state; short-circuit noise/repeat locally at 0 tokens."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    current_turn = next((t for t in assessment.turns if t.id == payload.turn_id), None)
    if current_turn is None:
        raise HTTPException(status_code=404, detail="Interview turn not found.")

    # Zero-credit local guard: empty / <3 words / repeat requests never call Gemini
    is_local, local_msg = _is_noise_or_repeat(payload.answer_text)
    if is_local:
        spoken = f"{local_msg} {current_turn.ai_question}" if "repeat" in local_msg.lower() else local_msg
        return CandidateAnswerResponse(
            evaluated_turn=InterviewTurnOut.model_validate(current_turn),
            next_turn=None,
            coding_problem=None,
            should_conclude=False,
            is_local_repeat=True,
            repeat_message=spoken,
        )

    current_turn.candidate_answer = payload.answer_text.strip()

    result = await evaluate_and_next_turn(
        candidate_name=assessment.candidate_name,
        interviewer_name=assessment.interviewer_name,
        company_name=_effective_company_name(assessment),
        company_style_prompt=assessment.company_profile.style_prompt,
        topics=assessment.curriculum.parsed_topics_json or [],
        resume_parsed=assessment.resume_parsed_json or {},
        session_state=assessment.session_state_json or {},
        current_turn={
            "turn_number": current_turn.turn_number,
            "round_type": current_turn.round_type,
            "topic_tag": current_turn.topic_tag,
            "difficulty_level": current_turn.difficulty_level,
            "ai_question": current_turn.ai_question,
        },
        candidate_answer=current_turn.candidate_answer,
        has_completed_coding=len(assessment.coding_submissions) > 0,
        academic_year=assessment.academic_year,
        custom_topics_text=assessment.custom_topics_text,
        evaluation_weights=_effective_weights(assessment),
        duration_minutes=assessment.duration_minutes,
        elapsed_minutes=_elapsed_minutes(assessment),
    )

    usage = result.pop("_usage", {})
    quota_exhausted = bool(result.pop("quota_exhausted", False))
    _record_usage(
        assessment,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
    )

    existing_eval = dict(current_turn.ai_evaluation_json or {})
    existing_eval.update(result["evaluation"])
    current_turn.ai_evaluation_json = existing_eval

    # Update compact rolling session state (<= 150 tokens)
    state = dict(assessment.session_state_json or {})
    covered = list(state.get("covered_topics") or [])
    if result["next_topic_tag"] not in covered:
        covered.append(result["next_topic_tag"])
    gaps = list(state.get("identified_gaps") or [])
    for g in result["evaluation"].get("gaps") or []:
        if g and g not in gaps:
            gaps.append(g)

    assessment.session_state_json = {
        **state,
        "covered_topics": covered[-6:],
        "current_difficulty": result["next_difficulty_level"],
        "identified_gaps": gaps[-4:],
        "last_question": result["ai_question"][:140],
        "last_answer": current_turn.candidate_answer[:160],
    }

    if quota_exhausted:
        await _auto_complete_on_quota_exhaustion(assessment, db)
        await db.commit()
        await db.refresh(current_turn)
        return CandidateAnswerResponse(
            evaluated_turn=InterviewTurnOut.model_validate(current_turn),
            next_turn=None,
            coding_problem=None,
            should_conclude=True,
            quota_exhausted=True,
        )

    next_turn_obj: InterviewTurn | None = None
    coding_problem_spec: CodingProblemSpec | None = None

    if not result["should_conclude"]:
        next_eval_meta: dict = {}
        if result["next_round_type"] == "CODING":
            prob_dict = await _get_or_create_coding_problem(assessment, db)
            coding_problem_spec = CodingProblemSpec.model_validate(prob_dict)
            next_eval_meta["pending_coding_problem"] = prob_dict

        next_turn_obj = InterviewTurn(
            assessment_id=assessment.id,
            turn_number=current_turn.turn_number + 1,
            round_type=result["next_round_type"],
            topic_tag=result["next_topic_tag"],
            difficulty_level=result["next_difficulty_level"],
            ai_question=result["ai_question"],
            candidate_answer="",
            ai_evaluation_json=next_eval_meta,
        )
        db.add(next_turn_obj)
    else:
        next_turn_obj = InterviewTurn(
            assessment_id=assessment.id,
            turn_number=current_turn.turn_number + 1,
            round_type="BEHAVIORAL",
            topic_tag="Closing",
            difficulty_level=current_turn.difficulty_level,
            ai_question=result["ai_question"],
            candidate_answer="",
            ai_evaluation_json={"is_closing": True},
        )
        db.add(next_turn_obj)

    await db.commit()
    await db.refresh(current_turn)
    if next_turn_obj is not None:
        await db.refresh(next_turn_obj)

    return CandidateAnswerResponse(
        evaluated_turn=InterviewTurnOut.model_validate(current_turn),
        next_turn=InterviewTurnOut.model_validate(next_turn_obj) if next_turn_obj else None,
        coding_problem=coding_problem_spec,
        should_conclude=result["should_conclude"],
    )


@router.post("/{invite_token}/run-code", response_model=CodeRunResponse)
async def run_candidate_code(
    invite_token: str,
    payload: CodeRunRequest,
    db: AsyncSession = Depends(get_db),
) -> CodeRunResponse:
    """Run candidate code against custom stdin without finalizing submission."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    res = await execute_code(
        language=payload.language,
        source_code=payload.source_code,
        stdin_data=payload.custom_input,
    )
    _record_usage(assessment, compiler_runs=1)
    await db.commit()
    return CodeRunResponse(**res)


@router.post("/{invite_token}/run-sample", response_model=SampleTestsRunResponse)
async def run_sample_tests(
    invite_token: str,
    payload: SampleTestsRunRequest,
    db: AsyncSession = Depends(get_db),
) -> SampleTestsRunResponse:
    """Run all visible sample test cases in ONE bundled execution call."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    sample_cases = [tc.model_dump() for tc in payload.test_cases if not tc.is_hidden]
    if not sample_cases:
        sample_cases = [tc.model_dump() for tc in payload.test_cases[:2]]

    passed_count, total_count, test_results, execution_output = await grade_test_cases(
        language=payload.language,
        source_code=payload.source_code,
        test_cases=sample_cases,
    )
    _record_usage(assessment, compiler_runs=1)
    await db.commit()

    return SampleTestsRunResponse(
        passed_count=passed_count,
        total_count=total_count,
        test_results=test_results,
        execution_output=execution_output,
        runner_mode="bundled_single_call",
    )


@router.post("/{invite_token}/submit-code", response_model=CodeSubmitResponse)
async def submit_candidate_code(
    invite_token: str,
    payload: CodeSubmitRequest,
    db: AsyncSession = Depends(get_db),
) -> CodeSubmitResponse:
    """Grade all visible & hidden test cases in ONE bundled call and transition to wrap-up."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    test_cases_dicts = [tc.model_dump() for tc in payload.test_cases]
    passed_count, total_count, test_results, execution_output = await grade_test_cases(
        language=payload.language,
        source_code=payload.source_code,
        test_cases=test_cases_dicts,
    )
    _record_usage(assessment, compiler_runs=1)

    review = await review_coding_submission(
        candidate_name=assessment.candidate_name,
        interviewer_name=assessment.interviewer_name,
        company_name=_effective_company_name(assessment),
        company_style_prompt=assessment.company_profile.style_prompt,
        problem_title=payload.problem_title,
        problem_statement=payload.problem_statement,
        language=payload.language,
        source_code=payload.source_code,
        passed_count=passed_count,
        total_count=total_count,
    )
    usage = review.pop("_usage", {})
    quota_exhausted = bool(review.pop("quota_exhausted", False))
    _record_usage(
        assessment,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
    )

    submission = CodingSubmission(
        assessment_id=assessment.id,
        problem_title=payload.problem_title,
        problem_statement=payload.problem_statement,
        test_cases_json=test_cases_dicts,
        language=payload.language,
        source_code=payload.source_code,
        passed_count=passed_count,
        total_count=total_count,
        execution_output=execution_output,
        ai_code_review=review["ai_code_review"],
    )
    db.add(submission)

    if assessment.turns:
        last_turn = assessment.turns[-1]
        if last_turn.round_type == "CODING" and not last_turn.candidate_answer:
            last_turn.candidate_answer = (
                f"[Submitted {payload.language.upper()} solution: {passed_count}/{total_count} test cases passed]"
            )
            last_turn.ai_evaluation_json = {
                "score": round((passed_count / max(1, total_count)) * 10, 1),
                "clarity_score": 7.5,
                "depth_score": round((passed_count / max(1, total_count)) * 10, 1),
                "notes": review["ai_code_review"],
            }

    if quota_exhausted:
        await _auto_complete_on_quota_exhaustion(assessment, db)
        await db.commit()
        await db.refresh(submission)
        return CodeSubmitResponse(
            submission=CodingSubmissionOut.model_validate(submission),
            test_results=test_results,
            next_turn=None,
            quota_exhausted=True,
        )

    next_turn_num = (assessment.turns[-1].turn_number + 1) if assessment.turns else 1
    next_turn = InterviewTurn(
        assessment_id=assessment.id,
        turn_number=next_turn_num,
        round_type=review["next_round_type"],
        topic_tag=review["next_topic_tag"],
        difficulty_level=review["next_difficulty_level"],
        ai_question=review["ai_question"],
        candidate_answer="",
        ai_evaluation_json={},
    )
    db.add(next_turn)

    await db.commit()
    await db.refresh(submission)
    await db.refresh(next_turn)

    return CodeSubmitResponse(
        submission=CodingSubmissionOut.model_validate(submission),
        test_results=test_results,
        next_turn=InterviewTurnOut.model_validate(next_turn),
    )


@router.post("/{invite_token}/finish", response_model=CandidateFinishResponse)
async def finish_assessment(
    invite_token: str,
    db: AsyncSession = Depends(get_db),
) -> CandidateFinishResponse:
    """Finalize the assessment, invalidate invite link re-entry, and compute analytics report."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        return CandidateFinishResponse(
            status="COMPLETED",
            completed_at=assessment.completed_at or datetime.now(timezone.utc),
            confirmation_message=(
                "Thank you. Your technical assessment and code submissions have been recorded "
                "and forwarded to the hiring panel."
            ),
        )

    assessment.status = "COMPLETED"
    assessment.completed_at = datetime.now(timezone.utc)

    turns_data = [
        {
            "turn_number": t.turn_number,
            "round_type": t.round_type,
            "topic_tag": t.topic_tag,
            "difficulty_level": t.difficulty_level,
            "ai_question": t.ai_question,
            "candidate_answer": t.candidate_answer,
            "ai_evaluation_json": t.ai_evaluation_json,
        }
        for t in assessment.turns
    ]
    subs_data = [
        {
            "problem_title": s.problem_title,
            "language": s.language,
            "passed_count": s.passed_count,
            "total_count": s.total_count,
            "ai_code_review": s.ai_code_review,
        }
        for s in assessment.coding_submissions
    ]

    report_payload, usage = await generate_final_report(
        candidate_name=assessment.candidate_name,
        company_name=_effective_company_name(assessment),
        topics=assessment.curriculum.parsed_topics_json or [],
        turns=turns_data,
        coding_submissions=subs_data,
        evaluation_weights=_effective_weights(assessment),
        oa_state=assessment.oa_exam_state_json or {},
    )
    _record_usage(
        assessment,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
    )
    if usage.get("quota_exhausted"):
        state = dict(assessment.session_state_json or {})
        state["auto_completed_reason"] = "API_QUOTA_EXHAUSTED"
        assessment.session_state_json = state

    if assessment.final_report is None:
        report = FinalReport(
            assessment_id=assessment.id,
            **report_payload,
        )
        db.add(report)
    else:
        for k, v in report_payload.items():
            setattr(assessment.final_report, k, v)

    await db.commit()

    return CandidateFinishResponse(
        status="COMPLETED",
        completed_at=assessment.completed_at,
        confirmation_message=(
            "Thank you. Your technical assessment and code submissions have been recorded "
            "and forwarded to the hiring panel."
        ),
    )


STRIKE_EVENTS = {"SECONDARY_LOCK_BROKEN", "FOCUS_LOST", "TAB_SWITCH", "FULLSCREEN_EXIT"}


@router.post("/{invite_token}/proctor-event", response_model=ProctorEventResponse)
async def log_proctor_event(
    invite_token: str,
    payload: ProctorEventRequest,
    db: AsyncSession = Depends(get_db),
) -> ProctorEventResponse:
    """Record a browser proctoring / integrity violation event and check termination threshold."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        focus_count = sum(
            1
            for ev in (assessment.proctoring_events or [])
            if ev.get("event_type") in STRIKE_EVENTS
        )
        return ProctorEventResponse(
            integrity_violations_count=assessment.integrity_violations_count,
            focus_violations_count=focus_count,
            max_violations=assessment.max_violations,
            should_terminate=True,
        )

    events = list(assessment.proctoring_events or [])
    events.append(
        {
            "event_type": payload.event_type,
            "detail": payload.detail.strip(),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    assessment.proctoring_events = events
    assessment.integrity_violations_count = int(assessment.integrity_violations_count or 0) + 1

    focus_count = sum(1 for ev in events if ev.get("event_type") in STRIKE_EVENTS)
    await db.commit()

    return ProctorEventResponse(
        integrity_violations_count=assessment.integrity_violations_count,
        focus_violations_count=focus_count,
        max_violations=assessment.max_violations,
        should_terminate=focus_count >= assessment.max_violations,
    )


# ==============================================================================
# ONLINE ASSESSMENT (OA / START EXAM MODE)
# ==============================================================================


async def _get_or_create_oa_exam(
    assessment: Assessment,
    db: AsyncSession,
) -> dict:
    """Return existing session OA exam, preset DB cache, or generate once (<=1200 tokens)."""
    state = dict(assessment.oa_exam_state_json or {})
    if state.get("mcqs") and state.get("coding_problems"):
        return state

    pattern = str(assessment.oa_pattern or state.get("oa_pattern") or "CAMPUS_STANDARD")
    use_preset_cache = not (assessment.custom_topics_text or "").strip()
    if use_preset_cache:
        stmt = select(CachedOAExam).where(
            CachedOAExam.curriculum_id == assessment.curriculum_id,
            CachedOAExam.company_profile_id == assessment.company_profile_id,
            CachedOAExam.academic_year == assessment.academic_year,
        )
        cached = (await db.execute(stmt)).scalar_one_or_none()
        if (
            cached is not None
            and cached.exam_json
            and cached.exam_json.get("oa_pattern") == pattern
        ):
            return dict(cached.exam_json)

    exam, usage = await generate_oa_exam(
        company_name=_effective_company_name(assessment),
        company_style_prompt=assessment.company_profile.style_prompt,
        custom_notes=assessment.company_profile.custom_notes,
        topics=assessment.curriculum.parsed_topics_json or [],
        academic_year=assessment.academic_year,
        custom_topics_text=assessment.custom_topics_text,
        oa_pattern=pattern,
    )
    _record_usage(
        assessment,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
    )

    if use_preset_cache:
        existing_cached = (
            await db.execute(
                select(CachedOAExam).where(
                    CachedOAExam.curriculum_id == assessment.curriculum_id,
                    CachedOAExam.company_profile_id == assessment.company_profile_id,
                    CachedOAExam.academic_year == assessment.academic_year,
                )
            )
        ).scalar_one_or_none()
        if existing_cached is not None:
            existing_cached.exam_json = exam
        else:
            db.add(
                CachedOAExam(
                    curriculum_id=assessment.curriculum_id,
                    company_profile_id=assessment.company_profile_id,
                    academic_year=assessment.academic_year,
                    exam_json=exam,
                )
            )
    if usage.get("quota_exhausted"):
        exam["quota_exhausted"] = True
    return exam


@router.post("/{invite_token}/oa/start", response_model=OAStartResponse)
async def start_oa_exam(
    invite_token: str,
    db: AsyncSession = Depends(get_db),
) -> OAStartResponse:
    """Initialize or resume a timed OA Exam session (single Gemini call cached in DB)."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="This assessment has already been submitted.")

    if assessment.status == "PENDING":
        assessment.status = "IN_PROGRESS"
    if assessment.started_at is None:
        assessment.started_at = datetime.now(timezone.utc)

    exam_data = await _get_or_create_oa_exam(assessment, db)
    oa_quota_exhausted = bool(exam_data.get("quota_exhausted", False))
    state = dict(assessment.oa_exam_state_json or {})
    if not state.get("mcqs"):
        state["mcqs"] = exam_data.get("mcqs", [])
        state["coding_problems"] = exam_data.get("coding_problems", [])
        state["oa_submitted"] = False
        assessment.oa_exam_state_json = state

    if oa_quota_exhausted:
        await _auto_complete_on_quota_exhaustion(assessment, db)

    await db.commit()

    mcqs_out = [
        OAMCQQuestionOut(
            id=str(q.get("id", f"q{idx+1}")),
            category=str(q.get("category", "CS Core")),
            topic=str(q.get("topic", "General")),
            question=str(q.get("question", "")),
            options=[str(o) for o in (q.get("options") or [])[:4]],
        )
        for idx, q in enumerate(state.get("mcqs") or [])
    ]
    coding_out = [
        OACodingProblemOut(
            id=str(p.get("id", f"p{idx+1}")),
            problem_type="DEBUGGING" if p.get("problem_type") == "DEBUGGING" else "CODING",
            problem_title=str(p.get("problem_title", f"Problem {idx+1}")),
            problem_statement=str(p.get("problem_statement", "")),
            constraints=[str(c) for c in (p.get("constraints") or [])],
            examples=p.get("examples") or [],
            starter_code=p.get("starter_code") or {},
            test_cases=[
                tc for tc in (p.get("test_cases") or []) if not tc.get("is_hidden", False)
            ],
        )
        for idx, p in enumerate(state.get("coding_problems") or [])
    ]

    return OAStartResponse(
        status=assessment.status,
        assessment_mode=assessment.assessment_mode,
        started_at=assessment.started_at,
        duration_minutes=assessment.duration_minutes,
        negative_marking=assessment.negative_marking,
        mcqs=mcqs_out,
        coding_problems=coding_out,
        quota_exhausted=oa_quota_exhausted,
    )


@router.post("/{invite_token}/oa/run", response_model=SampleTestsRunResponse)
async def run_oa_sample_tests(
    invite_token: str,
    payload: OARunProblemRequest,
    db: AsyncSession = Depends(get_db),
) -> SampleTestsRunResponse:
    """Run visible sample test cases for one OA problem in a single bundled execution call."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    problems = (assessment.oa_exam_state_json or {}).get("coding_problems") or []
    problem = next((p for p in problems if str(p.get("id")) == payload.problem_id), None)
    if problem is None:
        raise HTTPException(status_code=404, detail="Exam problem not found.")

    sample_cases = [tc for tc in (problem.get("test_cases") or []) if not tc.get("is_hidden", False)]
    if not sample_cases:
        sample_cases = (problem.get("test_cases") or [])[:2]

    passed_count, total_count, test_results, execution_output = await grade_test_cases(
        language=payload.language,
        source_code=payload.source_code,
        test_cases=sample_cases,
    )
    _record_usage(assessment, compiler_runs=1)
    await db.commit()

    return SampleTestsRunResponse(
        passed_count=passed_count,
        total_count=total_count,
        test_results=test_results,
        execution_output=execution_output,
        runner_mode="bundled_single_call",
    )


@router.post("/{invite_token}/oa/submit", response_model=OASubmitResponse)
async def submit_oa_exam(
    invite_token: str,
    payload: OASubmitRequest,
    db: AsyncSession = Depends(get_db),
) -> OASubmitResponse:
    """Grade OA MCQs deterministically (0 tokens) + code problems, then finalize or unlock Live Interview."""
    assessment = await _load_assessment_by_token(invite_token, db)
    if assessment.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Assessment already completed.")

    state = dict(assessment.oa_exam_state_json or {})
    mcqs = list(state.get("mcqs") or [])
    problems = list(state.get("coding_problems") or [])

    raw_mcq_score = 0.0
    correct_count = 0
    weak_topic_counts: dict[str, int] = {}
    strong_topic_counts: dict[str, int] = {}
    section_stats: dict[str, dict[str, int]] = {
        "QUANT": {"correct": 0, "total": 0},
        "REASONING": {"correct": 0, "total": 0},
        "TECHNICAL": {"correct": 0, "total": 0},
    }
    mcq_breakdown = []

    for q in mcqs:
        qid = str(q.get("id", ""))
        topic = str(q.get("topic", "CS Core"))
        raw_cat = str(q.get("category", "TECHNICAL")).upper()
        if "QUANT" in raw_cat or "APTITUDE" in raw_cat:
            sec_cat = "QUANT"
        elif "REASON" in raw_cat or "LOGIC" in raw_cat:
            sec_cat = "REASONING"
        else:
            sec_cat = "TECHNICAL"

        section_stats[sec_cat]["total"] += 1
        correct_idx = int(q.get("correct_index", 0))
        chosen = payload.mcq_answers.get(qid)
        is_correct = chosen is not None and int(chosen) == correct_idx

        if chosen is None:
            weak_topic_counts[topic] = weak_topic_counts.get(topic, 0) + 1
        elif is_correct:
            raw_mcq_score += 1.0
            correct_count += 1
            section_stats[sec_cat]["correct"] += 1
            strong_topic_counts[topic] = strong_topic_counts.get(topic, 0) + 1
        else:
            if assessment.negative_marking:
                raw_mcq_score -= 0.25
            weak_topic_counts[topic] = weak_topic_counts.get(topic, 0) + 1

        mcq_breakdown.append(
            {
                "id": qid,
                "topic": topic,
                "category": sec_cat,
                "question": q.get("question", ""),
                "chosen_index": chosen,
                "correct_index": correct_idx,
                "is_correct": is_correct,
                "explanation": q.get("explanation", ""),
            }
        )

    mcq_max = float(max(1, len(mcqs)))
    mcq_pct = round(max(0.0, (raw_mcq_score / mcq_max) * 100.0), 1)
    mcq_accuracy = round((correct_count / mcq_max) * 100.0, 1)

    coding_pcts: list[float] = []
    sol_map = {s.problem_id: s for s in payload.coding_solutions}

    for p in problems:
        pid = str(p.get("id", ""))
        sol = sol_map.get(pid)
        test_cases = p.get("test_cases") or []
        if sol and sol.source_code.strip():
            passed, total, _, exec_out = await grade_test_cases(
                language=sol.language,
                source_code=sol.source_code,
                test_cases=test_cases,
            )
            _record_usage(assessment, compiler_runs=1)
            pct = (passed / max(1, total)) * 100.0
            coding_pcts.append(pct)
            db.add(
                CodingSubmission(
                    assessment_id=assessment.id,
                    problem_title=str(p.get("problem_title", pid)),
                    problem_statement=str(p.get("problem_statement", "")),
                    test_cases_json=test_cases,
                    language=sol.language,
                    source_code=sol.source_code,
                    passed_count=passed,
                    total_count=total,
                    execution_output=exec_out,
                    ai_code_review=f"OA Section B ({p.get('problem_type', 'CODING')}): Passed {passed}/{total} test cases.",
                )
            )
        else:
            coding_pcts.append(0.0)

    coding_score = round(sum(coding_pcts) / len(coding_pcts), 1) if coding_pcts else 0.0
    overall_oa_score = round(0.4 * mcq_pct + 0.6 * coding_score, 1)
    oa_cutoff_passed = overall_oa_score >= 40.0

    state["candidate_mcq_answers"] = payload.mcq_answers
    state["marked_for_review"] = payload.marked_for_review
    state["mcq_breakdown"] = mcq_breakdown
    state["mcq_score"] = round(raw_mcq_score, 2)
    state["mcq_max_score"] = mcq_max
    state["mcq_accuracy"] = mcq_accuracy
    state["coding_score"] = coding_score
    state["overall_oa_score"] = overall_oa_score
    state["oa_cutoff_passed"] = oa_cutoff_passed
    state["oa_pattern"] = assessment.oa_pattern
    state["section_breakdown"] = {
        k: {
            "correct": v["correct"],
            "total": v["total"],
            "accuracy": round((v["correct"] / v["total"]) * 100.0, 1) if v["total"] > 0 else None,
        }
        for k, v in section_stats.items()
    }
    state["oa_submitted"] = True
    assessment.oa_exam_state_json = state

    if assessment.assessment_mode == "OA_EXAM":
        assessment.status = "COMPLETED"
        assessment.completed_at = datetime.now(timezone.utc)

        strong_list = [
            {"topic": t, "score": 85, "evidence": f"Answered {cnt} OA question(s) correctly."}
            for t, cnt in strong_topic_counts.items()
        ][:4]
        weak_list = [
            {"topic": t, "score": 45, "gap": f"Missed {cnt} OA question(s) on {t}."}
            for t, cnt in weak_topic_counts.items()
        ][:4]

        summary = (
            f"{assessment.candidate_name} completed the timed Online Assessment for {_effective_company_name(assessment)}. "
            f"Section A MCQ Accuracy: {mcq_accuracy}% ({correct_count}/{len(mcqs)}); "
            f"Section B Coding & Debugging: {coding_score}%; Composite OA Score: {overall_oa_score}/100."
        )
        recs = [
            "Review missed MCQ concepts and code output-prediction edge cases.",
            "Validate negative/empty boundary cases before finalizing coding submissions.",
            "Practice timed problem decomposition across Section B coding and debugging tasks.",
        ]

        if assessment.final_report is None:
            db.add(
                FinalReport(
                    assessment_id=assessment.id,
                    readiness_score=overall_oa_score,
                    technical_score=mcq_pct,
                    coding_score=coding_score,
                    communication_score=mcq_accuracy,
                    strong_topics_json=strong_list,
                    weak_topics_json=weak_list,
                    executive_summary=summary,
                    recommendations_json=recs,
                )
            )
        await db.commit()
        return OASubmitResponse(
            status="COMPLETED",
            mcq_score=round(raw_mcq_score, 2),
            mcq_max_score=mcq_max,
            mcq_accuracy=mcq_accuracy,
            coding_score=coding_score,
            overall_oa_score=overall_oa_score,
            oa_cutoff_passed=oa_cutoff_passed,
            next_route=f"/assess/{invite_token}/complete",
            summary_message="Thank you. Your Online Assessment has been recorded and forwarded to the hiring panel.",
        )

    await db.commit()
    return OASubmitResponse(
        status="OA_COMPLETED_UNLOCK_INTERVIEW",
        mcq_score=round(raw_mcq_score, 2),
        mcq_max_score=mcq_max,
        mcq_accuracy=mcq_accuracy,
        coding_score=coding_score,
        overall_oa_score=overall_oa_score,
        oa_cutoff_passed=oa_cutoff_passed,
        next_route=f"/assess/{invite_token}/live",
        summary_message="Online Assessment section recorded. Proceeding to your Live Technical Panel.",
    )
