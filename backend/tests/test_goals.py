from tests.conftest import API


def test_deleting_goal_keeps_its_tasks_unlinked(client, user_a):
    goal = client.post(f"{API}/goals", json={"title": "Goal"}, headers=user_a).json()
    task = client.post(
        f"{API}/tasks",
        json={"title": "Linked", "task_date": "2026-12-06", "goal_id": goal["id"]},
        headers=user_a,
    ).json()
    assert task["goal_id"] == goal["id"]

    assert client.delete(f"{API}/goals/{goal['id']}", headers=user_a).status_code == 204

    res = client.get(f"{API}/tasks/{task['id']}", headers=user_a)
    assert res.status_code == 200
    assert res.json()["goal_id"] is None


def test_end_date_before_start_date_returns_422(client, user_a):
    res = client.post(
        f"{API}/goals",
        json={"title": "Bad dates", "start_date": "2026-12-10", "end_date": "2026-12-01"},
        headers=user_a,
    )
    assert res.status_code == 422
