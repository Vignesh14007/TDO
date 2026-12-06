from datetime import date, datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, desc, asc, case
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.models.user import User
from app.models.goal import Goal
from app.models.task import Task
from app.schemas.task import TaskCreate, TaskUpdate, TaskOut

router = APIRouter()


@router.get("", response_model=List[TaskOut])
def list_tasks(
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
):
    """Retrieve and filter tasks belonging to the current user."""
    query = db.query(Task).filter(Task.user_id == current_user.id)

    if status_filter:
        query = query.filter(Task.status == status_filter)
    if priority:
        query = query.filter(Task.priority == priority)
    if category:
        query = query.filter(Task.category.ilike(category))
    if goal_id:
        query = query.filter(Task.goal_id == goal_id)
    if task_date:
        query = query.filter(Task.task_date == task_date)
    if start_date:
        query = query.filter(Task.task_date >= start_date)
    if end_date:
        query = query.filter(Task.task_date <= end_date)
    if search:
        search_term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Task.title.ilike(search_term),
                Task.description.ilike(search_term),
            )
        )

    # Sorting
    order_func = desc if sort_order == "desc" else asc
    if sort_by == "priority":
        priority_rank = case({"high": 3, "medium": 2, "low": 1}, value=Task.priority, else_=0)
        query = query.order_by(order_func(priority_rank), Task.task_date.asc(), Task.id.asc())
    elif sort_by == "created_at":
        query = query.order_by(order_func(Task.created_at), Task.id.asc())
    else:
        query = query.order_by(order_func(Task.task_date), Task.created_at.asc(), Task.id.asc())

    return query.offset(offset).limit(limit).all()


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
    )
    db.add(db_task)
    db.commit()
    db.refresh(db_task)
    return db_task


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

    for field in ("title", "task_date", "priority", "category", "status"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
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
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Due date cannot be before the task date.",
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


@router.post("/{task_id}/complete", response_model=TaskOut)
def complete_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark a task as completed with UTC completion timestamp."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    task.status = "completed"
    task.completed_at = datetime.now(timezone.utc)
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.post("/{task_id}/uncomplete", response_model=TaskOut)
def uncomplete_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Revert a task to pending and clear completion timestamp."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    task.status = "pending"
    task.completed_at = None
    db.add(task)
    db.commit()
    db.refresh(task)
    return task
