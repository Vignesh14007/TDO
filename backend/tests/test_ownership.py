import pytest

from tests.conftest import API


@pytest.fixture
def a_task(client, user_a):
    res = client.post(f"{API}/tasks", json={"title": "A's task", "task_date": "2026-12-06"}, headers=user_a)
    assert res.status_code == 201
    return res.json()["id"]


@pytest.fixture
def a_goal(client, user_a):
    res = client.post(f"{API}/goals", json={"title": "A's goal"}, headers=user_a)
    assert res.status_code == 201
    return res.json()["id"]


def test_other_user_cannot_get_task(client, user_b, a_task):
    assert client.get(f"{API}/tasks/{a_task}", headers=user_b).status_code == 404


def test_other_user_cannot_update_task(client, user_b, a_task):
    assert client.put(f"{API}/tasks/{a_task}", json={"title": "hacked"}, headers=user_b).status_code == 404


def test_other_user_cannot_delete_task(client, user_a, user_b, a_task):
    assert client.delete(f"{API}/tasks/{a_task}", headers=user_b).status_code == 404
    assert client.get(f"{API}/tasks/{a_task}", headers=user_a).status_code == 200


def test_other_user_cannot_get_goal(client, user_b, a_goal):
    assert client.get(f"{API}/goals/{a_goal}", headers=user_b).status_code == 404


def test_other_user_cannot_update_goal(client, user_b, a_goal):
    assert client.put(f"{API}/goals/{a_goal}", json={"title": "hacked"}, headers=user_b).status_code == 404


def test_other_user_cannot_delete_goal(client, user_a, user_b, a_goal):
    assert client.delete(f"{API}/goals/{a_goal}", headers=user_b).status_code == 404
    assert client.get(f"{API}/goals/{a_goal}", headers=user_a).status_code == 200
