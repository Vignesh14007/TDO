from tests.conftest import API


def create_task(client, headers, **overrides):
    payload = {"title": "Task", "task_date": "2026-12-06", **overrides}
    res = client.post(f"{API}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def test_create_task(client, user_a):
    task = create_task(client, user_a, title="Write tests", priority="high", category="Work")
    assert task["title"] == "Write tests"
    assert task["status"] == "pending"
    assert task["completed_at"] is None


def test_complete_sets_completed_at(client, user_a):
    task = create_task(client, user_a)
    res = client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    assert res.status_code == 200
    assert res.json()["status"] == "completed"
    assert res.json()["completed_at"] is not None


def test_uncomplete_clears_completed_at(client, user_a):
    task = create_task(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    res = client.post(f"{API}/tasks/{task['id']}/uncomplete", headers=user_a)
    assert res.status_code == 200
    assert res.json()["status"] == "pending"
    assert res.json()["completed_at"] is None


def test_cancelled_clears_completed_at(client, user_a):
    task = create_task(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    res = client.put(f"{API}/tasks/{task['id']}", json={"status": "cancelled"}, headers=user_a)
    assert res.status_code == 200
    assert res.json()["status"] == "cancelled"
    assert res.json()["completed_at"] is None


def test_sort_by_priority_asc_is_logical(client, user_a):
    for priority in ("medium", "high", "low"):
        create_task(client, user_a, title=priority, priority=priority)
    res = client.get(f"{API}/tasks", params={"sort_by": "priority", "sort_order": "asc"}, headers=user_a)
    assert res.status_code == 200
    assert [t["priority"] for t in res.json()] == ["low", "medium", "high"]


def test_put_null_description_clears_it(client, user_a):
    task = create_task(client, user_a, description="to be removed")
    res = client.put(f"{API}/tasks/{task['id']}", json={"description": None}, headers=user_a)
    assert res.status_code == 200
    assert res.json()["description"] is None
    assert res.json()["title"] == "Task"  # omitted fields are left alone


def test_due_date_before_task_date_returns_422(client, user_a):
    res = client.post(
        f"{API}/tasks",
        json={"title": "Bad dates", "task_date": "2026-12-06", "due_date": "2026-12-01"},
        headers=user_a,
    )
    assert res.status_code == 422


def test_whitespace_only_title_returns_422(client, user_a):
    res = client.post(f"{API}/tasks", json={"title": "   ", "task_date": "2026-12-06"}, headers=user_a)
    assert res.status_code == 422


def test_list_default_window(client, user_a):
    # No dates: every one-off task, recurring tasks only from today to today + 14.
    from datetime import datetime, timedelta, timezone

    today = datetime.now(timezone.utc).date()
    headers = {**user_a, "X-Timezone": "UTC"}
    old = create_task(client, user_a, title="Old one-off", task_date=(today - timedelta(days=30)).isoformat())
    daily = create_task(
        client, user_a, title="Daily", task_date=(today - timedelta(days=10)).isoformat(), recurrence="daily"
    )

    res = client.get(f"{API}/tasks", headers=headers)
    assert res.status_code == 200
    items = res.json()

    assert [t["id"] for t in items if not t["is_recurring"]] == [old["id"]]
    dates = [t["occurrence_date"] for t in items if t["id"] == daily["id"]]
    assert dates == [(today + timedelta(days=i)).isoformat() for i in range(15)]
