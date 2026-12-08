"""Capture: text -> validated task drafts. Never trusts the provider and never saves anything.

Gemini when a key is set; on any provider failure the offline parser instead (source
"fallback", with a warning). Every draft, whichever reader produced it, is cleaned up
and checked with TaskCreate; what fails is dropped with a warning.
"""
import logging
import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

from pydantic import ValidationError

from app.core.config import settings
from app.schemas.task import TaskCreate
from app.services.capture.base import CaptureProvider, ProviderError
from app.services.capture.fallback import FallbackProvider
from app.services.capture.gemini import GeminiProvider

logger = logging.getLogger(__name__)

MAX_DRAFTS = 10
MAX_DAYS_AHEAD = 365
WEEKDAY_BITS = {"mon": 1, "tue": 2, "wed": 4, "thu": 8, "fri": 16, "sat": 32, "sun": 64}
WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

FALLBACK_WARNINGS = {
    "timeout": "AI reading took too long, so TDO read it without AI.",
    "rate_limited": "AI reading is busy right now, so TDO read it without AI.",
    "http_error": "AI reading isn’t available right now, so TDO read it without AI.",
    "bad_output": "AI reading gave an unusable answer, so TDO read it without AI.",
}


def unreadable(text: Optional[str]) -> str:
    """The warning for a part of the note that didn't become a draft."""
    return f"Couldn’t read “{text}”. Add it by hand." if text else "Couldn’t read one of the tasks. Add it by hand."


# Words too common to show that a draft covers a part of the note.
_COMMON = {"the", "and", "for", "with", "from", "every", "each", "daily", "weekly", "high", "low", "medium", "priority"}


def _words(s: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if len(w) >= 3 and w not in _COMMON}


def missing_parts(text: str, titles: List[str], today: date) -> List[str]:
    """Parts of the note (split like the offline parser) that no returned title shares a word with.

    Catches a model that silently leaves a task out. Titles of drafts that were dropped as
    invalid count as covered: those already have their own warning. A part with no letter or
    digit ("???") can't be covered by any title, so it is always reported.
    """
    covered = set().union(*(_words(t) for t in titles)) if titles else set()
    missing = []
    for item in FallbackProvider().parse(text, today):
        if not item["title"]:
            missing.append(item["_source_text"])
            continue
        words = _words(item["title"])
        if words and not words & covered:
            missing.append(item["_source_text"])
    return missing


@dataclass
class CaptureResult:
    drafts: List[TaskCreate]
    warnings: List[str] = field(default_factory=list)
    source: str = "llm"  # "llm" | "fallback"


def make_llm_provider() -> Optional[CaptureProvider]:
    """Gemini when a key is configured, else None (offline only)."""
    if not settings.GEMINI_API_KEY:
        return None
    return GeminiProvider(settings.GEMINI_API_KEY, settings.GEMINI_MODEL, settings.LLM_TIMEOUT_SECONDS)


def weekdays_to_mask(names: Any) -> Optional[int]:
    """["monday", "Wed", ...] -> bitmask (Mon=1 ... Sun=64); unknown names are ignored."""
    if not isinstance(names, list):
        return None
    mask = 0
    for n in names:
        if isinstance(n, str):
            mask |= WEEKDAY_BITS.get(n.strip().lower()[:3], 0)
    return mask or None


def _date(value: Any) -> Tuple[Optional[date], bool]:
    """(date or None, ok). Missing is ok; a value that isn't YYYY-MM-DD is not."""
    if value in (None, ""):
        return None, True
    if not isinstance(value, str):
        return None, False
    try:
        return date.fromisoformat(value.strip()), True
    except ValueError:
        return None, False


def _duration(value: Any) -> Optional[int]:
    if isinstance(value, bool) or value in (None, ""):
        return None
    try:
        minutes = round(float(value))
    except (TypeError, ValueError):
        return None
    return min(1440, max(1, minutes))


def _category(value: Any) -> str:
    if isinstance(value, str):
        words = re.findall(r"[a-z0-9]+", value.lower())
        if words:
            return words[0][:50]
    return "general"


def _time_label(value: Any) -> Optional[str]:
    """"07:00" -> "7:00"; None when it isn't a time."""
    if not isinstance(value, str):
        return None
    m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", value)
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return None
    return f"{int(m.group(1))}:{m.group(2)}"


def build_drafts(raw: List[Any], today: date) -> Tuple[List[TaskCreate], List[str]]:
    """Clean up raw provider output into valid TaskCreate drafts, with warnings for what was dropped."""
    warnings: List[str] = []
    drafts: List[TaskCreate] = []
    limit = today + timedelta(days=MAX_DAYS_AHEAD)
    clamped = timed = False

    if len(raw) > MAX_DRAFTS:
        warnings.append(f"Only the first {MAX_DRAFTS} tasks were read.")
        raw = raw[:MAX_DRAFTS]

    for item in raw:
        title = item.get("title") if isinstance(item, dict) else None
        if not isinstance(title, str) or not title.strip():
            warnings.append(unreadable(item.get("_source_text") if isinstance(item, dict) else None))
            continue
        title = title.strip()[:255]
        title = title[:1].upper() + title[1:]  # "gym" -> "Gym", like the offline parser
        bad = unreadable(item.get("_source_text") or title)

        task_date, ok1 = _date(item.get("task_date"))
        due_date, ok2 = _date(item.get("due_date"))
        end_date, ok3 = _date(item.get("recurrence_end_date"))
        if not (ok1 and ok2 and ok3):
            warnings.append(bad)
            continue
        task_date = task_date or today
        dates = []
        for d in (task_date, due_date, end_date):
            if d is not None and d > limit:
                clamped = True
                d = limit
            dates.append(d)
        task_date, due_date, end_date = dates

        recurrence = item.get("recurrence") or "none"
        recurrence = recurrence.strip().lower() if isinstance(recurrence, str) else recurrence
        days = weekdays_to_mask(item.get("recurrence_days_list"))
        if recurrence == "none" and days:
            recurrence = "weekly"  # weekdays given: it repeats on them

        priority = item.get("priority") or "medium"
        priority = priority.strip().lower() if isinstance(priority, str) else priority

        description = None
        time_label = _time_label(item.get("time_of_day"))
        if time_label:
            description = f"at {time_label}"
            timed = True

        try:
            drafts.append(
                TaskCreate(
                    title=title,
                    description=description,
                    task_date=task_date,
                    due_date=due_date,
                    priority=priority,
                    category=_category(item.get("category")),
                    duration=_duration(item.get("duration")),
                    recurrence=recurrence,
                    recurrence_days=days,
                    recurrence_end_date=end_date if recurrence != "none" else None,
                )
            )
        except ValidationError:
            warnings.append(bad)

    if clamped:
        warnings.append(f"Dates more than a year away were brought in to {limit.isoformat()}.")
    if timed:
        warnings.append("TDO doesn’t keep times of day, so the time went into the description.")
    return drafts, warnings


def parse_text(
    text: str,
    today: date,
    timezone: str,
    llm: Optional[CaptureProvider] = None,
    use_llm: bool = True,
) -> CaptureResult:
    """Read text into drafts. llm defaults to make_llm_provider()."""
    weekday = WEEKDAY_NAMES[today.weekday()]
    provider = (llm or make_llm_provider()) if use_llm else None

    if provider is not None:
        try:
            raw = provider.parse(text, today, weekday, timezone)
            drafts, warnings = build_drafts(raw, today)
            # Never lose a task silently: name any part of the note the model left out.
            titles = [i["title"] for i in raw if isinstance(i, dict) and isinstance(i.get("title"), str)]
            missing = [unreadable(part) for part in missing_parts(text, titles, today)]
            # The model may have returned the part itself (with no title): warn once.
            warnings[:0] = [w for w in dict.fromkeys(missing) if w not in warnings]
            return CaptureResult(drafts=drafts, warnings=warnings, source="llm")
        except ProviderError as exc:
            reason, status, detail = exc.reason, exc.status_code, exc.detail
            fallback_warning = FALLBACK_WARNINGS.get(exc.reason, FALLBACK_WARNINGS["http_error"])
        except Exception as exc:  # never let the LLM path break capture
            reason, status, detail = "error", None, type(exc).__name__
            fallback_warning = FALLBACK_WARNINGS["http_error"]
        # One line with what's needed to debug it; never the key or the user's text.
        logger.warning(
            "capture: AI reading failed, using the offline parser: reason=%s status=%s model=%s detail=%s",
            reason,
            status if status is not None else "-",
            getattr(provider, "model", "-"),
            detail or "-",
        )
    else:
        fallback_warning = None

    drafts, warnings = build_drafts(FallbackProvider().parse(text, today, weekday, timezone), today)
    if fallback_warning:
        warnings.insert(0, fallback_warning)
    return CaptureResult(drafts=drafts, warnings=warnings, source="fallback")
