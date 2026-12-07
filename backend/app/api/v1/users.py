from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.core.security import get_password_hash, verify_password
from app.models.user import User
from app.schemas.user import UserOut, UserUpdate

router = APIRouter()

MIN_DAY_WINDOW_MINUTES = 120


@router.get("/me", response_model=UserOut)
def read_user_me(current_user: User = Depends(get_current_user)):
    """Get the current authenticated user's profile."""
    return current_user


@router.put("/me", response_model=UserOut)
def update_user_me(
    user_in: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update profile details for current authenticated user."""
    # Sensitive changes (password, or a different email) require the current password
    email_changing = user_in.email is not None and user_in.email.lower() != current_user.email
    if user_in.password is not None or email_changing:
        if not user_in.current_password:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current password is required to change email or password.",
            )
        if not verify_password(user_in.current_password, current_user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current password is incorrect.",
            )

    # If email change requested, verify it is not already taken
    if user_in.email and user_in.email.lower() != current_user.email:
        existing = db.query(User).filter(User.email == user_in.email.lower()).first()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This email address is already in use by another account.",
            )
        current_user.email = user_in.email.lower()

    # Day window: validated on the merged (existing + new) values
    window = user_in.model_dump(include={"day_start_minute", "day_end_minute"}, exclude_unset=True)
    if window:
        if any(v is None for v in window.values()):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Day start and end cannot be null.",
            )
        start = window.get("day_start_minute", current_user.day_start_minute)
        end = window.get("day_end_minute", current_user.day_end_minute)
        if not (0 <= start < end <= 1440):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="The day must start before it ends, between 00:00 and 24:00.",
            )
        if end - start < MIN_DAY_WINDOW_MINUTES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="The day must be at least 2 hours long.",
            )
        current_user.day_start_minute = start
        current_user.day_end_minute = end

    if user_in.name is not None:
        current_user.name = user_in.name.strip()

    if user_in.password is not None:
        current_user.hashed_password = get_password_hash(user_in.password)

    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return current_user
