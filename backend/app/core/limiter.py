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


limiter = Limiter(key_func=get_client_ip)
