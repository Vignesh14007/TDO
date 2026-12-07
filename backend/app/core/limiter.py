import jwt
from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request

from app.core.config import settings


def get_client_ip(request: Request) -> str:
    """The client IP used as the rate-limit key.

    With TRUST_PROXY_HEADERS off (local, dev, tests) only the socket address counts: every
    forwarding header is client-controlled there and would let anyone reset their limit.

    With it on (production: Cloudflare in front of Render), CF-Connecting-IP, which Cloudflare
    overwrites so clients can't spoof it; then the last X-Forwarded-For entry (proxies append,
    so the last one comes from the nearest proxy); then the socket address.
    True-Client-IP is never trusted: a client can send it straight through.
    """
    if settings.TRUST_PROXY_HEADERS:
        value = (request.headers.get("cf-connecting-ip") or "").strip()
        if value:
            return value
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            last = forwarded_for.split(",")[-1].strip()
            if last:
                return last
    return get_remote_address(request)


def get_user_or_ip(request: Request) -> str:
    """Rate-limit key per signed-in user (the token's subject), else per client IP.

    Only reads the token; the endpoint's own auth dependency still rejects bad ones.
    """
    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        try:
            payload = jwt.decode(auth[7:].strip(), settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
            if payload.get("sub"):
                return f"user:{payload['sub']}"
        except jwt.PyJWTError:
            pass
    return get_client_ip(request)


limiter = Limiter(key_func=get_client_ip, enabled=settings.RATE_LIMIT_ENABLED)
