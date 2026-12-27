import hashlib
import hmac
import json
import logging
import time
from urllib.parse import parse_qsl

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db, require_jwt_secret
from app.api.schemas import (
    LoginRequest,
    RegisterRequest,
    TelegramAuthData,
    Token,
    UserResponse,
)
from app.api.security import create_access_token, hash_password, verify_password
from app.config import settings
from app.database.models import User
from app.services.activity_service import activity_service

logger = logging.getLogger(__name__)

router = APIRouter()

# Routes that hand out a token check the secret before touching the database,
# so a misconfigured server answers 503 without creating half an account.
_issues_token = [Depends(require_jwt_secret)]


# Telegram stamps initData with the time the Mini App was opened. A device
# clock a little ahead of ours is fine; one far ahead is not a real launch.
INIT_DATA_CLOCK_SKEW_SECONDS = 60


def validate_init_data(
    init_data: str,
    bot_token: str,
    *,
    max_age_seconds: int = 86400,
    now: float | None = None,
) -> dict | None:
    """Validate data received from a Telegram Web App (Mini App).

    Returns the Telegram user (a dict with an integer ``id``) only when the
    data is signed with *bot_token* and its ``auth_date`` is at most
    *max_age_seconds* old; otherwise ``None``. See
    https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
    """
    # With an empty token the signing key is a public constant, so anyone
    # could sign initData for any Telegram id.
    if not bot_token:
        return None
    if not init_data or not isinstance(init_data, str):
        return None
    try:
        parsed_data = dict(parse_qsl(init_data))
        if "hash" not in parsed_data:
            return None

        hash_val = parsed_data.pop("hash")
        data_check_string = "\n".join(
            f"{k}={v}" for k, v in sorted(parsed_data.items())
        )

        secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
        calculated_hash = hmac.new(
            secret_key, data_check_string.encode(), hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(calculated_hash, hash_val):
            return None

        # A valid signature never expires, so freshness is what stops a
        # copied initData from working as a login forever.
        auth_date = parsed_data.get("auth_date", "")
        if not auth_date.isdigit():
            return None
        age = (time.time() if now is None else now) - int(auth_date)
        if age > max_age_seconds or age < -INIT_DATA_CLOCK_SKEW_SECONDS:
            return None

        user = json.loads(parsed_data.get("user", "{}"))
        if not isinstance(user, dict):
            return None
        user_id = user.get("id")
        if type(user_id) is not int or user_id <= 0:
            return None
        return user
    except Exception:
        return None


def telegram_user_from(init_data: str) -> dict:
    """The Telegram user behind *init_data*, or the HTTP error to answer with."""
    if not settings.telegram_bot_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Telegram sign-in is not configured on this server",
        )
    user_data = validate_init_data(
        init_data,
        settings.telegram_bot_token,
        max_age_seconds=settings.telegram_init_data_max_age_seconds,
    )
    if user_data is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Telegram data",
        )
    return user_data


def serialize_user(user: User) -> dict:
    """Shape a User row for :class:`UserResponse`."""
    return {
        "id": user.id,
        "telegram_id": user.telegram_id,
        "email": user.email,
        "display_name": user.display_name,
        "name": user.name,
        "language": user.language,
        "ui_language": user.ui_language,
        "learning_language": user.learning_language,
        "daily_goal": user.daily_goal,
        # The stored counter only changes on activity, so after a missed day
        # it still holds the old run; report the streak as of today instead.
        "streak_days": activity_service.current_streak(user),
        "created_at": user.created_at,
    }


@router.post(
    "/register",
    response_model=Token,
    status_code=status.HTTP_201_CREATED,
    dependencies=_issues_token,
)
async def register(data: RegisterRequest, db: AsyncSession = Depends(get_db)):
    """Create a new web account and return an access token."""
    existing = await db.execute(select(User).where(User.email == data.email))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    user = User(
        email=data.email,
        password_hash=hash_password(data.password),
        display_name=data.display_name or data.email.split("@")[0],
        language=data.language,
        learning_language=data.learning_language,
        ui_language=data.ui_language,
    )
    db.add(user)
    await db.flush()
    logger.info("Registered web user id=%d email=%s", user.id, user.email)

    return Token(access_token=create_access_token(user.id))


@router.post("/login", response_model=Token, dependencies=_issues_token)
async def login(data: LoginRequest, db: AsyncSession = Depends(get_db)):
    """Authenticate with email and password."""
    result = await db.execute(select(User).where(User.email == data.email))
    user = result.scalar_one_or_none()

    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
        )

    return Token(access_token=create_access_token(user.id))


@router.post("/telegram", response_model=Token, dependencies=_issues_token)
async def telegram_login(data: TelegramAuthData, db: AsyncSession = Depends(get_db)):
    """Authenticate via Telegram Mini App ``initData``.

    Existing bot users land straight in their account with all their words.
    """
    user_data = telegram_user_from(data.initData)
    telegram_id = user_data["id"]
    result = await db.execute(select(User).where(User.telegram_id == telegram_id))
    user = result.scalar_one_or_none()

    if user is None:
        user = User(
            telegram_id=telegram_id,
            display_name=user_data.get("first_name") or None,
        )
        db.add(user)
        await db.flush()
    elif not user.display_name and user_data.get("first_name"):
        user.display_name = user_data["first_name"]

    return Token(access_token=create_access_token(user.id))


@router.post("/link-telegram", response_model=UserResponse)
async def link_telegram(
    data: TelegramAuthData,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Attach a Telegram account to the signed-in web account, so words added
    from the bot and from the website land in the same library."""
    user_data = telegram_user_from(data.initData)
    telegram_id = user_data["id"]
    if current_user.telegram_id == telegram_id:
        return serialize_user(current_user)

    result = await db.execute(select(User).where(User.telegram_id == telegram_id))
    other = result.scalar_one_or_none()
    if other is not None and other.id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This Telegram account is already linked to another Lexify profile",
        )

    current_user.telegram_id = telegram_id
    await db.flush()
    return serialize_user(current_user)
