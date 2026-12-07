"""How far off a user's duration estimates usually are.

A sample is one completed task (or recurring day) with both an estimate
(Task.duration) and an actual time (actual_minutes). Its ratio is
actual / estimated; the factor is the median ratio, so one forgotten timer
does not skew it. Per category when the category has enough samples, else
overall, else 1.0; always clamped to [MIN_FACTOR, MAX_FACTOR].
"""
from dataclasses import dataclass, field
from datetime import date, timedelta
from statistics import median
from typing import Dict, Iterable, List, Optional

from sqlalchemy.orm import Session

from app.models.task import Task
from app.models.task_completion import TaskCompletion

WINDOW_DAYS = 60  # samples from the last 60 days, today included
MIN_SAMPLES = 5
MIN_FACTOR = 0.5
MAX_FACTOR = 3.0
DEFAULT_FACTOR = 1.0


@dataclass(frozen=True)
class Sample:
    estimated: int
    actual: int
    category: str


@dataclass(frozen=True)
class OverallFactor:
    factor: float
    samples: int


@dataclass(frozen=True)
class CategoryFactor:
    category: str
    factor: float  # already resolved through the fallback chain
    samples: int


@dataclass(frozen=True)
class EstimationFactors:
    overall: OverallFactor
    by_category: List[CategoryFactor] = field(default_factory=list)

    def for_category(self, category: str) -> float:
        for c in self.by_category:
            if c.category == category:
                return c.factor
        return self.overall.factor


def _clamp(value: float) -> float:
    return round(min(MAX_FACTOR, max(MIN_FACTOR, value)), 2)


def median_ratio(samples: Iterable[Sample]) -> Optional[float]:
    """Median of actual / estimated, or None with fewer than MIN_SAMPLES samples."""
    ratios = [s.actual / s.estimated for s in samples if s.estimated > 0]
    if len(ratios) < MIN_SAMPLES:
        return None
    return median(ratios)


def compute_factors(samples: Iterable[Sample]) -> EstimationFactors:
    """Factors from samples. Fallback: category -> overall -> 1.0, then clamped."""
    samples = [s for s in samples if s.estimated > 0]
    overall_raw = median_ratio(samples)
    overall = _clamp(overall_raw if overall_raw is not None else DEFAULT_FACTOR)

    groups: Dict[str, List[Sample]] = {}
    for s in samples:
        groups.setdefault(s.category, []).append(s)

    by_category = []
    for category in sorted(groups):
        raw = median_ratio(groups[category])
        by_category.append(
            CategoryFactor(
                category=category,
                factor=_clamp(raw) if raw is not None else overall,
                samples=len(groups[category]),
            )
        )
    return EstimationFactors(overall=OverallFactor(factor=overall, samples=len(samples)), by_category=by_category)


def load_samples(db: Session, user_id: int, today: date) -> List[Sample]:
    """The user's samples dated within the last WINDOW_DAYS days, today included (2 queries).

    One-off tasks are dated by task_date, recurring days by occurrence_date.
    """
    since = today - timedelta(days=WINDOW_DAYS - 1)

    one_off = (
        db.query(Task.duration, Task.actual_minutes, Task.category)
        .filter(
            Task.user_id == user_id,
            Task.recurrence == "none",
            Task.status == "completed",
            Task.duration.isnot(None),
            Task.actual_minutes.isnot(None),
            Task.task_date >= since,
            Task.task_date <= today,
        )
        .all()
    )
    recurring = (
        db.query(Task.duration, TaskCompletion.actual_minutes, Task.category)
        .join(Task, Task.id == TaskCompletion.task_id)
        .filter(
            TaskCompletion.user_id == user_id,
            Task.duration.isnot(None),
            TaskCompletion.actual_minutes.isnot(None),
            TaskCompletion.occurrence_date >= since,
            TaskCompletion.occurrence_date <= today,
        )
        .all()
    )
    return [Sample(estimated=e, actual=a, category=c) for e, a, c in [*one_off, *recurring]]


def load_factors(db: Session, user_id: int, today: date) -> EstimationFactors:
    return compute_factors(load_samples(db, user_id, today))
