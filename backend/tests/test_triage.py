"""Morning triage: GET and POST /planner/triage."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.api.deps import get_user_now
from app.main import app
from app.models import Task
from tests.conftest import API

TODAY = date(2026, 12, 9)


@pytest.fixture(autouse=True)
def now(client):
    """Pin "now" to 22:00 on TODAY: 120 minutes left of the default day."""
    app.dependency_overrides[get_user_now] = lambda: datetime(2026, 12, 9, 22, 0, tzinfo=ZoneInfo("Asia/Kolkata"))


def day(offset):
    return str(TODAY + timedelta(days=offset))


def create(client, headers, **fields):
    payload = {"title": "Task", "task_date": day(-1), **fields}
    res = client.post(f"{API}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def triage(client, headers, *decisions):
    return client.post(f"{API}/planner/triage", json={"decisions": list(decisions)}, headers=headers)


def get_task(client, headers, task_id):
    return client.get(f"{API}/tasks/{task_id}", headers=headers).json()


# --- GET ------------------------------------------------------------------------------


def test_list_oldest_first_one_off_pending_only(client, user_a, user_b):
    newer = create(client, user_a, title="Newer", task_date=day(-1), duration=30)
    older = create(client, user_a, title="Older", task_date=day(-5))
    create(client, user_a, title="Today", task_date=day(0))
    create(client, user_a, title="Daily", task_date=day(-5), recurrence="daily")
    done = create(client, user_a, title="Done", task_date=day(-2))
    client.post(f"{API}/tasks/{done['id']}/complete", headers=user_a)
    cancelled = create(client, user_a, title="Cancelled", task_date=day(-2))
    client.put(f"{API}/tasks/{cancelled['id']}", json={"status": "cancelled"}, headers=user_a)
    create(client, user_b, title="Theirs", task_date=day(-3))

    res = client.get(f"{API}/planner/triage", headers=user_a)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["total_count"] == 2
    assert [(i["id"], i["days_overdue"]) for i in body["items"]] == [(older["id"], 5), (newer["id"], 1)]
    assert body["items"][0]["adjusted_minutes"] is None
    assert body["items"][1]["adjusted_minutes"] == 30  # factor 1.0 without history


def test_list_is_limited_to_20_with_the_total(client, user_a, db_session):
    uid = client.get(f"{API}/users/me", headers=user_a).json()["id"]
    db_session.add_all(
        Task(user_id=uid, title=f"T{i}", task_date=TODAY - timedelta(days=30 - i)) for i in range(26)
    )
    db_session.commit()

    body = client.get(f"{API}/planner/triage", headers=user_a).json()
    assert body["total_count"] == 26
    assert [i["title"] for i in body["items"]] == [f"T{i}" for i in range(20)]


def test_adjusted_minutes_use_the_category_factor(client, user_a, db_session):
    uid = client.get(f"{API}/users/me", headers=user_a).json()["id"]
    db_session.add_all(
        Task(user_id=uid, title="Done", task_date=TODAY - timedelta(days=2), category="work",
             duration=20, actual_minutes=30, status="completed")
        for _ in range(5)
    )
    db_session.commit()
    create(client, user_a, duration=40, category="work")

    [item] = client.get(f"{API}/planner/triage", headers=user_a).json()["items"]
    assert item["adjusted_minutes"] == 60  # 40 x 1.5


# --- POST: each action -------------------------------------------------------------------


def test_today(client, user_a):
    task = create(client, user_a, duration=30)
    res = triage(client, user_a, {"task_id": task["id"], "action": "today"})
    assert res.status_code == 200, res.text
    [updated] = res.json()["updated"]
    assert updated["task_date"] == day(0)
    assert updated["status"] == "pending"


def test_move(client, user_a):
    task = create(client, user_a, due_date=day(-1))
    res = triage(client, user_a, {"task_id": task["id"], "action": "move", "to_date": day(3)})
    assert res.status_code == 200, res.text
    [updated] = res.json()["updated"]
    assert updated["task_date"] == day(3)
    assert updated["due_date"] == day(-1)  # deadline not moved


@pytest.mark.parametrize("to_date", [day(0), day(-1), None])
def test_move_needs_a_date_after_today(client, user_a, to_date):
    task = create(client, user_a)
    decision = {"task_id": task["id"], "action": "move"}
    if to_date:
        decision["to_date"] = to_date
    res = triage(client, user_a, decision)
    assert res.status_code == 422
    assert res.json()["detail"]["problems"][0]["task_id"] == task["id"]
    assert get_task(client, user_a, task["id"])["task_date"] == day(-1)


def test_shrink(client, user_a):
    task = create(client, user_a, duration=60)
    res = triage(client, user_a, {"task_id": task["id"], "action": "shrink", "duration": 30})
    assert res.status_code == 200, res.text
    [updated] = res.json()["updated"]
    assert (updated["duration"], updated["task_date"]) == (30, day(0))


@pytest.mark.parametrize("duration", [None, 0, 60, 61])
def test_shrink_bounds(client, user_a, duration):
    task = create(client, user_a, duration=60)
    decision = {"task_id": task["id"], "action": "shrink"}
    if duration is not None:
        decision["duration"] = duration
    assert triage(client, user_a, decision).status_code == 422
    assert get_task(client, user_a, task["id"])["duration"] == 60


def test_shrink_needs_an_estimate(client, user_a):
    task = create(client, user_a)
    assert triage(client, user_a, {"task_id": task["id"], "action": "shrink", "duration": 10}).status_code == 422


def test_shrink_to_59_is_the_upper_bound(client, user_a):
    task = create(client, user_a, duration=60)
    assert triage(client, user_a, {"task_id": task["id"], "action": "shrink", "duration": 59}).status_code == 200


def test_drop(client, user_a):
    task = create(client, user_a)
    res = triage(client, user_a, {"task_id": task["id"], "action": "drop"})
    assert res.status_code == 200, res.text
    [updated] = res.json()["updated"]
    assert updated["status"] == "cancelled"
    assert updated["completed_at"] is None
    assert updated["task_date"] == day(-1)
    assert client.get(f"{API}/planner/triage", headers=user_a).json()["total_count"] == 0


def test_unknown_action_is_422(client, user_a):
    task = create(client, user_a)
    assert triage(client, user_a, {"task_id": task["id"], "action": "snooze"}).status_code == 422


# --- POST: all or nothing, ownership, planner -------------------------------------------------


def test_one_bad_decision_changes_nothing(client, user_a):
    a = create(client, user_a, duration=30)
    b = create(client, user_a, duration=30)
    c = create(client, user_a)
    res = triage(
        client,
        user_a,
        {"task_id": a["id"], "action": "today"},
        {"task_id": b["id"], "action": "shrink", "duration": 45},  # bigger: invalid
        {"task_id": c["id"], "action": "drop"},
    )
    assert res.status_code == 422
    assert [p["task_id"] for p in res.json()["detail"]["problems"]] == [b["id"]]
    for t in (a, b, c):
        current = get_task(client, user_a, t["id"])
        assert (current["task_date"], current["duration"], current["status"]) == (
            t["task_date"], t["duration"], "pending",
        )


def test_duplicate_decisions_are_422(client, user_a):
    task = create(client, user_a)
    res = triage(client, user_a, {"task_id": task["id"], "action": "today"}, {"task_id": task["id"], "action": "drop"})
    assert res.status_code == 422


def test_other_users_or_unknown_tasks_are_422_alike(client, user_a, user_b):
    theirs = create(client, user_b)
    series = create(client, user_a, recurrence="daily")
    res = triage(
        client,
        user_a,
        {"task_id": theirs["id"], "action": "drop"},
        {"task_id": series["id"], "action": "today"},
        {"task_id": 999999, "action": "today"},
    )
    assert res.status_code == 422
    problems = res.json()["detail"]["problems"]
    assert [p["task_id"] for p in problems] == [theirs["id"], series["id"], 999999]
    assert len({p["problem"] for p in problems}) == 1  # same message: nothing leaks
    assert get_task(client, user_b, theirs["id"])["status"] == "pending"


def test_response_includes_the_updated_plan(client, user_a):
    on_today = create(client, user_a, title="On today", task_date=day(0), duration=100)
    task = create(client, user_a, duration=50)

    planner = triage(client, user_a, {"task_id": task["id"], "action": "today"}).json()["planner"]
    assert planner["date"] == str(TODAY)
    assert planner["minutes_left"] == 120
    assert planner["adjusted_minutes"] == 150
    assert planner["fits"] is False
    assert planner["overflow_minutes"] == 30
    assert [s["task_id"] for s in planner["suggestions"]] == [on_today["id"]]  # same priority: largest first
    assert planner == client.get(f"{API}/planner/today", headers=user_a).json()
