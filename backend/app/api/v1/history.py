from datetime import date, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, get_user_today
from app.models.user import User
from app.models.task import Task
from app.schemas.history import HistoryResponse, HistorySummary
from app.services.occurrences import clamp_range, expand_tasks

router = APIRouter()


@router.get("", response_model=HistoryResponse)
def get_history(
    response: Response,
    period: Optional[str] = Query("all", pattern="^(all|today|this_week|this_month)$"),
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    status_filter: Optional[str] = Query(None, alias="status", pattern="^(pending|completed|cancelled)$"),
    category: Optional[str] = None,
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(get_user_today),
):
    """Retrieve past task occurrences with summary metrics and flexible date filtering.

    Recurring tasks are expanded up to today only: history never shows future occurrences.
    """
    earliest = None
    if not start_date or (period == "all" and not (start_date or end_date)):
        earliest = db.query(func.min(Task.task_date)).filter(Task.user_id == current_user.id).scalar()

    # Determine date boundaries
    if start_date or end_date:
        start = start_date or earliest
        end = end_date or today
    elif period == "today":
        start, end = today, today
    elif period == "this_week":
        # Monday of the current week up to today
        start, end = today - timedelta(days=today.weekday()), today
    elif period == "this_month":
        start, end = today.replace(day=1), today
    else:  # all: from the first task to today
        start, end = earliest, today

    filters = []
    if category:
        filters.append(Task.category.ilike(category))

    items = []
    if start is not None:
        if clamp_range(start, min(end, today))[1]:
            response.headers["X-Range-Clamped"] = "true"
        items = expand_tasks(db, current_user.id, start, end, filters, expand_until=today)

    # Status is per occurrence
    if status_filter:
        items = [o for o in items if o.status == status_filter]

    # Summary covers ALL matching occurrences (before pagination)
    completed = [o for o in items if o.status == "completed"]
    summary = HistorySummary(
        total_tasks=len(items),
        completed_tasks=len(completed),
        pending_tasks=sum(1 for o in items if o.status == "pending"),
        cancelled_tasks=sum(1 for o in items if o.status == "cancelled"),
        total_duration_minutes=sum(o.duration or 0 for o in completed),
    )

    # Newest first; only the returned list is paginated
    items.sort(key=lambda o: (o.occurrence_date, o.created_at, o.id), reverse=True)

    return HistoryResponse(summary=summary, tasks=items[offset : offset + limit])
