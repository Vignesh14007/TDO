from typing import Annotated, List, Optional, Union
from pydantic import AnyHttpUrl, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "TDO"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"

    SECRET_KEY: str 
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    ALGORITHM: str = "HS256"

    # Natural-language capture (Gemini free tier). No key: the offline parser is used.
    GEMINI_API_KEY: Optional[str] = None
    # gemini-2.5-flash-lite is closed to new API keys (404), so default to its successor.
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    LLM_TIMEOUT_SECONDS: float = 10

    # Rate limiting. Read the client IP from proxy headers only behind a proxy that sets them
    # (Cloudflare in front of Render). Off by default so clients can't spoof their IP locally.
    TRUST_PROXY_HEADERS: bool = False
    # Turn off only for local e2e runs (env var on the uvicorn command). Refused in production.
    RATE_LIMIT_ENABLED: bool = True

    # PostgreSQL Database URL
    DATABASE_URL: str

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def assemble_db_connection(cls, v: str) -> str:
        if isinstance(v, str):
            if v.startswith("postgres://"):
                return v.replace("postgres://", "postgresql+psycopg2://", 1)
            elif v.startswith("postgresql://") and not v.startswith("postgresql+"):
                return v.replace("postgresql://", "postgresql+psycopg2://", 1)
        return v

    # CORS origins
    BACKEND_CORS_ORIGINS: Annotated[List[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str) and not v.startswith("["):
            return [i.strip().rstrip("/") for i in v.split(",") if i.strip()]
        elif isinstance(v, str) and v.startswith("["):
            import json
            try:
                return [str(i).strip().rstrip("/") for i in json.loads(v)]
            except Exception:
                return [v.rstrip("/")]
        if isinstance(v, list):
            return [str(i).strip().rstrip("/") for i in v]
        return v

    @model_validator(mode="after")
    def check_secret_key_strength(self) -> "Settings":
        if self.ENVIRONMENT == "production" and (
            len(self.SECRET_KEY) < 32 or "change-in-production" in self.SECRET_KEY
        ):
            raise ValueError(
                "SECRET_KEY is too weak for production. Generate one with: openssl rand -hex 32"
            )
        if self.ENVIRONMENT == "production" and not self.RATE_LIMIT_ENABLED:
            raise ValueError("RATE_LIMIT_ENABLED must be true in production.")
        return self

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )


settings = Settings()
