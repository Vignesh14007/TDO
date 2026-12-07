"""Planner: will today fit, given how long the user's tasks really take?"""
from dataclasses import asdict
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_user_now
from app.models.task import Task
from app.models.user import User
from app.schemas.planner import MoveSuggestion, PlannerMoveIn, PlannerTodayOut
from app.schemas.task import TaskOut
from app.services.estimation import load_factors
from app.services.occurrences import expand_tasks

router = APIRouter()

# Suggestions move the least important work first.
SUGGESTION_PRIORITY_ORDER = {"low": 0, "medium": 1, "high": 2}


def minutes_left_in_day(minute: int, day_start: int, day_end: int) -> int:
    """Minutes of the planning day still ahead at `minute` (since local midnight)."""
    if minute < day_start:
        return day_end - day_start
    if minute >= day_end:
        return 0
    return day_end - minute


@router.get("/today", response_model=PlannerTodayOut)
def planner_today(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
):
    today = now.date()
    day_start, day_end = current_user.day_start_minute, current_user.day_end_minute
    minutes_left = minutes_left_in_day(now.hour * 60 + now.minute, day_start, day_end)

    factors = load_factors(db, current_user.id, today)
    pending = [o for o in expand_tasks(db, current_user.id, today, today) if o.status == "pending"]

    planned = adjusted = unestimated = 0
    candidates = []  # (occurrence, adjusted minutes) for one-off tasks
    for o in pending:
        if o.duration is None:
            unestimated += 1
            continue
        minutes = round(o.duration * factors.for_category(o.category))
        planned += o.duration
        adjusted += minutes
        if not o.is_recurring:
            candidates.append((o, minutes))

    fits = adjusted <= minutes_left
    suggestions: List[MoveSuggestion] = []
    remaining = adjusted
    if not fits:
        candidates.sort(key=lambda c: (SUGGESTION_PRIORITY_ORDER.get(c[0].priority, 1), -c[1], c[0].id))
        for o, minutes in candidates:
            if remaining <= minutes_left:
                break
            suggestions.append(
                MoveSuggestion(task_id=o.id, title=o.title, priority=o.priority, adjusted_minutes=minutes)
            )
            remaining -= minutes

    return PlannerTodayOut(
        date=today,
        day_start_minute=day_start,
        day_end_minute=day_end,
        minutes_left=minutes_left,
        planned_minutes=planned,
        adjusted_minutes=adjusted,
        unestimated_count=unestimated,
        fits=fits,
        overflow_minutes=max(0, adjusted - minutes_left),
        suggestions=suggestions,
        fits_after_suggestions=remaining <= minutes_left,
        factors=asdict(factors),
    )


@router.post("/move", response_model=List[TaskOut])
def planner_move(
    body: PlannerMoveIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
):
    """Move pending one-off tasks to another day, all or nothing. Due dates are left alone."""
    if body.to_date < now.date():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Tasks can only be moved to today or a later day.",
        )

    ids = list(dict.fromkeys(body.task_ids))
    tasks = (
        db.query(Task)
        .filter(
            Task.id.in_(ids),
            Task.user_id == current_user.id,
            Task.recurrence == "none",
            Task.status == "pending",
        )
        .all()
    )
    found = {t.id for t in tasks}
    invalid = [i for i in ids if i not in found]
    if invalid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "message": "Only your own pending one-off tasks can be moved.",
                "invalid_task_ids": invalid,
            },
        )

    for t in tasks:
        t.task_date = body.to_date
    db.commit()

    by_id = {t.id: t for t in tasks}
    result = []
    for i in ids:
        db.refresh(by_id[i])
        result.append(by_id[i])
    return result
