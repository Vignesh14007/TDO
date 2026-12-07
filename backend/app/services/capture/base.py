from datetime import date
from typing import Any, Dict, List, Protocol


class ProviderError(Exception):
    """The provider could not produce drafts (timeout, HTTP error, rate limit, bad output)."""

    def __init__(self, reason: str, status_code: int | None = None):
        super().__init__(reason)
        self.reason = reason  # "timeout" | "rate_limited" | "http_error" | "bad_output"
        self.status_code = status_code  # the HTTP status, when there was a response


class CaptureProvider(Protocol):
    def parse(self, text: str, today: date, weekday: str, timezone: str) -> List[Dict[str, Any]]:
        """Raw task dicts in the capture shape (see gemini.RESPONSE_SCHEMA); not yet validated."""
        ...
