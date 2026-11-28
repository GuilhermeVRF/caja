"""User profile and nutrition targets."""

from fastapi import APIRouter

from app import seed
from app.models import Menu, Profile
from app.schemas import ProfileIn, ProfileOut
from app.security import CurrentProfile, CurrentUser, DbSession
from app.services import get_menu, profile_targets

router = APIRouter(prefix="/api/profile", tags=["profile"])


@router.get("", response_model=ProfileOut)
def read_profile(profile: CurrentProfile) -> ProfileOut:
    return _to_out(profile)


@router.put("", response_model=ProfileOut)
def upsert_profile(payload: ProfileIn, user: CurrentUser, db: DbSession) -> ProfileOut:
    """Create or update the profile; the first save also creates a starter menu."""
    profile = db.get(Profile, user.id)
    if profile is None:
        profile = Profile(user_id=user.id, **payload.model_dump())
        db.add(profile)
    else:
        for field, value in payload.model_dump().items():
            setattr(profile, field, value)
    db.flush()
    if get_menu(db, user.id, "active") is None:
        menu = Menu(user_id=user.id, status="active", created_by="template", note="Cardápio inicial do Cajá")
        seed.apply_template(menu)
        db.add(menu)
    db.commit()
    return _to_out(profile)


def _to_out(profile: Profile) -> ProfileOut:
    data = ProfileIn.model_validate(profile, from_attributes=True).model_dump()
    return ProfileOut(**data, targets=profile_targets(profile))
