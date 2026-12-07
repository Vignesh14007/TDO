"""Natural-language capture: turn a typed note into task drafts. Saves nothing."""
from datetime import datetime

from fastapi import APIRouter, Depends, Request

from app.api.deps import get_current_user, get_user_now, get_user_timezone
from app.core.limiter import get_user_or_ip, limiter
from app.models.user import User
from app.core.config import settings
from app.schemas.capture import CaptureIn, CaptureOut, CaptureStatusOut
from app.services.capture.service import parse_text

router = APIRouter()


@router.get("/status", response_model=CaptureStatusOut)
def capture_status(current_user: User = Depends(get_current_user)):
    """Is a Gemini key configured, and which model is used? For checking a deployment."""
    return CaptureStatusOut(ai_configured=bool(settings.GEMINI_API_KEY), model=settings.GEMINI_MODEL)


@router.post("/parse", response_model=CaptureOut)
@limiter.limit("10/minute", key_func=get_user_or_ip)
def parse_capture(
    request: Request,
    body: CaptureIn,
    current_user: User = Depends(get_current_user),
    now: datetime = Depends(get_user_now),
    timezone: str = Depends(get_user_timezone),
):
    """Read the note into drafts for the user to review; they are created with POST /tasks."""
    result = parse_text(body.text, now.date(), timezone)
    return CaptureOut(drafts=result.drafts, warnings=result.warnings, source=result.source)
