from datetime import date, datetime
from typing import Literal, Optional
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
    recurrence: Literal["none", "daily", "weekly"] = "none"
    # Weekly only. Weekday bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64.
    recurrence_days: Optional[int] = Field(None, ge=1, le=127)
    # Last possible occurrence, inclusive.
    recurrence_end_date: Optional[date] = None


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

    @model_validator(mode="after")
    def recurrence_rule_is_consistent(self) -> "TaskCreate":
        if self.recurrence == "weekly":
            if self.recurrence_days is None:
                raise ValueError("Pick at least one weekday for a weekly task.")
        else:
            # Weekdays only mean something for weekly tasks.
            self.recurrence_days = None
        if self.recurrence_end_date is not None:
            if self.recurrence == "none":
                raise ValueError("Only repeating tasks can have an end date.")
            if self.recurrence_end_date < self.task_date:
                raise ValueError("The repeat end date cannot be before the task date.")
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
    recurrence: Optional[Literal["none", "daily", "weekly"]] = None
    recurrence_days: Optional[int] = Field(None, ge=1, le=127)
    recurrence_end_date: Optional[date] = None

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
    # Actual minutes spent. On an occurrence of a recurring task it is that day's.
    actual_minutes: Optional[int] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TaskActualTimeIn(BaseModel):
    """Body of PUT /tasks/{id}/actual-time. actual_minutes: null clears it.

    date picks the occurrence of a recurring task; ignored for one-off tasks.
    """

    actual_minutes: Optional[int] = Field(..., ge=1, le=1440)
    occurrence_date: Optional[date] = Field(None, alias="date")

    model_config = ConfigDict(populate_by_name=True)


class TaskOccurrenceOut(TaskOut):
    """A task on one date, as list views see it.

    For a recurring task, status and completed_at belong to the occurrence
    (completed when a TaskCompletion exists for occurrence_date). For a
    non-recurring task, occurrence_date is task_date and everything else is
    the task's own.
    """

    occurrence_date: date
    is_recurring: bool


class TaskSeriesOut(TaskOut):
    """A repeating task as a whole, with the first day it occurs on or after today."""

    next_occurrence: Optional[date] = None
