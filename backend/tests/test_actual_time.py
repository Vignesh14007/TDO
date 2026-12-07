"""Actual time tracking: PUT /tasks/{id}/actual-time and the rules that clear it."""
from tests.conftest import API


def create(client, headers, **fields):
    payload = {"title": "Task", "task_date": "2026-12-07", "duration": 30, **fields}
    res = client.post(f"{API}/tasks", json=payload, headers=headers)
    assert res.status_code == 201, res.text
    return res.json()


def put_time(client, headers, task_id, minutes, day=None):
    body = {"actual_minutes": minutes}
    if day is not None:
        body["date"] = day
    return client.put(f"{API}/tasks/{task_id}/actual-time", json=body, headers=headers)


def get_task(client, headers, task_id):
    res = client.get(f"{API}/tasks/{task_id}", headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


# --- One-off tasks --------------------------------------------------------------


def test_set_and_clear_on_completed_one_off(client, user_a):
    task = create(client, user_a)
    assert task["actual_minutes"] is None
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)

    res = put_time(client, user_a, task["id"], 45, day="1999-01-01")  # date is ignored
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["actual_minutes"] == 45
    assert body["occurrence_date"] == "2026-12-07"
    assert body["is_recurring"] is False
    assert body["status"] == "completed"
    assert get_task(client, user_a, task["id"])["actual_minutes"] == 45

    res = put_time(client, user_a, task["id"], None)
    assert res.status_code == 200
    assert res.json()["actual_minutes"] is None
    assert get_task(client, user_a, task["id"])["actual_minutes"] is None


def test_pending_one_off_is_409(client, user_a):
    task = create(client, user_a)
    res = put_time(client, user_a, task["id"], 20)
    assert res.status_code == 409
    assert res.json()["detail"] == "Complete the task before recording time."


def test_uncomplete_clears_one_off(client, user_a):
    task = create(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    assert put_time(client, user_a, task["id"], 50).status_code == 200

    res = client.post(f"{API}/tasks/{task['id']}/uncomplete", headers=user_a)
    assert res.json()["actual_minutes"] is None


def test_status_change_away_from_completed_clears(client, user_a):
    task = create(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    assert put_time(client, user_a, task["id"], 50).status_code == 200

    # Edits that keep the status keep the time.
    res = client.put(f"{API}/tasks/{task['id']}", json={"title": "Renamed"}, headers=user_a)
    assert res.json()["actual_minutes"] == 50

    res = client.put(f"{API}/tasks/{task['id']}", json={"status": "pending"}, headers=user_a)
    assert res.json()["actual_minutes"] is None


# --- Recurring tasks --------------------------------------------------------------


def test_recurring_requires_date(client, user_a):
    task = create(client, user_a, recurrence="daily")
    res = put_time(client, user_a, task["id"], 20)
    assert res.status_code == 422


def test_recurring_uncompleted_day_is_409(client, user_a):
    task = create(client, user_a, recurrence="daily")
    res = put_time(client, user_a, task["id"], 20, day="2026-12-08")
    assert res.status_code == 409
    assert res.json()["detail"] == "Complete this day before recording time."


def test_recurring_completed_day_shows_on_that_occurrence_only(client, user_a):
    task = create(client, user_a, recurrence="daily")
    for d in ("2026-12-08", "2026-12-09"):
        client.post(f"{API}/tasks/{task['id']}/complete", params={"date": d}, headers=user_a)

    res = put_time(client, user_a, task["id"], 35, day="2026-12-08")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["actual_minutes"] == 35
    assert body["occurrence_date"] == "2026-12-08"
    assert body["is_recurring"] is True
    assert body["status"] == "completed"

    res = client.get(
        f"{API}/tasks", params={"start_date": "2026-12-07", "end_date": "2026-12-10"}, headers=user_a
    )
    by_day = {o["occurrence_date"]: o["actual_minutes"] for o in res.json() if o["id"] == task["id"]}
    assert by_day == {"2026-12-07": None, "2026-12-08": 35, "2026-12-09": None, "2026-12-10": None}

    # The series itself carries no actual time.
    assert get_task(client, user_a, task["id"])["actual_minutes"] is None


def test_uncomplete_recurring_day_clears_its_time(client, user_a):
    task = create(client, user_a, recurrence="daily")
    base = f"{API}/tasks/{task['id']}"
    client.post(f"{base}/complete", params={"date": "2026-12-08"}, headers=user_a)
    assert put_time(client, user_a, task["id"], 35, day="2026-12-08").status_code == 200

    client.post(f"{base}/uncomplete", params={"date": "2026-12-08"}, headers=user_a)
    client.post(f"{base}/complete", params={"date": "2026-12-08"}, headers=user_a)

    res = client.get(f"{API}/tasks", params={"date": "2026-12-08"}, headers=user_a)
    [occ] = [o for o in res.json() if o["id"] == task["id"]]
    assert occ["status"] == "completed"
    assert occ["actual_minutes"] is None


# --- Validation and ownership ----------------------------------------------------


def test_out_of_range_minutes_is_422(client, user_a):
    task = create(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    assert put_time(client, user_a, task["id"], 1441).status_code == 422
    assert put_time(client, user_a, task["id"], 0).status_code == 422
    assert put_time(client, user_a, task["id"], 1440).status_code == 200


def test_other_users_task_is_404(client, user_a, user_b):
    task = create(client, user_a)
    client.post(f"{API}/tasks/{task['id']}/complete", headers=user_a)
    assert put_time(client, user_b, task["id"], 30).status_code == 404

    series = create(client, user_a, recurrence="daily")
    client.post(f"{API}/tasks/{series['id']}/complete", params={"date": "2026-12-08"}, headers=user_a)
    assert put_time(client, user_b, series["id"], 30, day="2026-12-08").status_code == 404
