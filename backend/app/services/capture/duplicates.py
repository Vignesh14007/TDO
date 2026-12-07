"""Which capture drafts the user already has as tasks (e.g. the same note captured twice)."""
from typing import Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.task import Task
from app.schemas.task import TaskCreate


def _key(title: str) -> str:
    return title.strip().lower()


def _match(draft: TaskCreate) -> Tuple:
    """One-off: same day. Repeating: same rule (kind and weekdays), whatever day it started."""
    if draft.recurrence == "none":
        return ("none", draft.task_date)
    return (draft.recurrence, draft.recurrence_days if draft.recurrence == "weekly" else None)


def find_duplicates(db: Session, user_id: int, drafts: List[TaskCreate]) -> List[Optional[int]]:
    """For each draft, the id of a task (not cancelled) with the same trimmed, case-insensitive
    title and the same day (one-off) or the same repeat rule (repeating); None if there is none."""
    titles = {_key(d.title) for d in drafts}
    if not titles:
        return []
    existing = (
        db.query(Task)
        .filter(
            Task.user_id == user_id,
            Task.status != "cancelled",
            func.lower(func.trim(Task.title)).in_(titles),
        )
        .order_by(Task.id)
        .all()
    )
    seen: Dict[Tuple, int] = {}
    for t in existing:
        rule = ("none", t.task_date) if t.recurrence == "none" else (
            t.recurrence,
            t.recurrence_days if t.recurrence == "weekly" else None,
        )
        seen.setdefault((_key(t.title),) + rule, t.id)
    return [seen.get((_key(d.title),) + _match(d)) for d in drafts]
