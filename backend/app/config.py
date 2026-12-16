"""Application configuration using Pydantic Settings."""

from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Environment-backed settings for TechScreen Assess."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "TechScreen Assess API"
    ENVIRONMENT: str = "development"

    DATABASE_URL: str = "sqlite+aiosqlite:///./techscreen.db"

    GEMINI_API_KEY: str = ""
    GEMINI_API_KEYS: str = ""
    GEMINI_MODEL: str = "gemini-3-flash-preview"
    GEMINI_QA_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_FALLBACK_MODELS: str = "gemini-3.5-flash-lite"

    ADMIN_EMAIL: str = "admin@techscreen.io"
    ADMIN_PASSWORD: str = "ChangeMeStrongPassword123!"

    JWT_SECRET: str = "dev-only-change-this-secret-key-in-production-32bytes"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 720

    ONLINECOMPILER_API_KEY: str = ""
    ONLINECOMPILER_API_URL: str = "https://api.onlinecompiler.io/api/v2/run-code"

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def gemini_api_keys_list(self) -> List[str]:
        """Return deduplicated list of configured Gemini API keys in priority order."""
        raw_parts = [self.GEMINI_API_KEY, self.GEMINI_API_KEYS]
        keys: List[str] = []
        for chunk in raw_parts:
            for item in chunk.split(","):
                k = item.strip()
                if k and k != "your_gemini_api_key_here" and k not in keys:
                    keys.append(k)
        return keys

    @property
    def gemini_models_list(self) -> List[str]:
        """Return deduplicated list of standard Gemini models in priority order."""
        raw_parts = [self.GEMINI_MODEL, self.GEMINI_FALLBACK_MODELS]
        models: List[str] = []
        for chunk in raw_parts:
            for item in chunk.split(","):
                m = item.strip()
                if m and m not in models:
                    models.append(m)
        return models

    @property
    def gemini_qa_models_list(self) -> List[str]:
        """Return lowest-cost Flash model tier first for routine live Q&A turns."""
        raw_parts = [self.GEMINI_QA_MODEL, self.GEMINI_FALLBACK_MODELS, self.GEMINI_MODEL]
        models: List[str] = []
        for chunk in raw_parts:
            for item in chunk.split(","):
                m = item.strip()
                if m and m not in models:
                    models.append(m)
        return models

    @property
    def async_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = "postgresql+asyncpg://" + url[len("postgres://") :]
        elif url.startswith("postgresql://") and "+asyncpg" not in url:
            url = "postgresql+asyncpg://" + url[len("postgresql://") :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
