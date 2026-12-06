from tests.conftest import API


def test_register_returns_201(client):
    res = client.post(f"{API}/auth/register", json={"email": "new@example.com", "name": "New", "password": "password123"})
    assert res.status_code == 201
    body = res.json()
    assert body["user"]["email"] == "new@example.com"
    assert body["token"]["access_token"]


def test_register_duplicate_email_returns_400(client, register_user):
    register_user(email="dup@example.com")
    res = client.post(f"{API}/auth/register", json={"email": "dup@example.com", "name": "Dup", "password": "password123"})
    assert res.status_code == 400


def test_login_wrong_password_returns_401(client, register_user):
    register_user(email="login@example.com", password="password123")
    res = client.post(f"{API}/auth/login", json={"email": "login@example.com", "password": "wrongpass1"})
    assert res.status_code == 401


def test_register_7_char_password_returns_422(client):
    res = client.post(f"{API}/auth/register", json={"email": "short@example.com", "name": "S", "password": "a" * 7})
    assert res.status_code == 422


def test_register_73_byte_password_returns_422(client):
    res = client.post(f"{API}/auth/register", json={"email": "long@example.com", "name": "L", "password": "a" * 73})
    assert res.status_code == 422


def test_users_me_without_token_returns_401(client):
    assert client.get(f"{API}/users/me").status_code == 401


def test_six_rapid_wrong_logins_last_is_429(client):
    codes = [
        client.post(f"{API}/auth/login", json={"email": "nobody@example.com", "password": "wrongpass1"}).status_code
        for _ in range(6)
    ]
    assert codes[:5] == [401] * 5
    assert codes[5] == 429
