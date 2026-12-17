"""Pydantic v2 request and response schemas."""

from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


# ==============================================================================
# AUTH
# ==============================================================================


class AdminLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class AdminTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    admin_email: str


# ==============================================================================
# COMPANY PROFILES & CURRICULA
# ==============================================================================


class CompanyProfileOut(BaseModel):
    id: int
    name: str
    style_prompt: str
    custom_notes: str = ""
    is_preset: bool = True
    oa_exam_weight: int = 0
    dsa_weight: int
    machine_coding_lld_weight: int = 0
    cs_fundamentals_weight: int
    system_design_weight: int
    debugging_code_review_weight: int = 0
    behavioral_weight: int

    model_config = {"from_attributes": True}


class CompanyProfileCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    style_prompt: str = Field(min_length=5, max_length=2000)
    custom_notes: str = Field(default="", max_length=2000)
    oa_exam_weight: int = Field(default=0, ge=0, le=100)
    dsa_weight: int = Field(default=30, ge=0, le=100)
    machine_coding_lld_weight: int = Field(default=0, ge=0, le=100)
    cs_fundamentals_weight: int = Field(default=25, ge=0, le=100)
    system_design_weight: int = Field(default=20, ge=0, le=100)
    debugging_code_review_weight: int = Field(default=10, ge=0, le=100)
    behavioral_weight: int = Field(default=15, ge=0, le=100)


class TopicSpec(BaseModel):
    topic: str
    subtopics: list[str] = Field(default_factory=list)
    weight: int = 20
    sample_focus: str = ""


class CurriculumCreateTextRequest(BaseModel):
    title: str = Field(min_length=2, max_length=255)
    raw_source_text: str = Field(min_length=10)


class CurriculumOut(BaseModel):
    id: int
    title: str
    is_preset: bool
    raw_source_text: str
    parsed_topics_json: list[dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}


# ==============================================================================
# ASSESSMENTS (ADMIN)
# ==============================================================================


class EvaluationWeights(BaseModel):
    oa_exam: int = Field(default=0, ge=0, le=100)
    dsa: int = Field(default=35, ge=0, le=100)
    machine_coding_lld: int = Field(default=0, ge=0, le=100)
    cs_fundamentals: int = Field(default=25, ge=0, le=100)
    system_design: int = Field(default=20, ge=0, le=100)
    debugging_code_review: int = Field(default=5, ge=0, le=100)
    behavioral: int = Field(default=15, ge=0, le=100)


class CompanyProfileUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    style_prompt: Optional[str] = Field(default=None, min_length=5, max_length=2000)
    custom_notes: Optional[str] = Field(default=None, max_length=2000)
    oa_exam_weight: int = Field(default=0, ge=0, le=100)
    dsa_weight: int = Field(ge=0, le=100)
    machine_coding_lld_weight: int = Field(default=0, ge=0, le=100)
    cs_fundamentals_weight: int = Field(ge=0, le=100)
    system_design_weight: int = Field(ge=0, le=100)
    debugging_code_review_weight: int = Field(default=0, ge=0, le=100)
    behavioral_weight: int = Field(ge=0, le=100)


class AssessmentCreateRequest(BaseModel):
    candidate_name: str = Field(min_length=2, max_length=255)
    candidate_email: str = Field(default="", max_length=255)
    interviewer_name: str = Field(
        default="Karthik Rao, Principal Engineer",
        min_length=2,
        max_length=255,
    )
    curriculum_id: int
    company_profile_id: int
    duration_minutes: int = Field(default=45, ge=10, le=180)
    academic_year: Literal["2nd Year", "3rd Year", "4th Year"] = "4th Year"
    custom_topics_text: str = Field(default="", max_length=2000)
    custom_company_name: str = Field(default="", max_length=120)
    evaluation_weights: Optional[EvaluationWeights] = None
    assessment_mode: Literal["OA_EXAM", "LIVE_INTERVIEW", "FULL_LOOP"] = "LIVE_INTERVIEW"
    oa_pattern: Literal["CAMPUS_STANDARD", "PRODUCT_TECH"] = "CAMPUS_STANDARD"
    oa_section_mix: Optional[Literal["PURE_TECH", "APTITUDE_TECH"]] = None
    negative_marking: bool = False
    max_violations: int = Field(default=3, ge=1, le=20)
    resume_raw_text: str = ""
    resume_parsed_json: Optional[dict[str, Any]] = Field(default_factory=dict)

    @field_validator("candidate_email")
    @classmethod
    def validate_optional_email(cls, v: str) -> str:
        cleaned = (v or "").strip().lower()
        if cleaned and "@" not in cleaned:
            raise ValueError("Invalid email address format")
        return cleaned


class AssessmentSummaryOut(BaseModel):
    id: int
    invite_token: str
    batch_link_id: Optional[int] = None
    candidate_name: str
    candidate_email: str
    interviewer_name: str
    status: str
    duration_minutes: int
    academic_year: str = "4th Year"
    custom_topics_text: str = ""
    custom_company_name: str = ""
    evaluation_weights: dict[str, int] = Field(default_factory=dict)
    assessment_mode: str = "LIVE_INTERVIEW"
    oa_pattern: str = "CAMPUS_STANDARD"
    negative_marking: bool = False
    oa_exam_state_json: dict[str, Any] = Field(default_factory=dict)
    auto_completed_reason: str = ""
    max_violations: int = 3
    integrity_violations_count: int = 0
    proctoring_events: list[dict[str, Any]] = Field(default_factory=list)
    curriculum_title: str
    company_name: str
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    readiness_score: Optional[float] = None
    token_usage_log: dict[str, int] = Field(
        default_factory=lambda: {
            "total_input_tokens": 0,
            "total_output_tokens": 0,
            "compiler_runs_count": 0,
        }
    )


class ResumeUploadResponse(BaseModel):
    raw_text: str
    parsed: dict[str, Any]


# ==============================================================================
# BATCH / GROUP LINKS
# ==============================================================================


class BatchLinkCreateRequest(BaseModel):
    title: str = Field(default="Group Technical Assessment", min_length=2, max_length=255)
    interviewer_name: str = Field(
        default="Karthik Rao, Principal Engineer",
        min_length=2,
        max_length=255,
    )
    curriculum_id: int
    company_profile_id: int
    duration_minutes: int = Field(default=45, ge=10, le=180)
    academic_year: Literal["2nd Year", "3rd Year", "4th Year"] = "4th Year"
    custom_topics_text: str = Field(default="", max_length=2000)
    custom_company_name: str = Field(default="", max_length=120)
    evaluation_weights: Optional[EvaluationWeights] = None
    assessment_mode: Literal["OA_EXAM", "LIVE_INTERVIEW", "FULL_LOOP"] = "LIVE_INTERVIEW"
    oa_pattern: Literal["CAMPUS_STANDARD", "PRODUCT_TECH"] = "CAMPUS_STANDARD"
    oa_section_mix: Optional[Literal["PURE_TECH", "APTITUDE_TECH"]] = None
    negative_marking: bool = False
    max_violations: int = Field(default=3, ge=1, le=20)
    max_uses: int = Field(default=20, ge=1, le=500)


class BatchLinkOut(BaseModel):
    id: int
    batch_code: str
    title: str
    interviewer_name: str
    curriculum_id: int
    curriculum_title: str
    company_profile_id: int
    company_name: str
    duration_minutes: int
    academic_year: str = "4th Year"
    custom_topics_text: str = ""
    custom_company_name: str = ""
    evaluation_weights: dict[str, int] = Field(default_factory=dict)
    assessment_mode: str = "LIVE_INTERVIEW"
    oa_pattern: str = "CAMPUS_STANDARD"
    negative_marking: bool = False
    max_violations: int = 3
    max_uses: int
    used_count: int
    is_active: bool
    created_at: datetime


class BatchTrackOption(BaseModel):
    id: int
    title: str


class BatchJoinInfoOut(BaseModel):
    batch_code: str
    title: str
    interviewer_name: str
    company_name: str
    default_curriculum_id: int
    default_curriculum_title: str
    duration_minutes: int
    academic_year: str = "4th Year"
    custom_topics_text: str = ""
    remaining_uses: int
    is_available: bool
    available_tracks: list[BatchTrackOption] = Field(default_factory=list)


class BatchJoinRequest(BaseModel):
    candidate_name: str = Field(min_length=2, max_length=255)
    candidate_email: EmailStr
    curriculum_id: Optional[int] = None


class BatchJoinResponse(BaseModel):
    invite_token: str
    redirect_path: str


# ==============================================================================
# INTERVIEW TURNS, CODING & REPORTS
# ==============================================================================


class InterviewTurnOut(BaseModel):
    id: int
    turn_number: int
    round_type: str
    topic_tag: str
    difficulty_level: int
    ai_question: str
    candidate_answer: str
    ai_evaluation_json: dict[str, Any]
    created_at: datetime

    model_config = {"from_attributes": True}


class CodingTestCase(BaseModel):
    input: str
    expected_output: str
    is_hidden: bool = False


class CodingProblemSpec(BaseModel):
    problem_title: str
    problem_statement: str
    constraints: list[str] = Field(default_factory=list)
    examples: list[dict[str, str]] = Field(default_factory=list)
    starter_code: dict[str, str] = Field(default_factory=dict)
    test_cases: list[CodingTestCase] = Field(default_factory=list)


class CodingSubmissionOut(BaseModel):
    id: int
    problem_title: str
    problem_statement: str
    test_cases_json: list[dict[str, Any]]
    language: str
    source_code: str
    passed_count: int
    total_count: int
    execution_output: str
    ai_code_review: str
    submitted_at: datetime

    model_config = {"from_attributes": True}


class FinalReportOut(BaseModel):
    id: int
    assessment_id: int
    readiness_score: float
    strong_topics_json: list[dict[str, Any]]
    weak_topics_json: list[dict[str, Any]]
    communication_score: float
    coding_score: float
    technical_score: float
    executive_summary: str
    recommendations_json: list[str]

    model_config = {"from_attributes": True}


class AssessmentReportDetailOut(BaseModel):
    assessment: AssessmentSummaryOut
    resume_parsed_json: dict[str, Any]
    curriculum: CurriculumOut
    company_profile: CompanyProfileOut
    turns: list[InterviewTurnOut]
    coding_submissions: list[CodingSubmissionOut]
    final_report: Optional[FinalReportOut] = None


# ==============================================================================
# CANDIDATE PORTAL SCHEMAS
# ==============================================================================


class CandidateValidateOut(BaseModel):
    invite_token: str
    candidate_name: str
    candidate_email: str
    interviewer_name: str
    company_name: str
    curriculum_title: str
    duration_minutes: int
    academic_year: str = "4th Year"
    assessment_mode: str = "LIVE_INTERVIEW"
    oa_pattern: str = "CAMPUS_STANDARD"
    negative_marking: bool = False
    oa_completed: bool = False
    max_violations: int = 3
    integrity_violations_count: int = 0
    status: str
    started_at: Optional[datetime] = None


class CandidateStartResponse(BaseModel):
    status: str
    started_at: datetime
    duration_minutes: int
    interviewer_name: str
    current_turn: InterviewTurnOut
    coding_problem: Optional[CodingProblemSpec] = None
    turns: list[InterviewTurnOut] = Field(default_factory=list)
    quota_exhausted: bool = False


class CandidateAnswerRequest(BaseModel):
    turn_id: int
    answer_text: str = Field(min_length=1)


class CandidateAnswerResponse(BaseModel):
    evaluated_turn: InterviewTurnOut
    next_turn: Optional[InterviewTurnOut] = None
    coding_problem: Optional[CodingProblemSpec] = None
    should_conclude: bool = False
    is_local_repeat: bool = False
    repeat_message: Optional[str] = None
    quota_exhausted: bool = False


class CodeRunRequest(BaseModel):
    language: Literal["python", "cpp", "java"]
    source_code: str = Field(min_length=1)
    custom_input: str = ""


class CodeRunResponse(BaseModel):
    stdout: str
    stderr: str
    exit_code: int
    execution_time_ms: int
    runner_mode: str


class SampleTestsRunRequest(BaseModel):
    language: Literal["python", "cpp", "java"]
    source_code: str = Field(min_length=1)
    test_cases: list[CodingTestCase] = Field(default_factory=list)


class SampleTestsRunResponse(BaseModel):
    passed_count: int
    total_count: int
    test_results: list[dict[str, Any]]
    execution_output: str
    runner_mode: str


class CodeSubmitRequest(BaseModel):
    language: Literal["python", "cpp", "java"]
    source_code: str = Field(min_length=1)
    problem_title: str
    problem_statement: str
    test_cases: list[CodingTestCase] = Field(default_factory=list)


class CodeSubmitResponse(BaseModel):
    submission: CodingSubmissionOut
    test_results: list[dict[str, Any]]
    next_turn: Optional[InterviewTurnOut] = None
    quota_exhausted: bool = False


class CandidateFinishResponse(BaseModel):
    status: str
    completed_at: datetime
    confirmation_message: str


class ProctorEventRequest(BaseModel):
    event_type: Literal[
        "MULTI_MONITOR_DETECTED",
        "SECONDARY_LOCK_BROKEN",
        "FOCUS_LOST",
        "TAB_SWITCH",
        "FULLSCREEN_EXIT",
        "EXTERNAL_PASTE_ATTEMPT",
        "DEVTOOLS_SHORTCUT",
    ]
    detail: str = Field(default="", max_length=300)


class ProctorEventResponse(BaseModel):
    integrity_violations_count: int
    focus_violations_count: int
    max_violations: int
    should_terminate: bool


# ==============================================================================
# ONLINE ASSESSMENT (OA / EXAM MODE) SCHEMAS
# ==============================================================================


class OAMCQQuestionOut(BaseModel):
    id: str
    category: str
    topic: str
    question: str
    options: list[str]


class OACodingProblemOut(BaseModel):
    id: str
    problem_type: Literal["CODING", "DEBUGGING"] = "CODING"
    problem_title: str
    problem_statement: str
    constraints: list[str] = Field(default_factory=list)
    examples: list[dict[str, str]] = Field(default_factory=list)
    starter_code: dict[str, str] = Field(default_factory=dict)
    test_cases: list[CodingTestCase] = Field(default_factory=list)


class OAStartResponse(BaseModel):
    status: str
    assessment_mode: str
    started_at: datetime
    duration_minutes: int
    negative_marking: bool
    mcqs: list[OAMCQQuestionOut]
    coding_problems: list[OACodingProblemOut]
    quota_exhausted: bool = False


class OARunProblemRequest(BaseModel):
    problem_id: str
    language: Literal["python", "cpp", "java"]
    source_code: str = Field(min_length=1)


class OACodingSolutionItem(BaseModel):
    problem_id: str
    language: Literal["python", "cpp", "java"]
    source_code: str


class OASubmitRequest(BaseModel):
    mcq_answers: dict[str, int] = Field(default_factory=dict)
    marked_for_review: list[str] = Field(default_factory=list)
    coding_solutions: list[OACodingSolutionItem] = Field(default_factory=list)


class OASubmitResponse(BaseModel):
    status: str
    mcq_score: float
    mcq_max_score: float
    mcq_accuracy: float
    coding_score: float
    overall_oa_score: float
    oa_cutoff_passed: bool
    next_route: str
    summary_message: str
