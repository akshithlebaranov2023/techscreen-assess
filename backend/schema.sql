-- TechScreen Assess - PostgreSQL Schema (Supabase Free Tier Compatible)
-- Run directly in Supabase SQL Editor or let FastAPI auto-create on startup.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS admins (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_profiles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    style_prompt TEXT NOT NULL,
    custom_notes TEXT NOT NULL DEFAULT '',
    is_preset BOOLEAN NOT NULL DEFAULT TRUE,
    oa_exam_weight INTEGER NOT NULL DEFAULT 0,
    dsa_weight INTEGER NOT NULL DEFAULT 40,
    machine_coding_lld_weight INTEGER NOT NULL DEFAULT 0,
    cs_fundamentals_weight INTEGER NOT NULL DEFAULT 25,
    system_design_weight INTEGER NOT NULL DEFAULT 20,
    debugging_code_review_weight INTEGER NOT NULL DEFAULT 0,
    behavioral_weight INTEGER NOT NULL DEFAULT 15
);

CREATE TABLE IF NOT EXISTS curricula (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    is_preset BOOLEAN NOT NULL DEFAULT FALSE,
    raw_source_text TEXT NOT NULL DEFAULT '',
    parsed_topics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS batch_links (
    id SERIAL PRIMARY KEY,
    batch_code VARCHAR(32) NOT NULL UNIQUE,
    title VARCHAR(255) NOT NULL DEFAULT 'Group Technical Assessment',
    interviewer_name VARCHAR(255) NOT NULL DEFAULT 'Karthik Rao, Principal Engineer',
    curriculum_id INTEGER NOT NULL REFERENCES curricula(id) ON DELETE RESTRICT,
    company_profile_id INTEGER NOT NULL REFERENCES company_profiles(id) ON DELETE RESTRICT,
    duration_minutes INTEGER NOT NULL DEFAULT 45,
    academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year',
    custom_topics_text TEXT NOT NULL DEFAULT '',
    custom_company_name VARCHAR(120) NOT NULL DEFAULT '',
    evaluation_weights JSONB NOT NULL DEFAULT '{}'::jsonb,
    assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW',
    oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD',
    negative_marking BOOLEAN NOT NULL DEFAULT FALSE,
    oa_exam_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    max_violations INTEGER NOT NULL DEFAULT 3,
    max_uses INTEGER NOT NULL DEFAULT 20,
    used_count INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batch_links_code ON batch_links(batch_code);

CREATE TABLE IF NOT EXISTS assessments (
    id SERIAL PRIMARY KEY,
    invite_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    batch_link_id INTEGER NULL REFERENCES batch_links(id) ON DELETE SET NULL,
    candidate_name VARCHAR(255) NOT NULL,
    candidate_email VARCHAR(255) NOT NULL,
    interviewer_name VARCHAR(255) NOT NULL DEFAULT 'Karthik Rao, Principal Engineer',
    resume_raw_text TEXT NOT NULL DEFAULT '',
    resume_parsed_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    session_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    token_usage_log JSONB NOT NULL DEFAULT '{"total_input_tokens": 0, "total_output_tokens": 0, "compiler_runs_count": 0}'::jsonb,
    curriculum_id INTEGER NOT NULL REFERENCES curricula(id) ON DELETE RESTRICT,
    company_profile_id INTEGER NOT NULL REFERENCES company_profiles(id) ON DELETE RESTRICT,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED')),
    duration_minutes INTEGER NOT NULL DEFAULT 45,
    academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year',
    custom_topics_text TEXT NOT NULL DEFAULT '',
    custom_company_name VARCHAR(120) NOT NULL DEFAULT '',
    evaluation_weights JSONB NOT NULL DEFAULT '{}'::jsonb,
    assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW',
    oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD',
    negative_marking BOOLEAN NOT NULL DEFAULT FALSE,
    oa_exam_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    max_violations INTEGER NOT NULL DEFAULT 3,
    integrity_violations_count INTEGER NOT NULL DEFAULT 0,
    proctoring_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    started_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_assessments_invite_token ON assessments(invite_token);
CREATE INDEX IF NOT EXISTS idx_assessments_status ON assessments(status);

CREATE TABLE IF NOT EXISTS interview_turns (
    id SERIAL PRIMARY KEY,
    assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    turn_number INTEGER NOT NULL,
    round_type VARCHAR(32) NOT NULL CHECK (round_type IN ('TECHNICAL_QA', 'CODING', 'BEHAVIORAL')),
    topic_tag VARCHAR(120) NOT NULL DEFAULT 'General',
    difficulty_level INTEGER NOT NULL DEFAULT 2 CHECK (difficulty_level BETWEEN 1 AND 5),
    ai_question TEXT NOT NULL,
    candidate_answer TEXT NOT NULL DEFAULT '',
    ai_evaluation_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interview_turns_assessment ON interview_turns(assessment_id, turn_number);

CREATE TABLE IF NOT EXISTS coding_submissions (
    id SERIAL PRIMARY KEY,
    assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    problem_title VARCHAR(255) NOT NULL,
    problem_statement TEXT NOT NULL,
    test_cases_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    language VARCHAR(32) NOT NULL DEFAULT 'python',
    source_code TEXT NOT NULL DEFAULT '',
    passed_count INTEGER NOT NULL DEFAULT 0,
    total_count INTEGER NOT NULL DEFAULT 0,
    execution_output TEXT NOT NULL DEFAULT '',
    ai_code_review TEXT NOT NULL DEFAULT '',
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coding_submissions_assessment ON coding_submissions(assessment_id);

CREATE TABLE IF NOT EXISTS final_reports (
    id SERIAL PRIMARY KEY,
    assessment_id INTEGER NOT NULL UNIQUE REFERENCES assessments(id) ON DELETE CASCADE,
    readiness_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    strong_topics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    weak_topics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    communication_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    coding_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    technical_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    executive_summary TEXT NOT NULL DEFAULT '',
    recommendations_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS cached_coding_problems (
    id SERIAL PRIMARY KEY,
    curriculum_id INTEGER NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
    company_profile_id INTEGER NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
    problem_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (curriculum_id, company_profile_id)
);

CREATE TABLE IF NOT EXISTS cached_oa_exams (
    id SERIAL PRIMARY KEY,
    curriculum_id INTEGER NOT NULL REFERENCES curricula(id) ON DELETE CASCADE,
    company_profile_id INTEGER NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
    academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year',
    exam_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (curriculum_id, company_profile_id, academic_year)
);
