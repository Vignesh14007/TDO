"""Pure recurrence rules: which dates a task occurs on. No database access.

Works on anything with task_date, recurrence, recurrence_days and
recurrence_end_date attributes (a Task row or a schema object).
"""
from datetime import date, timedelta
from typing import List, Optional

# Weekday bitmask used by recurrence_days: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64.
WEEKDAY_BITS = tuple(1 << i for i in range(7))  # index = date.weekday()
ALL_WEEKDAYS = 127


def _in_range(task, d: date) -> bool:
    if d < task.task_date:
        return False
    end = getattr(task, "recurrence_end_date", None)
    return end is None or d <= end


def occurs_on(task, d: date) -> bool:
    """True if the task has an occurrence on date d."""
    recurrence = getattr(task, "recurrence", None) or "none"
    if recurrence == "none":
        return d == task.task_date
    if not _in_range(task, d):
        return False
    if recurrence == "daily":
        return True
    if recurrence == "weekly":
        days = getattr(task, "recurrence_days", None) or 0
        return bool(days & WEEKDAY_BITS[d.weekday()])
    return False


def next_occurrence(task, start: date) -> Optional[date]:
    """First occurrence on or after start, or None when there is none left."""
    first = max(start, task.task_date)
    end = getattr(task, "recurrence_end_date", None)
    if end is not None and first > end:
        return None
    # Any weekday pattern repeats within 7 days.
    for i in range(7):
        d = first + timedelta(days=i)
        if end is not None and d > end:
            return None
        if occurs_on(task, d):
            return d
    return None


def occurrences_between(task, start: date, end: date) -> List[date]:
    """Occurrence dates in [start, end], both inclusive, in ascending order."""
    first = max(start, task.task_date)
    last = end
    series_end = getattr(task, "recurrence_end_date", None)
    if series_end is not None and series_end < last:
        last = series_end
    if first > last:
        return []
    return [first + timedelta(days=i) for i in range((last - first).days + 1) if occurs_on(task, first + timedelta(days=i))]
