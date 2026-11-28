"""Password hashing, session tokens and the current-user dependency."""

from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Cookie, Depends, HTTPException, Response, status
from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import Profile, User

SESSION_COOKIE = "caja_session"
JWT_ALGORITHM = "HS256"

password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return password_hash.verify(password, hashed)


def set_session_cookie(response: Response, user_id: int) -> None:
    """Issue a signed session token as an httpOnly cookie."""
    settings = get_settings()
    expires = datetime.now(UTC) + timedelta(days=settings.jwt_expiration_days)
    token = jwt.encode({"sub": str(user_id), "exp": expires}, settings.jwt_secret, algorithm=JWT_ALGORITHM)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.jwt_expiration_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/")


def get_current_user(
    db: Annotated[Session, Depends(get_db)],
    caja_session: Annotated[str | None, Cookie()] = None,
) -> User:
    """Resolve the logged-in user from the session cookie.

    Raises:
        HTTPException: 401 when the cookie is missing, invalid or expired.
    """
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão inválida. Entre novamente.")
    if not caja_session:
        raise unauthorized
    try:
        payload = jwt.decode(caja_session, get_settings().jwt_secret, algorithms=[JWT_ALGORITHM])
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise unauthorized from None
    user = db.get(User, user_id)
    if user is None:
        raise unauthorized
    return user


def get_current_profile(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Profile:
    """Return the user's profile, or 409 when onboarding is not finished."""
    profile = db.get(Profile, user.id)
    if profile is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Complete seu perfil primeiro.")
    return profile


CurrentUser = Annotated[User, Depends(get_current_user)]
CurrentProfile = Annotated[Profile, Depends(get_current_profile)]
DbSession = Annotated[Session, Depends(get_db)]
