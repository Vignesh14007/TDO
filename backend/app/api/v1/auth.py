from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user
from app.core.limiter import limiter
from app.core.security import verify_password, get_password_hash, create_access_token
from app.models.user import User
from app.schemas.user import UserCreate, UserLogin, UserAuthResponse, UserOut
from app.schemas.token import Token

router = APIRouter()


@router.post("/register", response_model=UserAuthResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
def register(request: Request, user_in: UserCreate, db: Session = Depends(get_db)):
    """Register a new user."""
    # Check for existing email
    existing_user = db.query(User).filter(User.email == user_in.email.lower()).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists.",
        )

    # Create new user
    db_user = User(
        email=user_in.email.lower(),
        name=user_in.name.strip(),
        hashed_password=get_password_hash(user_in.password),
        is_active=True,
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)

    # Generate access token
    access_token = create_access_token(subject=db_user.id)
    return UserAuthResponse(
        user=UserOut.model_validate(db_user),
        token=Token(access_token=access_token, token_type="bearer"),
    )


def _authenticate(db: Session, email: str, password: str) -> User:
    """The active user with these credentials; 401 if they are wrong, 403 if the account is disabled."""
    user = db.query(User).filter(User.email == email.lower()).first()
    if not user or not verify_password(password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is disabled.",
        )
    return user


@router.post("/login", response_model=UserAuthResponse)
@limiter.limit("5/minute")
def login(request: Request, login_data: UserLogin, db: Session = Depends(get_db)):
    """Authenticate a user and return access token."""
    user = _authenticate(db, login_data.email, login_data.password)
    access_token = create_access_token(subject=user.id)
    return UserAuthResponse(
        user=UserOut.model_validate(user),
        token=Token(access_token=access_token, token_type="bearer"),
    )


@router.post("/token", response_model=Token)
@limiter.limit("5/minute")
def login_for_access_token(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    """OAuth2 password flow (form data, username = email), used by the /docs "Authorize" button."""
    user = _authenticate(db, form_data.username, form_data.password)
    return Token(access_token=create_access_token(subject=user.id), token_type="bearer")


@router.post("/logout")
def logout(current_user: User = Depends(get_current_user)):
    """Logout endpoint. Confirms authentication and advises client to discard token."""
    return {"message": "Successfully logged out."}
