"""Async SQLAlchemy database engine and session management."""

import uuid
from collections.abc import AsyncGenerator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings


class Base(DeclarativeBase):
    """Declarative base for ORM models."""


settings = get_settings()
db_url = settings.async_database_url

engine_kwargs: dict = {
    "echo": False,
    "pool_pre_ping": True,
}

# Supabase PgBouncer transaction pooler compatibility: disable both asyncpg and SQLAlchemy statement caches
if db_url.startswith("postgresql+asyncpg://"):
    engine_kwargs["connect_args"] = {
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
        "prepared_statement_name_func": lambda: f"__asyncpg_{uuid.uuid4()}__",
    }

engine = create_async_engine(db_url, **engine_kwargs)
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db() -> None:
    """Create all tables and apply idempotent column migrations if missing."""
    from app import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_assessment_columns(conn)


async def _ensure_assessment_columns(conn) -> None:
    """Add session_state_json and token_usage_log safely to existing databases."""
    if db_url.startswith("postgresql"):
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS session_state_json JSONB NOT NULL DEFAULT '{}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS token_usage_log JSONB NOT NULL DEFAULT "
                "'{\"total_input_tokens\": 0, \"total_output_tokens\": 0, \"compiler_runs_count\": 0}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS batch_link_id INTEGER NULL REFERENCES batch_links(id) ON DELETE SET NULL"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year'"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS custom_topics_text TEXT NOT NULL DEFAULT ''"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year'"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS custom_topics_text TEXT NOT NULL DEFAULT ''"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS max_violations INTEGER NOT NULL DEFAULT 3"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS integrity_violations_count INTEGER NOT NULL DEFAULT 0"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS proctoring_events JSONB NOT NULL DEFAULT '[]'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS max_violations INTEGER NOT NULL DEFAULT 3"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS custom_company_name VARCHAR(120) NOT NULL DEFAULT ''"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS evaluation_weights JSONB NOT NULL DEFAULT '{}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS custom_company_name VARCHAR(120) NOT NULL DEFAULT ''"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS evaluation_weights JSONB NOT NULL DEFAULT '{}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE company_profiles "
                "ADD COLUMN IF NOT EXISTS custom_notes TEXT NOT NULL DEFAULT ''"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE company_profiles "
                "ADD COLUMN IF NOT EXISTS is_preset BOOLEAN NOT NULL DEFAULT TRUE"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE company_profiles "
                "ADD COLUMN IF NOT EXISTS oa_exam_weight INTEGER NOT NULL DEFAULT 0"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE company_profiles "
                "ADD COLUMN IF NOT EXISTS machine_coding_lld_weight INTEGER NOT NULL DEFAULT 0"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE company_profiles "
                "ADD COLUMN IF NOT EXISTS debugging_code_review_weight INTEGER NOT NULL DEFAULT 0"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW'"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS negative_marking BOOLEAN NOT NULL DEFAULT FALSE"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS oa_exam_state_json JSONB NOT NULL DEFAULT '{}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW'"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS negative_marking BOOLEAN NOT NULL DEFAULT FALSE"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS oa_exam_state_json JSONB NOT NULL DEFAULT '{}'::jsonb"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE assessments "
                "ADD COLUMN IF NOT EXISTS oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD'"
            )
        )
        await conn.execute(
            text(
                "ALTER TABLE batch_links "
                "ADD COLUMN IF NOT EXISTS oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD'"
            )
        )
    else:
        res = await conn.execute(text("PRAGMA table_info(assessments)"))
        cols = {row[1] for row in res.fetchall()}
        if "session_state_json" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN session_state_json TEXT NOT NULL DEFAULT '{}'")
            )
        if "token_usage_log" not in cols:
            await conn.execute(
                text(
                    "ALTER TABLE assessments ADD COLUMN token_usage_log TEXT NOT NULL "
                    "DEFAULT '{\"total_input_tokens\": 0, \"total_output_tokens\": 0, \"compiler_runs_count\": 0}'"
                )
            )
        if "batch_link_id" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN batch_link_id INTEGER NULL")
            )
        if "academic_year" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year'")
            )
        if "custom_topics_text" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN custom_topics_text TEXT NOT NULL DEFAULT ''")
            )
        if "max_violations" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN max_violations INTEGER NOT NULL DEFAULT 3")
            )
        if "integrity_violations_count" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN integrity_violations_count INTEGER NOT NULL DEFAULT 0")
            )
        if "proctoring_events" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN proctoring_events TEXT NOT NULL DEFAULT '[]'")
            )
        if "custom_company_name" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN custom_company_name VARCHAR(120) NOT NULL DEFAULT ''")
            )
        if "evaluation_weights" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN evaluation_weights TEXT NOT NULL DEFAULT '{}'")
            )
        res_b = await conn.execute(text("PRAGMA table_info(batch_links)"))
        cols_b = {row[1] for row in res_b.fetchall()}
        if "academic_year" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN academic_year VARCHAR(32) NOT NULL DEFAULT '4th Year'")
            )
        if "custom_topics_text" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN custom_topics_text TEXT NOT NULL DEFAULT ''")
            )
        if "max_violations" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN max_violations INTEGER NOT NULL DEFAULT 3")
            )
        if "custom_company_name" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN custom_company_name VARCHAR(120) NOT NULL DEFAULT ''")
            )
        if "evaluation_weights" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN evaluation_weights TEXT NOT NULL DEFAULT '{}'")
            )
        if "assessment_mode" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW'")
            )
        if "negative_marking" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN negative_marking BOOLEAN NOT NULL DEFAULT 0")
            )
        if "oa_exam_state_json" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN oa_exam_state_json TEXT NOT NULL DEFAULT '{}'")
            )
        if "assessment_mode" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN assessment_mode VARCHAR(32) NOT NULL DEFAULT 'LIVE_INTERVIEW'")
            )
        if "negative_marking" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN negative_marking BOOLEAN NOT NULL DEFAULT 0")
            )
        if "oa_exam_state_json" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN oa_exam_state_json TEXT NOT NULL DEFAULT '{}'")
            )
        if "oa_pattern" not in cols:
            await conn.execute(
                text("ALTER TABLE assessments ADD COLUMN oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD'")
            )
        if "oa_pattern" not in cols_b:
            await conn.execute(
                text("ALTER TABLE batch_links ADD COLUMN oa_pattern VARCHAR(32) NOT NULL DEFAULT 'CAMPUS_STANDARD'")
            )
        res_c = await conn.execute(text("PRAGMA table_info(company_profiles)"))
        cols_c = {row[1] for row in res_c.fetchall()}
        if "custom_notes" not in cols_c:
            await conn.execute(
                text("ALTER TABLE company_profiles ADD COLUMN custom_notes TEXT NOT NULL DEFAULT ''")
            )
        if "is_preset" not in cols_c:
            await conn.execute(
                text("ALTER TABLE company_profiles ADD COLUMN is_preset BOOLEAN NOT NULL DEFAULT 1")
            )
        if "oa_exam_weight" not in cols_c:
            await conn.execute(
                text("ALTER TABLE company_profiles ADD COLUMN oa_exam_weight INTEGER NOT NULL DEFAULT 0")
            )
        if "machine_coding_lld_weight" not in cols_c:
            await conn.execute(
                text("ALTER TABLE company_profiles ADD COLUMN machine_coding_lld_weight INTEGER NOT NULL DEFAULT 0")
            )
        if "debugging_code_review_weight" not in cols_c:
            await conn.execute(
                text("ALTER TABLE company_profiles ADD COLUMN debugging_code_review_weight INTEGER NOT NULL DEFAULT 0")
            )
