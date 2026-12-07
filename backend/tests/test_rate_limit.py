"""BUG-01: the login rate limit must not be bypassable with spoofed client-IP headers."""
import pytest
from starlette.requests import Request

from app.core.config import settings
from app.core.limiter import get_client_ip

API = "/api/v1"


def _wrong_login(client, i, headers):
    return client.post(
        f"{API}/auth/login",
        json={"email": "nobody@example.com", "password": f"wrong-{i}"},
        headers=headers,
    ).status_code


def _request(headers: dict, client_host: str = "10.0.0.9") -> Request:
    return Request({
        "type": "http",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        "client": (client_host, 12345),
    })


@pytest.mark.parametrize("header", ["True-Client-IP", "CF-Connecting-IP", "X-Forwarded-For"])
def test_spoofed_ip_headers_ignored_when_proxy_headers_untrusted(client, monkeypatch, header):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", False)
    codes = [_wrong_login(client, i, {header: f"203.0.113.{i + 1}"}) for i in range(6)]
    assert codes[:5] == [401] * 5
    assert codes[5] == 429


def test_mixed_spoofed_headers_still_limited(client, monkeypatch):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", False)
    codes = [
        _wrong_login(client, i, {"True-Client-IP": f"203.0.113.{i + 1}", "CF-Connecting-IP": f"198.51.100.{i + 1}"})
        for i in range(6)
    ]
    assert codes[5] == 429


def test_untrusted_uses_socket_address_only(monkeypatch):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", False)
    req = _request({"True-Client-IP": "1.1.1.1", "CF-Connecting-IP": "2.2.2.2", "X-Forwarded-For": "3.3.3.3"})
    assert get_client_ip(req) == "10.0.0.9"


def test_trusted_ignores_true_client_ip_and_uses_cf_connecting_ip(monkeypatch):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    req = _request({"True-Client-IP": "1.1.1.1", "CF-Connecting-IP": "2.2.2.2", "X-Forwarded-For": "3.3.3.3"})
    assert get_client_ip(req) == "2.2.2.2"


def test_trusted_falls_back_to_last_forwarded_for_then_socket(monkeypatch):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    assert get_client_ip(_request({"True-Client-IP": "1.1.1.1", "X-Forwarded-For": "6.6.6.6, 4.4.4.4"})) == "4.4.4.4"
    assert get_client_ip(_request({"True-Client-IP": "1.1.1.1"})) == "10.0.0.9"


def test_trusted_spoofed_true_client_ip_cannot_reset_limit(client, monkeypatch):
    """Behind Cloudflare: one real client (fixed CF-Connecting-IP) rotating True-Client-IP is still limited."""
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    codes = [
        _wrong_login(client, i, {"CF-Connecting-IP": "198.51.100.7", "True-Client-IP": f"203.0.113.{i + 1}"})
        for i in range(6)
    ]
    assert codes[:5] == [401] * 5
    assert codes[5] == 429


def test_trusted_distinct_cf_connecting_ips_are_separate_clients(client, monkeypatch):
    monkeypatch.setattr(settings, "TRUST_PROXY_HEADERS", True)
    for i in range(5):
        assert _wrong_login(client, i, {"CF-Connecting-IP": "198.51.100.7"}) == 401
    assert _wrong_login(client, 5, {"CF-Connecting-IP": "198.51.100.7"}) == 429
    assert _wrong_login(client, 6, {"CF-Connecting-IP": "198.51.100.8"}) == 401


def test_production_refuses_disabled_rate_limit(monkeypatch):
    from app.core.config import Settings

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("SECRET_KEY", "a" * 64)
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "false")
    with pytest.raises(ValueError, match="RATE_LIMIT_ENABLED"):
        Settings(_env_file=None)
