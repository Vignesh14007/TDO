from typing import List, Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.task import TaskCreate


class CaptureIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Type at least one task.")
        return v


class CaptureOut(BaseModel):
    """Drafts to review; nothing has been saved."""

    drafts: List[TaskCreate]
    warnings: List[str]
    source: Literal["llm", "fallback"]


class CaptureStatusOut(BaseModel):
    """Whether AI reading is set up on this server. Never includes the key."""

    ai_configured: bool
    model: str
