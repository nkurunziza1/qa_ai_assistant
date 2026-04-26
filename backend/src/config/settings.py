from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = Field(...)
    app_env: str = Field(...)
    api_prefix: str = Field(...)
    cors_origins: str = Field(...)

    mongodb_uri: str
    mongodb_db: str = Field(...)
    mongodb_vector_index: str = Field(...)

    openai_api_key: str
    openai_base_url: str | None = None
    openai_chat_model: str = Field(...)
    openai_embedding_model: str = Field(...)

    github_client_id: str
    github_client_secret: str
    github_oauth_redirect_uri: str
    github_app_base_url: str = Field(...)

    clerk_secret_key: str | None = None
    clerk_jwks_url: str | None = None
    skip_clerk_jwt_verify: bool = False

    @field_validator("clerk_jwks_url", mode="before")
    @classmethod
    def normalize_clerk_jwks_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return None
            lower = stripped.lower()
            if "your-clerk" in lower or "<your-" in lower or "<user>" in lower:
                return None
            return stripped
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
