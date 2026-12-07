import os

# Must be set BEFORE the app (and its Settings) is imported.
os.environ["SECRET_KEY"] = "t" * 64
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["ENVIRONMENT"] = "test"
# Never call a real LLM from tests, whatever the local .env holds.
os.environ["GEMINI_API_KEY"] = ""
# Rate-limit tests need the limiter on and proxy headers untrusted, whatever the shell or .env says.
os.environ["RATE_LIMIT_ENABLED"] = "true"
os.environ["TRUST_PROXY_HEADERS"] = "false"

import itertools  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import app.models  # noqa: E402,F401  (register all models on Base.metadata)
from app.core.database import Base, get_db  # noqa: E402
from app.core.limiter import limiter  # noqa: E402
from app.main import app  # noqa: E402

API = "/api/v1"

engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)


@event.listens_for(engine, "connect")
def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record):
    # Without this, SQLite ignores ON DELETE CASCADE / SET NULL.
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture(autouse=True)
def _fresh_state():
    """Fresh tables and an empty rate-limit store for every test."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture
def db_session():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client():
    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


_email_counter = itertools.count(1)


@pytest.fixture
def register_user(client):
    """Register a user and return (auth headers, user json, password)."""

    def _register(email: str | None = None, password: str = "password123", name: str = "Test User"):
        email = email or f"user{next(_email_counter)}@example.com"
        res = client.post(f"{API}/auth/register", json={"email": email, "name": name, "password": password})
        assert res.status_code == 201, res.text
        body = res.json()
        headers = {"Authorization": f"Bearer {body['token']['access_token']}"}
        return headers, body["user"], password

    return _register


@pytest.fixture
def user_a(register_user):
    headers, _, _ = register_user(email="alice@example.com", name="Alice")
    return headers


@pytest.fixture
def user_b(register_user):
    headers, _, _ = register_user(email="bob@example.com", name="Bob")
    return headers
