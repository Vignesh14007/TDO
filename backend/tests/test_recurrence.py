"""Recurring tasks: rules, per-day completion, expansion on read, and the series list."""
from datetime import date
from types import SimpleNamespace

import pytest

from app.api.deps import get_user_today
from app.main import app
from app.models import TaskCompletion
from app.services.recurrence import next_occurrence, occurrences_between, occurs_on
from tests.conftest import API

TODAY = date(2026, 12, 9)  # a Wednesday

MON, TUE, WED, THU, FRI, SAT, SUN = 1, 2, 4, 8, 16, 32, 64


@pytest.fixture
def today(client):
    """Pin "today" for every endpoint that reads it (the client fixture clears overrides)."""
    app.dependency_overrides[get_user_today] = lambda: TODAY
    return TODAY


def rule(start, recurrence="daily", days=None, end=None):
    return SimpleNamespace(
        task_date=start, recurrence=recurrence, recurrence_days=days, recurrence_end_date=end
    )


def create(client, headers, **fields):
    payload = {"title": "Task", "task_date": "2026-12-07", **fields}
    res = client.post(f"{API}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def completion_dates(db_session):
    db_session.expire_all()
    return sorted(str(c.occurrence_date) for c in db_session.query(TaskCompletion))


# --- Rules (no database) -------------------------------------------------------


def test_daily_starts_on_its_start_date():
    daily = rule(date(2026, 12, 7))
    assert not occurs_on(daily, date(2026, 12, 6))
    assert occurs_on(daily, date(2026, 12, 7))
    assert occurs_on(daily, date(2027, 6, 1))
    assert occurrences_between(daily, date(2026, 12, 1), date(2026, 12, 9)) == [
        date(2026, 12, 7),
        date(2026, 12, 8),
        date(2026, 12, 9),
    ]


def test_weekly_mon_wed_with_end_date():
    weekly = rule(date(2026, 12, 7), "weekly", MON | WED, end=date(2026, 12, 16))
    assert occurrences_between(weekly, date(2026, 12, 1), date(2026, 12, 31)) == [
        date(2026, 12, 7),
        date(2026, 12, 9),
        date(2026, 12, 14),
        date(2026, 12, 16),
    ]


def test_never_before_start():
    weekly = rule(date(2026, 12, 9), "weekly", MON | WED)
    assert not occurs_on(weekly, date(2026, 12, 7))  # a Monday, but before the start
    assert occurrences_between(weekly, date(2026, 11, 1), date(2026, 12, 8)) == []


def test_sunday_is_bit_64():
    assert occurs_on(rule(date(2026, 12, 7), "weekly", SUN), date(2026, 12, 13))
    assert not occurs_on(rule(date(2026, 12, 7), "weekly", SAT), date(2026, 12, 13))


def test_one_off_occurs_only_on_its_date():
    one_off = rule(date(2026, 12, 7), "none")
    assert occurrences_between(one_off, date(2026, 12, 1), date(2026, 12, 31)) == [date(2026, 12, 7)]


def test_next_occurrence():
    assert next_occurrence(rule(date(2026, 12, 7), "weekly", FRI), TODAY) == date(2026, 12, 11)
    assert next_occurrence(rule(date(2027, 1, 4)), TODAY) == date(2027, 1, 4)
    assert next_occurrence(rule(date(2026, 11, 1), end=date(2026, 11, 30)), TODAY) is None
    assert next_occurrence(rule(date(2026, 12, 7), "weekly", MON, end=date(2026, 12, 13)), TODAY) is None


# --- Create validation ---------------------------------------------------------


@pytest.mark.parametrize(
    "fields",
    [
        {"recurrence": "weekly"},  # no days
        {"recurrence": "weekly", "recurrence_days": 128},
        {"recurrence": "daily", "recurrence_end_date": "2026-12-01"},  # ends before it starts
        {"recurrence_end_date": "2026-12-31"},  # an end date on a one-off task
    ],
)
def test_create_rejects_invalid_rules(client, user_a, fields):
    res = client.post(f"{API}/tasks", json={"title": "T", "task_date": "2026-12-07", **fields}, headers=user_a)
    assert res.status_code == 422


def test_create_clears_days_for_daily(client, user_a):
    task = create(client, user_a, recurrence="daily", recurrence_days=MON)
    assert task["recurrence_days"] is None


# --- Completing one day ------------------------------------------------------------


def test_complete_requires_an_occurring_date(client, user_a):
    task = create(client, user_a, recurrence="weekly", recurrence_days=MON)
    url = f"{API}/tasks/{task['id']}/complete"

    res = client.post(url, headers=user_a)
    assert res.status_code == 422
    assert res.json()["detail"] == "date is required for recurring tasks"

    res = client.post(url, params={"date": "2026-12-08"}, headers=user_a)  # a Tuesday
    assert res.status_code == 422
    assert res.json()["detail"] == "This task does not occur on that date."

    assert client.post(url, params={"date": "2026-11-30"}, headers=user_a).status_code == 422  # before the start


def test_complete_and_uncomplete_are_idempotent(client, user_a, db_session):
    task = create(client, user_a, recurrence="weekly", recurrence_days=MON)
    base = f"{API}/tasks/{task['id']}"

    for _ in range(2):
        res = client.post(f"{base}/complete", params={"date": "2026-12-14"}, headers=user_a)
        assert res.status_code == 200
        # The series itself is untouched
        assert res.json()["status"] == "pending"
        assert res.json()["completed_at"] is None
    assert completion_dates(db_session) == ["2026-12-14"]

    for _ in range(2):
        assert client.post(f"{base}/uncomplete", params={"date": "2026-12-14"}, headers=user_a).status_code == 200
    assert completion_dates(db_session) == []


def test_complete_other_users_series_is_404(client, user_a, user_b):
    task = create(client, user_a, recurrence="daily")
    res = client.post(f"{API}/tasks/{task['id']}/complete", params={"date": "2026-12-07"}, headers=user_b)
    assert res.status_code == 404


def test_one_off_task_ignores_date(client, user_a, db_session):
    task = create(client, user_a)
    res = client.post(f"{API}/tasks/{task['id']}/complete", params={"date": "1999-01-01"}, headers=user_a)
    assert res.status_code == 200
    assert res.json()["status"] == "completed"
    assert completion_dates(db_session) == []


# --- Changing the rule -------------------------------------------------------------


def test_rule_change_prunes_completions(client, user_a, db_session):
    task = create(client, user_a, recurrence="daily")
    base = f"{API}/tasks/{task['id']}"
    for d in ("2026-12-07", "2026-12-08", "2026-12-09", "2026-12-14"):
        assert client.post(f"{base}/complete", params={"date": d}, headers=user_a).status_code == 200

    # Daily -> Mondays keeps only the Mondays
    assert client.put(base, json={"recurrence": "weekly", "recurrence_days": MON}, headers=user_a).status_code == 200
    assert completion_dates(db_session) == ["2026-12-07", "2026-12-14"]

    # An end date drops the days after it
    assert client.put(base, json={"recurrence_end_date": "2026-12-10"}, headers=user_a).status_code == 200
    assert completion_dates(db_session) == ["2026-12-07"]

    # No longer repeating: every completion goes, and the end date with them
    res = client.put(base, json={"recurrence": "none"}, headers=user_a)
    assert res.status_code == 200
    assert res.json()["recurrence_end_date"] is None
    assert completion_dates(db_session) == []


# --- Reading occurrences -----------------------------------------------------------


def test_list_with_range_expands_per_day_status(client, user_a, today):
    task = create(client, user_a, title="Daily", recurrence="daily")
    client.post(f"{API}/tasks/{task['id']}/complete", params={"date": "2026-12-08"}, headers=user_a)

    res = client.get(f"{API}/tasks", params={"start_date": "2026-12-06", "end_date": "2026-12-09"}, headers=user_a)
    assert res.status_code == 200
    rows = [(t["occurrence_date"], t["status"], t["is_recurring"]) for t in res.json()]
    assert rows == [
        ("2026-12-07", "pending", True),
        ("2026-12-08", "completed", True),
        ("2026-12-09", "pending", True),
    ]


def test_list_default_window(client, user_a, today):
    old = create(client, user_a, title="Old", task_date="2026-11-01")
    create(client, user_a, title="Daily", task_date="2026-11-29", recurrence="daily")

    items = client.get(f"{API}/tasks", headers=user_a).json()
    assert [t["id"] for t in items if not t["is_recurring"]] == [old["id"]]
    dates = [t["occurrence_date"] for t in items if t["is_recurring"]]
    assert dates[0] == "2026-12-09" and dates[-1] == "2026-12-23" and len(dates) == 15


def test_cancelled_series_has_no_occurrences(client, user_a, today):
    task = create(client, user_a, recurrence="daily")
    client.put(f"{API}/tasks/{task['id']}", json={"status": "cancelled"}, headers=user_a)
    res = client.get(f"{API}/tasks", params={"start_date": "2026-12-01", "end_date": "2026-12-31"}, headers=user_a)
    assert res.json() == []


def test_streaks_count_completed_days(client, user_a, today):
    task = create(client, user_a, recurrence="daily")
    for d in ("2026-12-07", "2026-12-08", "2026-12-09"):
        client.post(f"{API}/tasks/{task['id']}/complete", params={"date": d}, headers=user_a)

    streak = client.get(f"{API}/streaks", headers=user_a).json()
    assert streak["current_streak"] == 3
    assert streak["total_active_days"] == 3


def test_history_has_no_future_days(client, user_a, today):
    create(client, user_a, recurrence="daily", duration=10)
    history = client.get(f"{API}/history", params={"period": "all"}, headers=user_a).json()
    dates = [t["occurrence_date"] for t in history["tasks"]]
    assert dates == ["2026-12-09", "2026-12-08", "2026-12-07"]
    assert history["summary"]["total_tasks"] == 3


# --- The series list -----------------------------------------------------------------


def test_series_lists_every_repeating_task_with_next_day(client, user_a, today):
    create(client, user_a, title="One-off")
    active = create(client, user_a, title="Gym", recurrence="weekly", recurrence_days=FRI)
    future = create(client, user_a, title="Course", task_date="2027-01-04", recurrence="daily")
    ended = create(
        client, user_a, title="November", task_date="2026-11-01", recurrence="daily", recurrence_end_date="2026-11-30"
    )
    cancelled = create(client, user_a, title="Dropped", recurrence="daily")
    client.put(f"{API}/tasks/{cancelled['id']}", json={"status": "cancelled"}, headers=user_a)

    res = client.get(f"{API}/tasks/series", headers=user_a)
    assert res.status_code == 200
    next_by_id = {t["id"]: t["next_occurrence"] for t in res.json()}
    assert next_by_id == {
        active["id"]: "2026-12-11",
        future["id"]: "2027-01-04",
        ended["id"]: None,
        cancelled["id"]: None,
    }


def test_series_filters_and_ownership(client, user_a, user_b, today):
    create(client, user_a, title="Morning run", recurrence="daily", priority="high")
    goal = client.post(f"{API}/goals", json={"title": "Learn"}, headers=user_a).json()
    create(client, user_a, title="Read", recurrence="daily", category="Study", goal_id=goal["id"])
    create(client, user_b, title="Morning run", recurrence="daily")

    titles = lambda params: [t["title"] for t in client.get(f"{API}/tasks/series", params=params, headers=user_a).json()]
    assert titles({"search": "run"}) == ["Morning run"]
    assert titles({"priority": "high"}) == ["Morning run"]
    assert titles({"category": "study"}) == ["Read"]
    assert titles({"goal_id": goal["id"]}) == ["Read"]
    assert len(titles({})) == 2


def test_editing_a_repeating_task_from_one_of_its_days(client, user_a, db_session, today):
    """Edit on a repeating day opens its series; saving sends the whole form (TaskFormModal's payload)."""
    task = create(client, user_a, title="Run", recurrence="weekly", recurrence_days=MON | WED, task_date="2026-12-07")
    client.post(f"{API}/tasks/{task['id']}/complete", params={"date": "2026-12-09"}, headers=user_a)
    occurrence = next(
        o for o in client.get(f"{API}/tasks", params={"date": "2026-12-09"}, headers=user_a).json() if o["id"] == task["id"]
    )
    assert occurrence["task_date"] == "2026-12-07"  # the form is filled with the series, not the day

    payload = {
        "title": "Run 5k", "description": None, "task_date": occurrence["task_date"], "due_date": None,
        "priority": "high", "category": "Fitness", "duration": 30, "goal_id": None,
        "recurrence": "weekly", "recurrence_days": MON | WED | FRI, "recurrence_end_date": None,
    }
    res = client.put(f"{API}/tasks/{task['id']}", json=payload, headers=user_a)
    assert res.status_code == 200, res.text
    assert (res.json()["title"], res.json()["recurrence_days"], res.json()["category"]) == ("Run 5k", MON | WED | FRI, "fitness")
    assert completion_dates(db_session) == ["2026-12-09"]  # the day already done is kept


def test_editing_a_one_off_task_with_the_full_form(client, user_a):
    task = create(client, user_a, title="Report", due_date="2026-12-10")
    payload = {
        "title": "Report v2", "description": "draft", "task_date": "2026-12-08", "due_date": "2026-12-10",
        "priority": "low", "category": "Work", "duration": 45, "goal_id": None,
        "recurrence": "none", "recurrence_days": None, "recurrence_end_date": None,
    }
    res = client.put(f"{API}/tasks/{task['id']}", json=payload, headers=user_a)
    assert res.status_code == 200, res.text
    assert {k: res.json()[k] for k in ("title", "task_date", "priority", "duration")} == {
        "title": "Report v2", "task_date": "2026-12-08", "priority": "low", "duration": 45,
    }
