from datetime import date, datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, get_user_today
from app.models.user import User
from app.models.goal import Goal
from app.models.task import Task
from app.models.task_completion import TaskCompletion
from app.schemas.task import (
    TaskActualTimeIn,
    TaskCreate,
    TaskOccurrenceOut,
    TaskOut,
    TaskSeriesOut,
    TaskUpdate,
)
from app.services.occurrences import MAX_RANGE_DAYS, clamp_range, expand_tasks
from app.services.recurrence import next_occurrence, occurs_on

router = APIRouter()


# With no dates in the request, recurring tasks show today .. today + this many days.
DEFAULT_LIST_WINDOW_DAYS = 14

PRIORITY_RANK = {"high": 3, "medium": 2, "low": 1}


@router.get("", response_model=List[TaskOccurrenceOut])
def list_tasks(
    response: Response,
    status_filter: Optional[str] = Query(None, alias="status", pattern="^(pending|completed|cancelled)$"),
    priority: Optional[str] = Query(None, pattern="^(low|medium|high)$"),
    category: Optional[str] = None,
    goal_id: Optional[int] = None,
    task_date: Optional[date] = Query(None, alias="date"),
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    search: Optional[str] = None,
    sort_by: str = Query("task_date", pattern="^(task_date|priority|created_at)$"),
    sort_order: str = Query("asc", pattern="^(asc|desc)$"),
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(get_user_today),
):
    """List the current user's task occurrences in a date range.

    Range: `date` (one day), or start_date/end_date. A recurring task appears once
    per date it occurs on. With no dates, every one-off task is returned (as before
    recurring tasks existed) and recurring tasks only from today to today + 14 days,
    so missed past days never pile up as overdue.
    """
    no_range = not (task_date or start_date or end_date)
    if task_date:
        start, end = task_date, task_date
    elif start_date or end_date:
        start = start_date or end_date - timedelta(days=MAX_RANGE_DAYS)
        end = end_date or start_date + timedelta(days=MAX_RANGE_DAYS)
    else:
        start = today
        end = today + timedelta(days=DEFAULT_LIST_WINDOW_DAYS)

    if clamp_range(start, end)[1]:
        response.headers["X-Range-Clamped"] = "true"

    # Series-level filters, applied before expansion
    filters = []
    if priority:
        filters.append(Task.priority == priority)
    if category:
        filters.append(Task.category.ilike(category))
    if goal_id:
        filters.append(Task.goal_id == goal_id)
    if search:
        search_term = f"%{search.strip()}%"
        filters.append(or_(Task.title.ilike(search_term), Task.description.ilike(search_term)))

    items = expand_tasks(db, current_user.id, start, end, filters, all_one_off=no_range)

    # Status is per occurrence
    if status_filter:
        items = [o for o in items if o.status == status_filter]

    # Sorting: stable sorts, tie-breakers first, primary key last
    descending = sort_order == "desc"
    if sort_by == "priority":
        items.sort(key=lambda o: (o.occurrence_date, o.id))
        items.sort(key=lambda o: PRIORITY_RANK.get(o.priority, 0), reverse=descending)
    elif sort_by == "created_at":
        items.sort(key=lambda o: (o.id, o.occurrence_date))
        items.sort(key=lambda o: o.created_at, reverse=descending)
    else:
        items.sort(key=lambda o: (o.created_at, o.id))
        items.sort(key=lambda o: o.occurrence_date, reverse=descending)

    return items[offset : offset + limit]


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    task_in: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new task for the current user."""
    # If goal_id is specified, verify ownership
    if task_in.goal_id:
        goal = db.query(Goal).filter(Goal.id == task_in.goal_id, Goal.user_id == current_user.id).first()
        if not goal:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Referenced goal does not exist or does not belong to you.",
            )

    db_task = Task(
        user_id=current_user.id,
        goal_id=task_in.goal_id,
        title=task_in.title.strip(),
        description=task_in.description.strip() if task_in.description else None,
        task_date=task_in.task_date,
        due_date=task_in.due_date,
        priority=task_in.priority,
        category=task_in.category.strip().lower(),
        duration=task_in.duration,
        status="pending",
        recurrence=task_in.recurrence,
        recurrence_days=task_in.recurrence_days,
        recurrence_end_date=task_in.recurrence_end_date,
    )
    db.add(db_task)
    db.commit()
    db.refresh(db_task)
    return db_task


@router.get("/series", response_model=List[TaskSeriesOut])
def list_series(
    priority: Optional[str] = Query(None, pattern="^(low|medium|high)$"),
    category: Optional[str] = None,
    goal_id: Optional[int] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(get_user_today),
):
    """Every repeating task of the current user, whatever its dates, with its next day.

    next_occurrence is the first day on or after today; null when the series has
    ended or is cancelled. Declared before /{task_id} so "series" isn't read as an id.
    """
    query = db.query(Task).filter(Task.user_id == current_user.id, Task.recurrence != "none")
    if priority:
        query = query.filter(Task.priority == priority)
    if category:
        query = query.filter(Task.category.ilike(category))
    if goal_id:
        query = query.filter(Task.goal_id == goal_id)
    if search:
        search_term = f"%{search.strip()}%"
        query = query.filter(or_(Task.title.ilike(search_term), Task.description.ilike(search_term)))

    return [
        TaskSeriesOut(
            **TaskOut.model_validate(t).model_dump(),
            next_occurrence=None if t.status == "cancelled" else next_occurrence(t, today),
        )
        for t in query.order_by(Task.created_at.asc(), Task.id.asc()).all()
    ]


@router.get("/{task_id}", response_model=TaskOut)
def get_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve a single task ensuring user ownership."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    return task


@router.put("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: int,
    task_in: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a task ensuring user ownership."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )

    # Only fields present in the request are applied; an explicit null clears an optional field
    data = task_in.model_dump(exclude_unset=True)

    for field in ("title", "task_date", "priority", "category", "status", "recurrence"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"{field} cannot be null.",
            )

    # If linking to a goal, verify ownership (goal_id: null unlinks)
    if data.get("goal_id") is not None and data["goal_id"] != task.goal_id:
        goal = db.query(Goal).filter(Goal.id == data["goal_id"], Goal.user_id == current_user.id).first()
        if not goal:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Referenced goal does not exist or does not belong to you.",
            )

    # Validate dates against the merged (existing + new) values
    new_task_date = data.get("task_date", task.task_date)
    new_due_date = data.get("due_date", task.due_date)
    if new_due_date is not None and new_task_date is not None and new_due_date < new_task_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Due date cannot be before the task date.",
        )

    # Validate the recurrence rule against the merged values
    new_recurrence = data.get("recurrence", task.recurrence)
    if new_recurrence == "weekly":
        if data.get("recurrence_days", task.recurrence_days) is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Pick at least one weekday for a weekly task.",
            )
    elif "recurrence_days" in data or task.recurrence_days is not None:
        # Weekdays only mean something for weekly tasks.
        data["recurrence_days"] = None
    if new_recurrence == "none":
        if data.get("recurrence_end_date") is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Only repeating tasks can have an end date.",
            )
        if task.recurrence_end_date is not None:
            # Turning repetition off drops the old end date.
            data["recurrence_end_date"] = None
    new_end_date = data.get("recurrence_end_date", task.recurrence_end_date)
    if new_end_date is not None and new_task_date is not None and new_end_date < new_task_date:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The repeat end date cannot be before the task date.",
        )
    rule_changed = any(
        f in data for f in ("recurrence", "recurrence_days", "recurrence_end_date", "task_date")
    )

    for field in ("title", "category"):
        if isinstance(data.get(field), str):
            data[field] = data[field].strip()
    if isinstance(data.get("description"), str):
        data["description"] = data["description"].strip() or None
    if isinstance(data.get("category"), str):
        data["category"] = data["category"].lower()

    for field, value in data.items():
        setattr(task, field, value)

    if "status" in data:
        if data["status"] == "completed":
            task.completed_at = datetime.now(timezone.utc)
        elif data["status"] in ("pending", "cancelled"):
            task.completed_at = None
            task.actual_minutes = None

    # A changed rule must not leave completions on dates that no longer occur.
    # A task that no longer repeats keeps none: its own status is the record.
    if rule_changed:
        for completion in db.query(TaskCompletion).filter(TaskCompletion.task_id == task.id).all():
            if task.recurrence == "none" or not occurs_on(task, completion.occurrence_date):
                db.delete(completion)

    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a task ensuring user ownership."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    db.delete(task)
    db.commit()
    return None


def _get_owned_task(db: Session, task_id: int, user: User) -> Task:
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    return task


def _require_occurrence(task: Task, occurrence_date: Optional[date]) -> date:
    """For a recurring task: the date must be given and must be one of its occurrences."""
    if occurrence_date is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="date is required for recurring tasks",
        )
    if not occurs_on(task, occurrence_date):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="This task does not occur on that date.",
        )
    return occurrence_date


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(
    task_id: int,
    occurrence_date: Optional[date] = Query(None, alias="date"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark a task as completed with UTC completion timestamp.

    For a recurring task, completes the occurrence on `date` (idempotent);
    the series itself stays as it is.
    """
    task = _get_owned_task(db, task_id, current_user)

    if task.recurrence != "none":
        day = _require_occurrence(task, occurrence_date)
        exists = (
            db.query(TaskCompletion.id)
            .filter(TaskCompletion.task_id == task.id, TaskCompletion.occurrence_date == day)
            .first()
        )
        if not exists:
            db.add(
                TaskCompletion(
                    task_id=task.id,
                    user_id=current_user.id,
                    occurrence_date=day,
                    completed_at=datetime.now(timezone.utc),
                )
            )
            try:
                db.commit()
            except IntegrityError:
                # A concurrent request completed it first: same end state.
                db.rollback()
        db.refresh(task)
        return task

    task.status = "completed"
    task.completed_at = datetime.now(timezone.utc)
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.post("/{task_id}/uncomplete", response_model=TaskOut)
def uncomplete_task(
    task_id: int,
    occurrence_date: Optional[date] = Query(None, alias="date"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Revert a task to pending and clear completion timestamp.

    For a recurring task, un-completes the occurrence on `date` (idempotent);
    the series itself stays as it is.
    """
    task = _get_owned_task(db, task_id, current_user)

    if task.recurrence != "none":
        day = _require_occurrence(task, occurrence_date)
        db.query(TaskCompletion).filter(
            TaskCompletion.task_id == task.id, TaskCompletion.occurrence_date == day
        ).delete(synchronize_session=False)
        db.commit()
        db.refresh(task)
        return task

    task.status = "pending"
    task.completed_at = None
    task.actual_minutes = None
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.put("/{task_id}/actual-time", response_model=TaskOccurrenceOut)
def set_actual_time(
    task_id: int,
    body: TaskActualTimeIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record (or clear, with null) how many minutes a completed task really took.

    One-off task: the task must be completed; date is ignored.
    Recurring task: date is required and that day must be completed; the time is
    stored on that day's completion.
    """
    task = _get_owned_task(db, task_id, current_user)

    if task.recurrence != "none":
        if body.occurrence_date is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="date is required for recurring tasks",
            )
        completion = (
            db.query(TaskCompletion)
            .filter(TaskCompletion.task_id == task.id, TaskCompletion.occurrence_date == body.occurrence_date)
            .first()
        )
        if not completion:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Complete this day before recording time.",
            )
        completion.actual_minutes = body.actual_minutes
        db.commit()
        db.refresh(task)
        db.refresh(completion)
        return TaskOccurrenceOut(
            **{
                **TaskOut.model_validate(task).model_dump(),
                "status": "completed",
                "completed_at": completion.completed_at,
                "actual_minutes": completion.actual_minutes,
            },
            occurrence_date=completion.occurrence_date,
            is_recurring=True,
        )

    if task.status != "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Complete the task before recording time.",
        )
    task.actual_minutes = body.actual_minutes
    db.commit()
    db.refresh(task)
    return TaskOccurrenceOut(
        **TaskOut.model_validate(task).model_dump(), occurrence_date=task.task_date, is_recurring=False
    )
