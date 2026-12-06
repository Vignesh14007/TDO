from datetime import date, datetime, timezone

import pytest

from app.api import deps

FIXED_INSTANT = datetime(2026, 12, 6, 20, 0, 0, tzinfo=timezone.utc)


class _FrozenDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        return FIXED_INSTANT.astimezone(tz) if tz else FIXED_INSTANT.replace(tzinfo=None)


@pytest.fixture(autouse=True)
def frozen_now(monkeypatch):
    monkeypatch.setattr(deps, "datetime", _FrozenDatetime)


def test_kolkata_is_already_next_day():
    assert deps.get_user_today("Asia/Kolkata") == date(2026, 12, 7)


def test_utc_is_still_same_day():
    assert deps.get_user_today("UTC") == date(2026, 12, 6)


@pytest.mark.parametrize("bad_zone", ["Not/AZone", "../etc/passwd", ""])
def test_invalid_or_missing_zone_falls_back_to_kolkata(bad_zone):
    assert deps.get_user_today(bad_zone) == date(2026, 12, 7)


def test_no_header_falls_back_to_kolkata():
    assert deps.get_user_today(None) == date(2026, 12, 7)
