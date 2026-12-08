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


# OAuth2 password flow (form data) for the /docs "Authorize" button.

def _form_login(client, username, password):
    return client.post(f"{API}/auth/token", data={"username": username, "password": password})


def test_token_form_login_returns_bearer_token(client, register_user):
    register_user(email="form@example.com", password="password123")
    res = _form_login(client, "Form@Example.com", "password123")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["token_type"] == "bearer"
    me = client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "form@example.com"


def test_token_form_login_wrong_password_returns_401(client, register_user):
    register_user(email="formbad@example.com")
    assert _form_login(client, "formbad@example.com", "wrongpass1").status_code == 401


def test_token_form_login_disabled_account_returns_403(client, register_user, db_session):
    from app.models.user import User

    register_user(email="off@example.com", password="password123")
    db_session.query(User).filter(User.email == "off@example.com").update({"is_active": False})
    db_session.commit()
    assert _form_login(client, "off@example.com", "password123").status_code == 403


def test_token_six_rapid_wrong_logins_last_is_429(client):
    codes = [_form_login(client, "nobody@example.com", "wrongpass1").status_code for _ in range(6)]
    assert codes[:5] == [401] * 5
    assert codes[5] == 429


def test_docs_authorize_points_at_token_endpoint(client):
    schemes = client.get(f"{API}/openapi.json").json()["components"]["securitySchemes"]
    assert schemes["OAuth2PasswordBearer"]["flows"]["password"]["tokenUrl"] == f"{API}/auth/token"
