from datetime import date, datetime
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db  # re-exported for route modules
from app.models.user import User
from app.schemas.token import TokenPayload

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/auth/login",
    auto_error=True
)


def get_current_user(
    db: Session = Depends(get_db),
    token: str = Depends(oauth2_scheme)
) -> User:
    """Dependency to validate JWT and authenticate current user."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM]
        )
        user_id_str: Optional[str] = payload.get("sub")
        if user_id_str is None:
            raise credentials_exception
        user_id = int(user_id_str)
    except (jwt.PyJWTError, ValueError):
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise credentials_exception
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive user"
        )
    return user


def resolve_timezone(x_timezone: Optional[str]) -> ZoneInfo:
    """The client's timezone (X-Timezone header), defaulting to Asia/Kolkata."""
    try:
        return ZoneInfo(x_timezone) if x_timezone else ZoneInfo("Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Asia/Kolkata")


def get_user_timezone(x_timezone: Optional[str] = Header(None)) -> str:
    """IANA name of the client's timezone, e.g. "Asia/Kolkata"."""
    return resolve_timezone(x_timezone).key


def get_user_now(x_timezone: Optional[str] = Header(None)) -> datetime:
    """Return the current aware datetime in the client's timezone (X-Timezone header), defaulting to Asia/Kolkata."""
    return datetime.now(resolve_timezone(x_timezone))


def get_user_today(x_timezone: Optional[str] = Header(None)) -> date:
    """Return today's date in the client's timezone (see get_user_now)."""
    return get_user_now(x_timezone).date()
