from datetime import date, datetime
from typing import Optional
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator


class TaskBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    task_date: date
    due_date: Optional[date] = None
    priority: str = Field(default="medium", pattern="^(low|medium|high)$")
    category: str = Field(default="general", min_length=1, max_length=50)
    duration: Optional[int] = Field(None, ge=1, le=1440)  # in minutes (max 24 hours)
    goal_id: Optional[int] = None


class TaskCreate(TaskBase):
    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Title cannot be empty.")
        return v

    @model_validator(mode="after")
    def due_date_not_before_task_date(self) -> "TaskCreate":
        if self.due_date is not None and self.due_date < self.task_date:
            raise ValueError("Due date cannot be before the task date.")
        return self


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    task_date: Optional[date] = None
    due_date: Optional[date] = None
    priority: Optional[str] = Field(None, pattern="^(low|medium|high)$")
    category: Optional[str] = Field(None, min_length=1, max_length=50)
    duration: Optional[int] = Field(None, ge=1, le=1440)
    goal_id: Optional[int] = None
    status: Optional[str] = Field(None, pattern="^(pending|completed|cancelled)$")

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            raise ValueError("Title cannot be empty.")
        return v


class TaskOut(TaskBase):
    id: int
    user_id: int
    status: str
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
