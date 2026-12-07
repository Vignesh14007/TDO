"""Planner engine: estimation factors, GET /planner/today, POST /planner/move, day window."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.api.deps import get_user_now
from app.main import app
from app.models import Task, TaskCompletion
from app.services.estimation import Sample, compute_factors, load_samples
from tests.conftest import API

TZ = ZoneInfo("Asia/Kolkata")
TODAY = date(2026, 12, 9)


def set_now(hour, minute=0):
    app.dependency_overrides[get_user_now] = lambda: datetime(2026, 12, 9, hour, minute, tzinfo=TZ)


@pytest.fixture
def now(client):
    """Pin "now" to 10:00 on TODAY (the client fixture clears overrides)."""
    set_now(10)


def me(client, headers):
    return client.get(f"{API}/users/me", headers=headers).json()


def create(client, headers, **fields):
    payload = {"title": "Task", "task_date": str(TODAY), **fields}
    res = client.post(f"{API}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def add_samples(db, user_id, ratios, category="general", estimated=60, day=TODAY - timedelta(days=1)):
    """Completed one-off tasks with actual = estimated x ratio."""
    for r in ratios:
        db.add(
            Task(
                user_id=user_id, title="Done", task_date=day, category=category, duration=estimated,
                status="completed", actual_minutes=round(estimated * r),
            )
        )
    db.commit()


def today_plan(client, headers):
    res = client.get(f"{API}/planner/today", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def samples(ratios, category="general"):
    return [Sample(estimated=100, actual=round(100 * r), category=category) for r in ratios]


# --- Estimation (pure) ---------------------------------------------------------------


def test_factor_is_the_median_not_the_mean():
    f = compute_factors(samples([1.0, 1.2, 1.5, 1.6, 2.9]))  # one forgotten timer: mean 1.64
    assert f.overall.factor == 1.5
    assert f.overall.samples == 5


def test_fewer_than_five_samples_means_no_factor():
    f = compute_factors(samples([2, 2, 2, 2]))
    assert f.overall.factor == 1.0
    assert f.overall.samples == 4


def test_fallback_chain_category_then_overall_then_default():
    f = compute_factors(samples([2] * 5, "work") + samples([1.2] * 2, "study"))
    assert f.for_category("work") == 2.0  # own median
    assert f.overall.factor == 2.0  # median of 2,2,2,2,2,1.2,1.2
    assert f.for_category("study") == 2.0  # too few: overall
    assert f.for_category("unknown") == 2.0  # no samples: overall
    assert {c.category: c.samples for c in f.by_category} == {"study": 2, "work": 5}

    f = compute_factors(samples([2] * 3, "work"))
    assert f.for_category("work") == 1.0  # too few anywhere: 1.0


def test_factor_is_clamped_and_rounded():
    assert compute_factors(samples([5] * 5)).overall.factor == 3.0
    assert compute_factors(samples([0.1] * 5)).overall.factor == 0.5
    assert compute_factors(samples([1.234] * 5)).overall.factor == 1.23


def test_samples_window_and_recurring_completions(client, user_a, db_session):
    uid = me(client, user_a)["id"]
    add_samples(db_session, uid, [2], day=TODAY - timedelta(days=59))  # in
    add_samples(db_session, uid, [2], day=TODAY - timedelta(days=60))  # out
    add_samples(db_session, uid, [2], day=TODAY + timedelta(days=1))  # future: out
    db_session.add(Task(user_id=uid, title="Pending", task_date=TODAY, duration=30, actual_minutes=30))  # not done
    series = Task(user_id=uid, title="Run", task_date=TODAY - timedelta(days=10), duration=30,
                  category="fitness", recurrence="daily")
    db_session.add(series)
    db_session.commit()
    db_session.add_all([
        TaskCompletion(task_id=series.id, user_id=uid, occurrence_date=TODAY - timedelta(days=1),
                       completed_at=datetime.now(TZ), actual_minutes=45),
        TaskCompletion(task_id=series.id, user_id=uid, occurrence_date=TODAY - timedelta(days=2),
                       completed_at=datetime.now(TZ)),  # no actual time: not a sample
    ])
    db_session.commit()

    got = sorted((s.estimated, s.actual, s.category) for s in load_samples(db_session, uid, TODAY))
    assert got == [(30, 45, "fitness"), (60, 120, "general")]


# --- minutes_left ---------------------------------------------------------------------


def test_minutes_left_before_during_and_after_the_day(client, user_a):
    set_now(5)  # before 06:00: the whole day
    assert today_plan(client, user_a)["minutes_left"] == 1440 - 360

    set_now(10, 30)
    assert today_plan(client, user_a)["minutes_left"] == 1440 - 630

    client.put(f"{API}/users/me", json={"day_end_minute": 22 * 60}, headers=user_a)
    set_now(22)  # at the end: nothing left
    plan = today_plan(client, user_a)
    assert plan["minutes_left"] == 0
    assert (plan["day_start_minute"], plan["day_end_minute"]) == (360, 1320)


# --- fits / overflow ------------------------------------------------------------------


def test_fits_and_overflow_with_unestimated_tasks(client, user_a):
    set_now(22)  # 120 minutes left
    create(client, user_a, duration=60)
    create(client, user_a, duration=30)
    create(client, user_a)  # no duration
    create(client, user_a, duration=500, task_date=str(TODAY + timedelta(days=1)))  # not today
    done = create(client, user_a, duration=500)
    client.post(f"{API}/tasks/{done['id']}/complete", headers=user_a)  # not pending

    plan = today_plan(client, user_a)
    assert (plan["planned_minutes"], plan["adjusted_minutes"]) == (90, 90)
    assert plan["unestimated_count"] == 1
    assert plan["fits"] is True and plan["overflow_minutes"] == 0
    assert plan["suggestions"] == [] and plan["fits_after_suggestions"] is True

    create(client, user_a, duration=60)
    plan = today_plan(client, user_a)
    assert plan["fits"] is False
    assert plan["overflow_minutes"] == 30


def test_adjusted_minutes_use_the_category_factor(client, user_a, db_session, now):
    add_samples(db_session, me(client, user_a)["id"], [2] * 5, category="work")
    create(client, user_a, duration=30, category="work")
    create(client, user_a, duration=45, recurrence="daily", category="work")

    plan = today_plan(client, user_a)
    assert plan["planned_minutes"] == 75
    assert plan["adjusted_minutes"] == 150
    assert plan["factors"]["overall"] == {"factor": 2.0, "samples": 5}
    assert plan["factors"]["by_category"] == [{"category": "work", "factor": 2.0, "samples": 5}]


# --- Suggestions ----------------------------------------------------------------------


def test_suggestions_low_first_largest_first_and_stop_when_it_fits(client, user_a):
    set_now(22)  # 120 minutes left
    create(client, user_a, title="High", priority="high", duration=60)
    create(client, user_a, title="Med small", priority="medium", duration=30)
    create(client, user_a, title="Med big", priority="medium", duration=50)
    create(client, user_a, title="Low", priority="low", duration=20)
    create(client, user_a, title="Daily", priority="low", duration=30, recurrence="daily")
    # 190 planned, 70 over: Low (20) is not enough, then the biggest medium (50) is.

    plan = today_plan(client, user_a)
    assert plan["overflow_minutes"] == 70
    assert [(s["title"], s["priority"], s["adjusted_minutes"]) for s in plan["suggestions"]] == [
        ("Low", "low", 20),
        ("Med big", "medium", 50),
    ]
    assert plan["fits_after_suggestions"] is True


def test_high_priority_only_when_needed_and_recurring_never(client, user_a):
    set_now(22)  # 120 minutes left
    create(client, user_a, title="Daily", priority="low", duration=200, recurrence="daily")
    create(client, user_a, title="High", priority="high", duration=10)
    create(client, user_a, title="Low", priority="low", duration=5)

    plan = today_plan(client, user_a)
    assert [s["title"] for s in plan["suggestions"]] == ["Low", "High"]
    assert plan["fits_after_suggestions"] is False


# --- Move -----------------------------------------------------------------------------


def test_move_sets_date_and_keeps_due_date(client, user_a, now):
    a = create(client, user_a, due_date=str(TODAY))
    b = create(client, user_a)
    tomorrow = str(TODAY + timedelta(days=1))

    res = client.post(f"{API}/planner/move", json={"task_ids": [a["id"], b["id"]], "to_date": tomorrow}, headers=user_a)
    assert res.status_code == 200, res.text
    assert [(t["id"], t["task_date"]) for t in res.json()] == [(a["id"], tomorrow), (b["id"], tomorrow)]
    assert res.json()[0]["due_date"] == str(TODAY)  # deadline not moved


def test_move_is_all_or_nothing(client, user_a, user_b, now):
    mine = create(client, user_a)
    theirs = create(client, user_b)
    series = create(client, user_a, recurrence="daily")
    done = create(client, user_a)
    client.post(f"{API}/tasks/{done['id']}/complete", headers=user_a)

    ids = [mine["id"], theirs["id"], series["id"], done["id"]]
    res = client.post(f"{API}/planner/move", json={"task_ids": ids, "to_date": "2026-12-10"}, headers=user_a)
    assert res.status_code == 422
    assert res.json()["detail"]["invalid_task_ids"] == [theirs["id"], series["id"], done["id"]]
    assert client.get(f"{API}/tasks/{mine['id']}", headers=user_a).json()["task_date"] == str(TODAY)


def test_move_to_the_past_is_422(client, user_a, now):
    task = create(client, user_a)
    res = client.post(f"{API}/planner/move", json={"task_ids": [task["id"]], "to_date": "2026-12-08"}, headers=user_a)
    assert res.status_code == 422
    assert client.get(f"{API}/tasks/{task['id']}", headers=user_a).json()["task_date"] == str(TODAY)


# --- Day window -----------------------------------------------------------------------


def test_day_window_defaults_and_update(client, user_a):
    user = me(client, user_a)
    assert (user["day_start_minute"], user["day_end_minute"]) == (360, 1440)

    res = client.put(f"{API}/users/me", json={"day_start_minute": 480, "day_end_minute": 1320}, headers=user_a)
    assert res.status_code == 200, res.text  # no current password needed
    assert (res.json()["day_start_minute"], res.json()["day_end_minute"]) == (480, 1320)


@pytest.mark.parametrize(
    "fields",
    [
        {"day_start_minute": -1},
        {"day_end_minute": 1441},
        {"day_start_minute": 1440},  # start >= end (1440)
        {"day_start_minute": 600, "day_end_minute": 600},
        {"day_start_minute": 600, "day_end_minute": 719},  # under 2 hours
        {"day_end_minute": 400},  # 06:00 .. 06:40 with the stored start
        {"day_start_minute": None},
    ],
)
def test_day_window_validation(client, user_a, fields):
    assert client.put(f"{API}/users/me", json=fields, headers=user_a).status_code == 422
    user = me(client, user_a)
    assert (user["day_start_minute"], user["day_end_minute"]) == (360, 1440)


def test_day_window_of_exactly_two_hours_is_allowed(client, user_a):
    res = client.put(f"{API}/users/me", json={"day_start_minute": 1320, "day_end_minute": 1440}, headers=user_a)
    assert res.status_code == 200
