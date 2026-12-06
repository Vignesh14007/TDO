from tests.conftest import API


def test_password_change_without_current_password_returns_400(client, register_user):
    headers, _, _ = register_user()
    res = client.put(f"{API}/users/me", json={"password": "newpassword1"}, headers=headers)
    assert res.status_code == 400


def test_password_change_with_wrong_current_password_returns_400(client, register_user):
    headers, _, _ = register_user()
    res = client.put(
        f"{API}/users/me",
        json={"password": "newpassword1", "current_password": "not-my-password"},
        headers=headers,
    )
    assert res.status_code == 400


def test_password_change_with_right_current_password_then_login(client, register_user):
    headers, user, old_password = register_user()
    res = client.put(
        f"{API}/users/me",
        json={"password": "newpassword1", "current_password": old_password},
        headers=headers,
    )
    assert res.status_code == 200

    login = client.post(f"{API}/auth/login", json={"email": user["email"], "password": "newpassword1"})
    assert login.status_code == 200
    old_login = client.post(f"{API}/auth/login", json={"email": user["email"], "password": old_password})
    assert old_login.status_code == 401


def test_name_only_change_needs_no_password(client, register_user):
    headers, _, _ = register_user()
    res = client.put(f"{API}/users/me", json={"name": "Renamed"}, headers=headers)
    assert res.status_code == 200
    assert res.json()["name"] == "Renamed"
