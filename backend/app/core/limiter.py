import jwt
from slowapi import Limiter
from slowapi.util import get_remote_address
from starlette.requests import Request


def get_client_ip(request: Request) -> str:
    """Client IP behind Render + Cloudflare, using headers the proxies set rather than the client.

    Order: True-Client-IP, CF-Connecting-IP, last X-Forwarded-For value
    (proxies append, so the last entry is the one added by the nearest proxy), socket address.
    """
    for header in ("true-client-ip", "cf-connecting-ip"):
        value = (request.headers.get(header) or "").strip()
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
    from app.core.config import settings

    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        try:
            payload = jwt.decode(auth[7:].strip(), settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
            if payload.get("sub"):
                return f"user:{payload['sub']}"
        except jwt.PyJWTError:
            pass
    return get_client_ip(request)


limiter = Limiter(key_func=get_client_ip)
