from datetime import date, timedelta

import pytest

from app.models.task import Task
from app.models.user import User
from app.services.streak_service import calculate_user_streaks

TODAY = date(2026, 12, 6)


@pytest.fixture
def user_id(db_session):
    user = User(email="streak@example.com", name="Streak", hashed_password="x", is_active=True)
    db_session.add(user)
    db_session.commit()
    return user.id


def complete_on(db_session, user_id, *days_ago):
    for n in days_ago:
        db_session.add(Task(user_id=user_id, title=f"t-{n}", task_date=TODAY - timedelta(days=n), status="completed"))
    db_session.commit()


def test_current_streak_counts_consecutive_days_ending_today(db_session, user_id):
    complete_on(db_session, user_id, 0, 1, 2)
    assert calculate_user_streaks(db_session, user_id, TODAY).current_streak == 3


def test_longest_streak_finds_best_past_run(db_session, user_id):
    # run of 4 (10..13 days ago), gap, run of 2 (0..1 days ago)
    complete_on(db_session, user_id, 0, 1, 10, 11, 12, 13)
    result = calculate_user_streaks(db_session, user_id, TODAY)
    assert result.current_streak == 2
    assert result.longest_streak == 4


def test_yesterday_grace_period_keeps_streak(db_session, user_id):
    complete_on(db_session, user_id, 1, 2, 3)  # nothing yet today
    assert calculate_user_streaks(db_session, user_id, TODAY).current_streak == 3


def test_streak_is_zero_when_last_completion_two_days_ago(db_session, user_id):
    complete_on(db_session, user_id, 2, 3)
    result = calculate_user_streaks(db_session, user_id, TODAY)
    assert result.current_streak == 0
    assert result.longest_streak == 2
