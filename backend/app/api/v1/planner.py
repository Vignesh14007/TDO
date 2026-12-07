"""Planner: will today fit, given how long the user's tasks really take?"""
from dataclasses import asdict
from datetime import date, datetime
from typing import Dict, List, Tuple

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_user_now
from app.models.task import Task
from app.models.user import User
from app.schemas.planner import (
    MoveSuggestion,
    PlannerMoveIn,
    PlannerTodayOut,
    TriageIn,
    TriageItemOut,
    TriageListOut,
    TriageResultOut,
)
from app.schemas.task import TaskOut
from app.services.estimation import load_factors
from app.services.occurrences import expand_tasks

router = APIRouter()

# Suggestions move the least important work first.
SUGGESTION_PRIORITY_ORDER = {"low": 0, "medium": 1, "high": 2}

# Leftovers listed at once by GET /triage.
TRIAGE_LIMIT = 20


def minutes_left_in_day(minute: int, day_start: int, day_end: int) -> int:
    """Minutes of the planning day still ahead at `minute` (since local midnight)."""
    if minute < day_start:
        return day_end - day_start
    if minute >= day_end:
        return 0
    return day_end - minute


def build_today_plan(db: Session, current_user: User, now: datetime) -> PlannerTodayOut:
    """Will today's pending work fit in what is left of the user's day? (GET /today)"""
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


def load_movable_tasks(db: Session, user_id: int, ids: List[int]) -> Tuple[Dict[int, Task], List[int]]:
    """The user's pending one-off tasks among ids, and the ids that are not (in request order).

    Another user's task, a recurring one, a done or cancelled one and a missing id all
    land in the second list alike, so nothing leaks about other users' tasks.
    """
    ids = list(dict.fromkeys(ids))
    tasks = (
        db.query(Task)
        .filter(
            Task.id.in_(ids),
            Task.user_id == user_id,
            Task.recurrence == "none",
            Task.status == "pending",
        )
        .all()
    )
    by_id = {t.id: t for t in tasks}
    return by_id, [i for i in ids if i not in by_id]


def refreshed_in_order(db: Session, by_id: Dict[int, Task], ids: List[int]) -> List[Task]:
    """After a commit: the tasks in request order, reloaded."""
    result = []
    for i in dict.fromkeys(ids):
        db.refresh(by_id[i])
        result.append(by_id[i])
    return result


@router.get("/today", response_model=PlannerTodayOut)
def planner_today(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
):
    return build_today_plan(db, current_user, now)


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
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Tasks can only be moved to today or a later day.",
        )

    by_id, invalid = load_movable_tasks(db, current_user.id, body.task_ids)
    if invalid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "message": "Only your own pending one-off tasks can be moved.",
                "invalid_task_ids": invalid,
            },
        )

    for t in by_id.values():
        t.task_date = body.to_date
    db.commit()
    return refreshed_in_order(db, by_id, body.task_ids)


@router.get("/triage", response_model=TriageListOut)
def triage_list(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
):
    """Leftovers: pending one-off tasks dated before today, oldest first (at most 20).

    Recurring days are never triaged: a missed day simply passes.
    """
    today = now.date()
    query = db.query(Task).filter(
        Task.user_id == current_user.id,
        Task.recurrence == "none",
        Task.status == "pending",
        Task.task_date < today,
    )
    total = query.count()
    tasks = query.order_by(Task.task_date.asc(), Task.id.asc()).limit(TRIAGE_LIMIT).all()
    factors = load_factors(db, current_user.id, today) if tasks else None

    items = [
        TriageItemOut(
            **TaskOut.model_validate(t).model_dump(),
            days_overdue=(today - t.task_date).days,
            adjusted_minutes=(
                round(t.duration * factors.for_category(t.category)) if t.duration is not None else None
            ),
        )
        for t in tasks
    ]
    return TriageListOut(items=items, total_count=total)


def _triage_problems(body: TriageIn, by_id: Dict[int, Task], invalid: List[int], today: date) -> List[dict]:
    problems = [{"task_id": i, "problem": "Not one of your pending one-off tasks."} for i in invalid]
    seen = set()
    for d in body.decisions:
        if d.task_id in seen:
            problems.append({"task_id": d.task_id, "problem": "Only one decision per task."})
            continue
        seen.add(d.task_id)
        task = by_id.get(d.task_id)
        if task is None:
            continue  # already listed as invalid
        if d.action == "move":
            if d.to_date is None:
                problems.append({"task_id": d.task_id, "problem": "Pick a date to move it to."})
            elif d.to_date <= today:
                problems.append({"task_id": d.task_id, "problem": "Pick a date after today."})
        elif d.action == "shrink":
            if task.duration is None or task.duration < 2:
                problems.append({"task_id": d.task_id, "problem": "Only a task with an estimate of 2 minutes or more can shrink."})
            elif d.duration is None or not 1 <= d.duration <= task.duration - 1:
                problems.append(
                    {"task_id": d.task_id, "problem": f"The new estimate must be 1 to {task.duration - 1} minutes."}
                )
    return problems


@router.post("/triage", response_model=TriageResultOut)
def triage_decide(
    body: TriageIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
):
    """Apply triage decisions, all or nothing, and return the updated tasks and today's plan.

    today: task_date = today. move: task_date = to_date (after today).
    shrink: duration = the new, smaller estimate and task_date = today.
    drop: the task is cancelled.
    """
    today = now.date()
    ids = [d.task_id for d in body.decisions]
    by_id, invalid = load_movable_tasks(db, current_user.id, ids)
    problems = _triage_problems(body, by_id, invalid, today)
    if problems:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"message": "Some decisions can't be applied. Nothing was changed.", "problems": problems},
        )

    for d in body.decisions:
        task = by_id[d.task_id]
        if d.action == "today":
            task.task_date = today
        elif d.action == "move":
            task.task_date = d.to_date
        elif d.action == "shrink":
            task.duration = d.duration
            task.task_date = today
        elif d.action == "drop":
            task.status = "cancelled"
            task.completed_at = None
            task.actual_minutes = None
    db.commit()

    return TriageResultOut(
        updated=refreshed_in_order(db, by_id, ids),
        planner=build_today_plan(db, current_user, now),
    )
