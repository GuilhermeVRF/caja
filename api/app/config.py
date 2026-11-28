"""Application settings loaded from environment variables."""

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the Cajá API."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://caja:caja@localhost:5432/caja"
    jwt_secret: str = "change-me"
    jwt_expiration_days: int = 30
    cookie_secure: bool = False
    anthropic_api_key: str | None = None
    agent_model: str = "claude-opus-5-5"
    agent_effort: str = "medium"
    data_dir: Path = Path(__file__).resolve().parent.parent / "data"

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, url: str) -> str:
        """Accept plain ``postgres://``/``postgresql://`` URLs, as provided by Railway."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url


@lru_cache
def get_settings() -> Settings:
    """Return the cached settings instance."""
    return Settings()
