"""SQLAlchemy ORM models matching backend/schema.sql."""

import secrets
import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Admin(Base):
    __tablename__ = "admins"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CompanyProfile(Base):
    __tablename__ = "company_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    style_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    custom_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_preset: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    oa_exam_weight: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    dsa_weight: Mapped[int] = mapped_column(Integer, default=40, nullable=False)
    machine_coding_lld_weight: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cs_fundamentals_weight: Mapped[int] = mapped_column(Integer, default=25, nullable=False)
    system_design_weight: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    debugging_code_review_weight: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    behavioral_weight: Mapped[int] = mapped_column(Integer, default=15, nullable=False)

    assessments: Mapped[list["Assessment"]] = relationship(back_populates="company_profile")


class Curriculum(Base):
    __tablename__ = "curricula"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    is_preset: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    raw_source_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    parsed_topics_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    assessments: Mapped[list["Assessment"]] = relationship(back_populates="curriculum")


class BatchLink(Base):
    __tablename__ = "batch_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    batch_code: Mapped[str] = mapped_column(
        String(32),
        unique=True,
        nullable=False,
        index=True,
        default=lambda: secrets.token_urlsafe(6).replace("-", "").replace("_", "")[:8].upper(),
    )
    title: Mapped[str] = mapped_column(String(255), default="Group Technical Assessment", nullable=False)
    interviewer_name: Mapped[str] = mapped_column(
        String(255),
        default="Karthik Rao, Principal Engineer",
        nullable=False,
    )
    curriculum_id: Mapped[int] = mapped_column(ForeignKey("curricula.id"), nullable=False)
    company_profile_id: Mapped[int] = mapped_column(ForeignKey("company_profiles.id"), nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    academic_year: Mapped[str] = mapped_column(String(32), default="4th Year", nullable=False)
    custom_topics_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    custom_company_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    evaluation_weights: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    assessment_mode: Mapped[str] = mapped_column(String(32), default="LIVE_INTERVIEW", nullable=False)
    oa_pattern: Mapped[str] = mapped_column(String(32), default="CAMPUS_STANDARD", nullable=False)
    negative_marking: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    oa_exam_state_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    max_violations: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    max_uses: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    used_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    curriculum: Mapped["Curriculum"] = relationship()
    company_profile: Mapped["CompanyProfile"] = relationship()


class Assessment(Base):
    __tablename__ = "assessments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    invite_token: Mapped[str] = mapped_column(
        String(36),
        unique=True,
        nullable=False,
        index=True,
        default=lambda: str(uuid.uuid4()),
    )
    batch_link_id: Mapped[int | None] = mapped_column(
        ForeignKey("batch_links.id", ondelete="SET NULL"),
        nullable=True,
    )
    candidate_name: Mapped[str] = mapped_column(String(255), nullable=False)
    candidate_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    interviewer_name: Mapped[str] = mapped_column(
        String(255),
        default="Karthik Rao, Principal Engineer",
        nullable=False,
    )
    resume_raw_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    resume_parsed_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    session_state_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    token_usage_log: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {"total_input_tokens": 0, "total_output_tokens": 0, "compiler_runs_count": 0},
        nullable=False,
    )
    curriculum_id: Mapped[int] = mapped_column(ForeignKey("curricula.id"), nullable=False)
    company_profile_id: Mapped[int] = mapped_column(ForeignKey("company_profiles.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="PENDING", nullable=False, index=True)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    academic_year: Mapped[str] = mapped_column(String(32), default="4th Year", nullable=False)
    custom_topics_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    custom_company_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    evaluation_weights: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    assessment_mode: Mapped[str] = mapped_column(String(32), default="LIVE_INTERVIEW", nullable=False)
    oa_pattern: Mapped[str] = mapped_column(String(32), default="CAMPUS_STANDARD", nullable=False)
    negative_marking: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    oa_exam_state_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    max_violations: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    integrity_violations_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    proctoring_events: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    curriculum: Mapped["Curriculum"] = relationship(back_populates="assessments")
    company_profile: Mapped["CompanyProfile"] = relationship(back_populates="assessments")
    turns: Mapped[list["InterviewTurn"]] = relationship(
        back_populates="assessment",
        cascade="all, delete-orphan",
        order_by="InterviewTurn.turn_number",
    )
    coding_submissions: Mapped[list["CodingSubmission"]] = relationship(
        back_populates="assessment",
        cascade="all, delete-orphan",
        order_by="CodingSubmission.id",
    )
    final_report: Mapped["FinalReport | None"] = relationship(
        back_populates="assessment",
        cascade="all, delete-orphan",
        uselist=False,
    )


class InterviewTurn(Base):
    __tablename__ = "interview_turns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    turn_number: Mapped[int] = mapped_column(Integer, nullable=False)
    round_type: Mapped[str] = mapped_column(String(32), nullable=False)  # TECHNICAL_QA, CODING, BEHAVIORAL
    topic_tag: Mapped[str] = mapped_column(String(120), default="General", nullable=False)
    difficulty_level: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    ai_question: Mapped[str] = mapped_column(Text, nullable=False)
    candidate_answer: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ai_evaluation_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    assessment: Mapped["Assessment"] = relationship(back_populates="turns")


class CodingSubmission(Base):
    __tablename__ = "coding_submissions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    problem_title: Mapped[str] = mapped_column(String(255), nullable=False)
    problem_statement: Mapped[str] = mapped_column(Text, nullable=False)
    test_cases_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    language: Mapped[str] = mapped_column(String(32), default="python", nullable=False)
    source_code: Mapped[str] = mapped_column(Text, default="", nullable=False)
    passed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    execution_output: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ai_code_review: Mapped[str] = mapped_column(Text, default="", nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    assessment: Mapped["Assessment"] = relationship(back_populates="coding_submissions")


class FinalReport(Base):
    __tablename__ = "final_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("assessments.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    readiness_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    strong_topics_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    weak_topics_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    communication_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    coding_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    technical_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    executive_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    recommendations_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)

    assessment: Mapped["Assessment"] = relationship(back_populates="final_report")


class CachedCodingProblem(Base):
    __tablename__ = "cached_coding_problems"
    __table_args__ = (
        UniqueConstraint("curriculum_id", "company_profile_id", name="uq_cached_problem_curr_comp"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curriculum_id: Mapped[int] = mapped_column(
        ForeignKey("curricula.id", ondelete="CASCADE"),
        nullable=False,
    )
    company_profile_id: Mapped[int] = mapped_column(
        ForeignKey("company_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    problem_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CachedOAExam(Base):
    __tablename__ = "cached_oa_exams"
    __table_args__ = (
        UniqueConstraint(
            "curriculum_id",
            "company_profile_id",
            "academic_year",
            name="uq_cached_oa_curr_comp_yr",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curriculum_id: Mapped[int] = mapped_column(
        ForeignKey("curricula.id", ondelete="CASCADE"),
        nullable=False,
    )
    company_profile_id: Mapped[int] = mapped_column(
        ForeignKey("company_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    academic_year: Mapped[str] = mapped_column(String(32), default="4th Year", nullable=False)
    exam_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
