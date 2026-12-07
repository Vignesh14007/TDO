from datetime import date
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.task import TaskOut


class OverallFactorOut(BaseModel):
    factor: float
    samples: int


class CategoryFactorOut(BaseModel):
    category: str
    factor: float
    samples: int


class FactorsOut(BaseModel):
    overall: OverallFactorOut
    by_category: List[CategoryFactorOut]


class MoveSuggestion(BaseModel):
    task_id: int
    title: str
    priority: str
    adjusted_minutes: int


class PlannerTodayOut(BaseModel):
    """Will today's pending work fit in what is left of the user's day?"""

    date: date
    day_start_minute: int
    day_end_minute: int
    minutes_left: int
    planned_minutes: int  # sum of estimates as entered
    adjusted_minutes: int  # sum of estimates x the user's factor for each category
    unestimated_count: int  # pending tasks without a duration (not summed)
    fits: bool
    overflow_minutes: int
    suggestions: List[MoveSuggestion]  # one-off tasks to move to tomorrow; empty when it fits
    fits_after_suggestions: bool
    factors: FactorsOut


class PlannerMoveIn(BaseModel):
    task_ids: List[int] = Field(..., min_length=1)
    to_date: date


class TriageItemOut(TaskOut):
    """A leftover: a pending one-off task dated before today."""

    days_overdue: int
    adjusted_minutes: Optional[int] = None  # duration x the user's factor; null without a duration


class TriageListOut(BaseModel):
    items: List[TriageItemOut]  # oldest first, at most 20
    total_count: int


class TriageDecision(BaseModel):
    task_id: int
    action: Literal["today", "move", "shrink", "drop"]
    to_date: Optional[date] = None  # move only
    duration: Optional[int] = None  # shrink only


class TriageIn(BaseModel):
    decisions: List[TriageDecision] = Field(..., min_length=1, max_length=100)


class TriageResultOut(BaseModel):
    updated: List[TaskOut]
    planner: PlannerTodayOut
