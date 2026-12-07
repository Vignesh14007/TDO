from datetime import date
from typing import List

from pydantic import BaseModel, Field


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
