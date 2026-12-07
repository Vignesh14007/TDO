"""Expand tasks into dated occurrences for read endpoints.

Non-recurring tasks are selected in SQL by task_date, as before. Recurring
series are selected when they can overlap the range, expanded in Python with
the recurrence rules, and matched to their completions (one query).
"""
from datetime import date, timedelta
from typing import Dict, Iterable, List, Optional, Tuple

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.task import Task
from app.models.task_completion import TaskCompletion
from app.schemas.task import TaskOccurrenceOut, TaskOut
from app.services.recurrence import occurrences_between

# Longest window a request may expand recurring series over.
MAX_RANGE_DAYS = 400


def clamp_range(start: date, end: date) -> Tuple[date, bool]:
    """Return (start, clamped): start moved to end - MAX_RANGE_DAYS when the range is longer."""
    floor = end - timedelta(days=MAX_RANGE_DAYS)
    if start < floor:
        return floor, True
    return start, False


def expand_tasks(
    db: Session,
    user_id: int,
    start: date,
    end: date,
    filters: Iterable = (),
    expand_until: Optional[date] = None,
    all_one_off: bool = False,
) -> List[TaskOccurrenceOut]:
    """All occurrences of the user's tasks with a date in [start, end], unsorted.

    filters: extra SQLAlchemy criteria on Task (priority, category, search, ...),
    applied to the series before expansion.
    expand_until: optional extra upper bound for recurring occurrences only
    (history never shows future occurrences).
    all_one_off: return every non-recurring task, ignoring start/end for them;
    start/end then bound only the recurring expansion.
    Recurring expansion is capped at MAX_RANGE_DAYS; non-recurring tasks are not.
    """
    if start > end:
        return []
    filters = list(filters)

    one_off_filters = [Task.user_id == user_id, Task.recurrence == "none", *filters]
    if not all_one_off:
        one_off_filters += [Task.task_date >= start, Task.task_date <= end]
    one_off = db.query(Task).filter(*one_off_filters).all()
    result: List[TaskOccurrenceOut] = [
        TaskOccurrenceOut(**TaskOut.model_validate(t).model_dump(), occurrence_date=t.task_date, is_recurring=False)
        for t in one_off
    ]

    rec_end = min(end, expand_until) if expand_until is not None else end
    rec_start, _ = clamp_range(start, rec_end)
    if rec_start > rec_end:
        return result

    series = (
        db.query(Task)
        .filter(
            Task.user_id == user_id,
            Task.recurrence != "none",
            Task.status != "cancelled",
            Task.task_date <= rec_end,
            or_(Task.recurrence_end_date.is_(None), Task.recurrence_end_date >= rec_start),
            *filters,
        )
        .all()
    )
    if not series:
        return result

    # Every completion for these series in the range, in one query.
    done: Dict[Tuple[int, date], TaskCompletion] = {
        (c.task_id, c.occurrence_date): c
        for c in db.query(TaskCompletion).filter(
            TaskCompletion.user_id == user_id,
            TaskCompletion.task_id.in_([s.id for s in series]),
            TaskCompletion.occurrence_date >= rec_start,
            TaskCompletion.occurrence_date <= rec_end,
        )
    }

    for s in series:
        proto = TaskOccurrenceOut(
            **TaskOut.model_validate(s).model_dump(), occurrence_date=s.task_date, is_recurring=True
        )
        for d in occurrences_between(s, rec_start, rec_end):
            completion = done.get((s.id, d))
            result.append(
                proto.model_copy(
                    update={
                        "occurrence_date": d,
                        "status": "completed" if completion else "pending",
                        "completed_at": completion.completed_at if completion else None,
                        "actual_minutes": completion.actual_minutes if completion else None,
                    }
                )
            )
    return result
