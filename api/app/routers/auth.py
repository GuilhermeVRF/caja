"""Registration, login and logout."""

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import func, select

from app.models import Profile, User
from app.schemas import Credentials, UserOut
from app.security import CurrentUser, DbSession, clear_session_cookie, hash_password, set_session_cookie, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(credentials: Credentials, response: Response, db: DbSession) -> UserOut:
    """Create an account and start a session."""
    email = credentials.email.lower()
    if db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe uma conta com esse e-mail.")
    user = User(email=email, password_hash=hash_password(credentials.password))
    db.add(user)
    db.commit()
    set_session_cookie(response, user.id)
    return UserOut(id=user.id, email=user.email, has_profile=False)


@router.post("/login", response_model=UserOut)
def login(credentials: Credentials, response: Response, db: DbSession) -> UserOut:
    """Start a session for valid credentials."""
    user = db.scalars(select(User).where(func.lower(User.email) == credentials.email.lower())).first()
    if user is None or not verify_password(credentials.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "E-mail ou senha incorretos.")
    set_session_cookie(response, user.id)
    return UserOut(id=user.id, email=user.email, has_profile=db.get(Profile, user.id) is not None)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response) -> None:
    clear_session_cookie(response)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser, db: DbSession) -> UserOut:
    return UserOut(id=user.id, email=user.email, has_profile=db.get(Profile, user.id) is not None)
