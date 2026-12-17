import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.toString().trim() || "http://localhost:8000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
});

apiClient.interceptors.request.use((config) => {
  const url = config.url || "";
  if (url.startsWith("/api/admin") && !url.startsWith("/api/admin/login")) {
    const token = localStorage.getItem("ts_admin_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  const activeInvite = sessionStorage.getItem("ts_invite_token");
  if (activeInvite && url.startsWith("/api/candidate")) {
    config.headers["X-Invite-Token"] = activeInvite;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      error?.response?.status === 401 &&
      window.location.pathname.startsWith("/admin") &&
      window.location.pathname !== "/admin/login"
    ) {
      localStorage.removeItem("ts_admin_token");
      window.location.href = "/admin/login";
    }
    return Promise.reject(error);
  }
);

// ==============================================================================
// TYPES
// ==============================================================================

export interface CompanyProfile {
  id: number;
  name: string;
  style_prompt: string;
  custom_notes?: string;
  is_preset?: boolean;
  oa_exam_weight: number;
  dsa_weight: number;
  machine_coding_lld_weight: number;
  cs_fundamentals_weight: number;
  system_design_weight: number;
  debugging_code_review_weight: number;
  behavioral_weight: number;
}

export interface TopicSpec {
  topic: string;
  subtopics: string[];
  weight: number;
  sample_focus: string;
}

export interface Curriculum {
  id: number;
  title: string;
  is_preset: boolean;
  raw_source_text: string;
  parsed_topics_json: TopicSpec[];
  created_at: string;
}

export interface BatchLink {
  id: number;
  batch_code: string;
  title: string;
  interviewer_name: string;
  curriculum_id: number;
  curriculum_title: string;
  company_profile_id: number;
  company_name: string;
  duration_minutes: number;
  academic_year?: string;
  custom_topics_text?: string;
  custom_company_name?: string;
  evaluation_weights?: {
    oa_exam: number;
    dsa: number;
    machine_coding_lld: number;
    cs_fundamentals: number;
    system_design: number;
    debugging_code_review: number;
    behavioral: number;
  };
  assessment_mode?: "OA_EXAM" | "LIVE_INTERVIEW" | "FULL_LOOP";
  oa_pattern?: "CAMPUS_STANDARD" | "PRODUCT_TECH";
  negative_marking?: boolean;
  auto_completed_reason?: string;
  oa_exam_state_json?: {
    oa_submitted?: boolean;
    oa_pattern?: "CAMPUS_STANDARD" | "PRODUCT_TECH";
    mcq_score?: number;
    mcq_max_score?: number;
    mcq_accuracy?: number;
    coding_score?: number;
    overall_oa_score?: number;
    oa_cutoff_passed?: boolean;
    section_breakdown?: Record<
      "QUANT" | "REASONING" | "TECHNICAL",
      { correct: number; total: number; accuracy: number | null }
    >;
    mcq_breakdown?: Array<{
      id: string;
      topic: string;
      category: string;
      question: string;
      chosen_index: number | null;
      correct_index: number;
      is_correct: boolean;
      explanation: string;
    }>;
  };
  max_violations?: number;
  max_uses: number;
  used_count: number;
  is_active: boolean;
  created_at: string;
}

export interface BatchJoinInfo {
  batch_code: string;
  title: string;
  interviewer_name: string;
  company_name: string;
  default_curriculum_id: number;
  default_curriculum_title: string;
  duration_minutes: number;
  remaining_uses: number;
  is_available: boolean;
  available_tracks: Array<{ id: number; title: string }>;
}

export interface BatchJoinResult {
  invite_token: string;
  redirect_path: string;
}

export interface ProctorEvent {
  event_type:
    | "MULTI_MONITOR_DETECTED"
    | "SECONDARY_LOCK_BROKEN"
    | "FOCUS_LOST"
    | "TAB_SWITCH"
    | "FULLSCREEN_EXIT"
    | "EXTERNAL_PASTE_ATTEMPT"
    | "DEVTOOLS_SHORTCUT";
  detail: string;
  timestamp: string;
}

export interface AssessmentSummary {
  id: number;
  invite_token: string;
  batch_link_id?: number | null;
  candidate_name: string;
  candidate_email: string;
  interviewer_name: string;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
  duration_minutes: number;
  academic_year?: string;
  custom_topics_text?: string;
  custom_company_name?: string;
  evaluation_weights?: {
    oa_exam: number;
    dsa: number;
    machine_coding_lld: number;
    cs_fundamentals: number;
    system_design: number;
    debugging_code_review: number;
    behavioral: number;
  };
  assessment_mode?: "OA_EXAM" | "LIVE_INTERVIEW" | "FULL_LOOP";
  oa_pattern?: "CAMPUS_STANDARD" | "PRODUCT_TECH";
  negative_marking?: boolean;
  auto_completed_reason?: string;
  oa_exam_state_json?: {
    oa_submitted?: boolean;
    oa_pattern?: "CAMPUS_STANDARD" | "PRODUCT_TECH";
    mcq_score?: number;
    mcq_max_score?: number;
    mcq_accuracy?: number;
    coding_score?: number;
    overall_oa_score?: number;
    oa_cutoff_passed?: boolean;
    section_breakdown?: Record<
      "QUANT" | "REASONING" | "TECHNICAL",
      { correct: number; total: number; accuracy: number | null }
    >;
    mcq_breakdown?: Array<{
      id: string;
      topic: string;
      category: string;
      question: string;
      chosen_index: number | null;
      correct_index: number;
      is_correct: boolean;
      explanation: string;
    }>;
  };
  max_violations?: number;
  integrity_violations_count?: number;
  proctoring_events?: ProctorEvent[];
  curriculum_title: string;
  company_name: string;
  started_at?: string | null;
  completed_at?: string | null;
  readiness_score?: number | null;
  token_usage_log?: {
    total_input_tokens: number;
    total_output_tokens: number;
    compiler_runs_count: number;
  };
}

export interface InterviewTurn {
  id: number;
  turn_number: number;
  round_type: "TECHNICAL_QA" | "CODING" | "BEHAVIORAL";
  topic_tag: string;
  difficulty_level: number;
  ai_question: string;
  candidate_answer: string;
  ai_evaluation_json: Record<string, unknown>;
  created_at: string;
}

export interface CodingTestCase {
  input: string;
  expected_output: string;
  is_hidden: boolean;
}

export interface CodingProblemSpec {
  problem_title: string;
  problem_statement: string;
  constraints: string[];
  examples: Array<{ input: string; output: string; explanation?: string }>;
  starter_code: Record<"python" | "cpp" | "java", string>;
  test_cases: CodingTestCase[];
}

export interface CodingSubmission {
  id: number;
  problem_title: string;
  problem_statement: string;
  test_cases_json: CodingTestCase[];
  language: "python" | "cpp" | "java";
  source_code: string;
  passed_count: number;
  total_count: number;
  execution_output: string;
  ai_code_review: string;
  submitted_at: string;
}

export interface FinalReport {
  id: number;
  assessment_id: number;
  readiness_score: number;
  strong_topics_json: Array<{ topic: string; score: number; evidence?: string }>;
  weak_topics_json: Array<{ topic: string; score: number; gap?: string }>;
  communication_score: number;
  coding_score: number;
  technical_score: number;
  executive_summary: string;
  recommendations_json: string[];
}

export interface AssessmentReportDetail {
  assessment: AssessmentSummary;
  resume_parsed_json: {
    skills?: string[];
    projects?: Array<{ name: string; tech_stack?: string[]; summary?: string }>;
    experience_summary?: string;
    education?: string;
  };
  curriculum: Curriculum;
  company_profile: CompanyProfile;
  turns: InterviewTurn[];
  coding_submissions: CodingSubmission[];
  final_report: FinalReport | null;
}

export interface CandidateValidateInfo {
  invite_token: string;
  candidate_name: string;
  candidate_email: string;
  interviewer_name: string;
  company_name: string;
  curriculum_title: string;
  duration_minutes: number;
  academic_year?: string;
  assessment_mode?: "OA_EXAM" | "LIVE_INTERVIEW" | "FULL_LOOP";
  negative_marking?: boolean;
  oa_completed?: boolean;
  max_violations?: number;
  integrity_violations_count?: number;
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
  started_at?: string | null;
}

export interface CandidateStartData {
  status: string;
  started_at: string;
  duration_minutes: number;
  interviewer_name: string;
  current_turn: InterviewTurn;
  coding_problem: CodingProblemSpec | null;
  turns: InterviewTurn[];
  quota_exhausted?: boolean;
}

export interface CandidateAnswerData {
  evaluated_turn: InterviewTurn;
  next_turn: InterviewTurn | null;
  coding_problem: CodingProblemSpec | null;
  should_conclude: boolean;
  is_local_repeat?: boolean;
  repeat_message?: string | null;
  quota_exhausted?: boolean;
}

export interface OAMCQQuestion {
  id: string;
  category: string;
  topic: string;
  question: string;
  options: string[];
}

export interface OACodingProblem {
  id: string;
  problem_type: "CODING" | "DEBUGGING";
  problem_title: string;
  problem_statement: string;
  constraints: string[];
  examples: Array<{ input: string; output: string }>;
  starter_code: Record<"python" | "cpp" | "java", string>;
  test_cases: CodingTestCase[];
}

export interface OAStartData {
  status: string;
  assessment_mode: string;
  started_at: string;
  duration_minutes: number;
  negative_marking: boolean;
  mcqs: OAMCQQuestion[];
  coding_problems: OACodingProblem[];
  quota_exhausted?: boolean;
}

export interface OASubmitResult {
  status: string;
  mcq_score: number;
  mcq_max_score: number;
  mcq_accuracy: number;
  coding_score: number;
  overall_oa_score: number;
  oa_cutoff_passed: boolean;
  next_route: string;
  summary_message: string;
}

export interface SampleTestsRunResult {
  passed_count: number;
  total_count: number;
  test_results: Array<{
    case_number: number;
    is_hidden: boolean;
    passed: boolean;
    input: string;
    expected: string;
    actual: string;
    execution_time_ms: number;
  }>;
  execution_output: string;
  runner_mode: string;
}

export interface CodeRunResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  execution_time_ms: number;
  runner_mode: string;
}

export interface CodeSubmitResult {
  submission: CodingSubmission;
  test_results: Array<{
    case_number: number;
    is_hidden: boolean;
    passed: boolean;
    input: string;
    expected: string;
    actual: string;
    execution_time_ms: number;
  }>;
  next_turn: InterviewTurn | null;
  quota_exhausted?: boolean;
}
