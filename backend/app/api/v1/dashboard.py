from datetime import date
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, get_user_today
from app.models.user import User
from app.models.goal import Goal
from app.schemas.dashboard import DashboardData, TodaySummary
from app.schemas.goal import GoalOut
from app.services.occurrences import expand_tasks
from app.services.streak_service import calculate_user_streaks

PRIORITY_RANK = {"high": 3, "medium": 2, "low": 1}

router = APIRouter()


@router.get("", response_model=DashboardData)
def get_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    today: date = Depends(get_user_today),
):
    """Retrieve all aggregated information for the user's primary dashboard."""

    # 1. Today's occurrences (one-off tasks dated today + recurring tasks that occur today)
    today_tasks = expand_tasks(db, current_user.id, today, today)
    today_tasks.sort(key=lambda o: (-PRIORITY_RANK.get(o.priority, 0), o.created_at))
    total_today = len(today_tasks)
    completed_today = sum(1 for t in today_tasks if t.status == "completed")
    pending_today = sum(1 for t in today_tasks if t.status == "pending")
    percentage = round((completed_today / total_today * 100.0), 1) if total_today > 0 else 0.0

    today_summary = TodaySummary(
        total=total_today,
        completed=completed_today,
        pending=pending_today,
        completion_percentage=percentage,
    )

    # 2. Fetch Streak
    streak_summary = calculate_user_streaks(db, current_user.id, today)

    # 3. Fetch Active Goals
    active_goals_db = (
        db.query(Goal)
        .filter(Goal.user_id == current_user.id, Goal.status == "active")
        .order_by(Goal.created_at.desc())
        .all()
    )

    return DashboardData(
        today=today_summary,
        streak=streak_summary,
        today_tasks=today_tasks,
        active_goals=[GoalOut.model_validate(g) for g in active_goals_db],
    )
