"""Rule-based capture: no network, deterministic, good enough for simple notes.

Returns raw dicts in the same shape as the LLM provider, so both go through the same
post-processing. Each part of the note (split on commas, semicolons, "and", new lines)
becomes one task; recognised words (dates, weekdays, priority, duration, time) are
taken out of the title.
"""
import re
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
WEEKDAY_RE = r"(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?"
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
MONTH_RE = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
ORD = r"(?:st|nd|rd|th)?"
DATE_RE = (
    rf"(\d{{4}}-\d{{2}}-\d{{2}}|\d{{1,2}}{ORD}\s+{MONTH_RE}|{MONTH_RE}\s+\d{{1,2}}{ORD}|\d{{1,2}}/\d{{1,2}}(?:/\d{{2,4}})?)"
)

SPLIT_RE = re.compile(r"\s*(?:[,;\n]|\band\b)\s*", re.IGNORECASE)
CONNECTORS = {"every", "each", "on", "by", "at", "for", "from", "starting", "priority", "due", "the", "a", "-"}

CATEGORY_WORDS = {
    "fitness": ["gym", "run", "running", "workout", "yoga", "walk", "exercise", "swim", "cycle"],
    "study": ["read", "study", "assignment", "exam", "homework", "revise", "course", "lecture", "notes", "chapter"],
    "work": ["meeting", "email", "report", "client", "project", "deploy", "review", "standup"],
    "home": ["clean", "laundry", "cook", "groceries", "dishes"],
}


def _weekday_index(word: str) -> int:
    return ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].index(word.lower()[:3])


def _next_weekday(today: date, index: int) -> date:
    """The next such weekday, today included."""
    return today + timedelta(days=(index - today.weekday()) % 7)


def parse_date(text: str, today: date) -> Optional[date]:
    """ISO, "31 jan", "jan 31", "31/1" (day first), "31/1/27". No year: the next time it comes round."""
    t = text.strip().lower()
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", t):
            return date.fromisoformat(t)
        m = re.fullmatch(rf"(\d{{1,2}}){ORD}\s+{MONTH_RE}", t)
        if m:
            day, month, year = int(m.group(1)), MONTHS.index(m.group(2)[:3]) + 1, None
        else:
            m = re.fullmatch(rf"{MONTH_RE}\s+(\d{{1,2}}){ORD}", t)
            if m:
                day, month, year = int(m.group(2)), MONTHS.index(m.group(1)[:3]) + 1, None
            else:
                m = re.fullmatch(r"(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?", t)
                if not m:
                    return None
                day, month = int(m.group(1)), int(m.group(2))
                year = int(m.group(3)) if m.group(3) else None
                if year is not None and year < 100:
                    year += 2000
        if year is None:
            candidate = date(today.year, month, day)
            return candidate if candidate >= today else date(today.year + 1, month, day)
        return date(year, month, day)
    except ValueError:
        return None


class _Segment:
    """A part of the note; matched spans are blanked out so the rest becomes the title."""

    def __init__(self, text: str):
        self.text = text
        self.work = text

    def take(self, pattern: str) -> Optional[re.Match]:
        m = re.search(pattern, self.work, re.IGNORECASE)
        if m:
            self.work = self.work[: m.start()] + " " * (m.end() - m.start()) + self.work[m.end() :]
        return m

    def take_all(self, pattern: str) -> List[re.Match]:
        found = []
        while True:
            m = self.take(pattern)
            if not m:
                return found
            found.append(m)

    def title(self) -> str:
        words = self.work.split()
        while words and words[0].lower().strip(".:") in CONNECTORS:
            words.pop(0)
        while words and words[-1].lower().strip(".:") in CONNECTORS:
            words.pop()
        title = " ".join(words).strip(" .:-")
        if not re.search(r"[^\W_]", title):
            return ""  # no letter or digit ("???", "--"): nothing to call the task
        return title[:1].upper() + title[1:]


def _parse_duration(seg: _Segment) -> Optional[int]:
    # "2h", "1.5 hours", "1h30m", "1h 30 min" ("\b" fails between "h" and "30", hence the lookahead)
    m = seg.take(r"\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?=\b|\d)(?:\s*(\d+)\s*(?:m|min|mins|minutes?)\b)?")
    if m:
        return round(float(m.group(1)) * 60) + (int(m.group(2)) if m.group(2) else 0)
    m = seg.take(r"\b(\d+)\s*(?:m|min|mins|minute|minutes)\b")
    return int(m.group(1)) if m else None


def _parse_time(seg: _Segment) -> Optional[str]:
    m = seg.take(r"\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b")
    if m:
        hour, minute = int(m.group(1)) % 12, int(m.group(2) or 0)
        if m.group(3).lower() == "pm":
            hour += 12
    else:
        m = seg.take(r"\bat\s+(\d{1,2}):(\d{2})\b")
        if not m:
            return None
        hour, minute = int(m.group(1)), int(m.group(2))
    if hour > 23 or minute > 59:
        return None
    return f"{hour:02d}:{minute:02d}"


def _parse_priority(seg: _Segment) -> Optional[str]:
    """"high", "high priority", "priority: high", "urgent"; None when not stated."""
    m = seg.take(r"\bpriority\s*[:=]?\s*(high|medium|low)\b") or seg.take(r"\b(high|medium|low)(?:\s+priority)?\b")
    if m:
        return m.group(1).lower()
    if seg.take(r"\b(urgent|important|asap)\b"):
        return "high"
    return None


def _parse_recurrence(seg: _Segment, today: date) -> Tuple[str, List[str], Optional[date]]:
    """(recurrence, weekday names, a single day when one weekday name means a date)."""
    if seg.take(r"\b(daily|every\s*day|everyday)\b"):
        return "daily", [], None
    if seg.take(r"\bweekdays\b"):
        return "weekly", WEEKDAYS[:5], None
    if seg.take(r"\bweekends\b"):
        return "weekly", WEEKDAYS[5:], None

    every = seg.take(r"\b(?:every|each)\b")
    weekly = seg.take(r"\bweekly\b")
    found = seg.take_all(rf"\b{WEEKDAY_RE}\b")
    plural = any(m.group(0).lower().endswith("s") and m.group(0).lower() not in ("tues", "thurs") for m in found)
    days = sorted({_weekday_index(m.group(1)) for m in found})

    if days and (every or weekly or plural or len(days) > 1):
        return "weekly", [WEEKDAYS[i] for i in days], None
    if weekly:
        return "weekly", [WEEKDAYS[today.weekday()]], None
    if len(days) == 1:
        return "none", [], _next_weekday(today, days[0])
    return "none", [], None


def _parse_day(seg: _Segment, today: date) -> Optional[date]:
    if seg.take(r"\btoday\b"):
        return today
    if seg.take(r"\b(tomorrow|tmrw|tmr)\b"):
        return today + timedelta(days=1)
    if seg.take(r"\bnext\s+week\b"):
        return today + timedelta(days=7 - today.weekday())
    m = seg.take(rf"\b(?:on\s+|by\s+)?{DATE_RE}")
    if m:
        return parse_date(m.group(1), today)
    return None


def _category(title: str) -> str:
    words = set(re.findall(r"[a-z]+", title.lower()))
    for category, keys in CATEGORY_WORDS.items():
        if words & set(keys):
            return category
    return "general"


def parse_segment(text: str, today: date) -> Dict[str, Any]:
    """One part of the note as a raw draft. "title" is "" when nothing but details was found;
    "_found" names the details that were stated, "_source_text" keeps the part as typed."""
    seg = _Segment(text)
    end = seg.take(rf"\b(?:till|until|untill|thru|through)\s+{DATE_RE}")
    end_date = parse_date(end.group(1), today) if end else None
    time_of_day = _parse_time(seg)
    duration = _parse_duration(seg)
    priority = _parse_priority(seg)
    recurrence, days, weekday_date = _parse_recurrence(seg, today)
    day = _parse_day(seg, today) or weekday_date

    title = seg.title()
    item = {
        "title": title,
        "task_date": (day or today).isoformat(),
        "priority": priority or "medium",
        "category": _category(title),
        "duration": duration,
        "recurrence": recurrence,
        "recurrence_days_list": days or None,
        "recurrence_end_date": end_date.isoformat() if end_date and recurrence != "none" else None,
        "time_of_day": time_of_day,
        "_source_text": text,
    }
    stated = {
        "task_date": day is not None,
        "priority": priority is not None,
        "duration": duration is not None,
        "recurrence": recurrence != "none",
        "recurrence_days_list": bool(days),
        "recurrence_end_date": item["recurrence_end_date"] is not None,
        "time_of_day": time_of_day is not None,
    }
    item["_found"] = [k for k, v in stated.items() if v]
    return item


class FallbackProvider:
    """Offline parser with the CaptureProvider interface."""

    def parse(self, text: str, today: date, weekday: str = "", timezone: str = "") -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for part in SPLIT_RE.split(text):
            part = part.strip()
            if not part:
                continue
            parsed = parse_segment(part, today)
            found = parsed.pop("_found")
            if not parsed["title"] and found and items and items[-1]["title"]:
                # Only details ("..., high, 2h"): they belong to the task before.
                items[-1].update({k: parsed[k] for k in found})
                continue
            # A part with no title is kept as is, so post-processing reports it by name.
            items.append(parsed)
        return items
