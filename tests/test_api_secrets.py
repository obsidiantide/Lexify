"""The web API and the bot webhook must fail closed on a missing or public secret.

An HS256 token is only as trustworthy as its key: with the old default
``supersecretkeyforjwt`` (or the ``.env.example`` placeholder) anyone could
sign a token for any user id. Likewise ``/webhook`` without Telegram's secret
token header would run any Update a stranger POSTs.
"""

import asyncio
import importlib
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import auth as auth_module
from app.api import users as users_module
from app.api.deps import get_db
from app.api.security import (
    ALGORITHM,
    MIN_JWT_SECRET_LENGTH,
    JwtSecretNotConfigured,
    create_access_token,
    jwt_secret_problem,
    webhook_rejection_status,
)
from app.config import settings
from app.database.models import Base, User

STRONG_SECRET = "s" * MIN_JWT_SECRET_LENGTH


def forge_token(secret: str, uid: int) -> str:
    """What an attacker who knows *secret* can mint without logging in."""
    now = int(time.time())
    payload = {"sub": str(uid), "uid": uid, "iat": now, "exp": now + 3600}
    return jwt.encode(payload, secret, algorithm=ALGORITHM)


# ─── jwt_secret_problem ──────────────────────────────────────────────────────


@pytest.mark.parametrize("secret", ["", None])
def test_missing_secret_is_rejected(secret):
    assert jwt_secret_problem(secret) == "JWT_SECRET is not set"


@pytest.mark.parametrize("secret", ["supersecretkeyforjwt", "change-me-in-production"])
def test_published_placeholders_are_rejected(secret):
    assert "placeholder" in jwt_secret_problem(secret)


def test_short_secret_is_rejected():
    assert "shorter than" in jwt_secret_problem("x" * (MIN_JWT_SECRET_LENGTH - 1))


def test_long_random_secret_is_accepted():
    assert jwt_secret_problem(STRONG_SECRET) is None


def test_no_token_is_issued_with_a_weak_secret(monkeypatch):
    monkeypatch.setattr(settings, "jwt_secret", "supersecretkeyforjwt")
    with pytest.raises(JwtSecretNotConfigured):
        create_access_token(1)


# ─── API routes ──────────────────────────────────────────────────────────────


@pytest.fixture
def api(monkeypatch):
    """Auth and users routers on an in-memory SQLite database."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    asyncio.run(create())

    async def override_get_db():
        async with factory() as session:
            yield session
            await session.commit()

    app = FastAPI()
    app.include_router(auth_module.router, prefix="/auth")
    app.include_router(users_module.router, prefix="/users")
    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(settings, "jwt_secret", STRONG_SECRET)

    def users():
        async def query():
            async with factory() as session:
                return (await session.execute(select(User))).scalars().all()

        return asyncio.run(query())

    def add_user(**fields):
        async def insert():
            async with factory() as session:
                user = User(**fields)
                session.add(user)
                await session.commit()
                return user.id

        return asyncio.run(insert())

    with TestClient(app) as client:
        client.users = users
        client.add_user = add_user
        yield client
    asyncio.run(engine.dispose())


def me(api, token):
    return api.get("/users/me", headers={"Authorization": f"Bearer {token}"})


def test_token_signed_with_the_server_secret_is_accepted(api):
    uid = api.add_user(email="a@example.com", display_name="A")
    response = me(api, create_access_token(uid))
    assert response.status_code == 200
    assert response.json()["id"] == uid


@pytest.mark.parametrize("placeholder", ["supersecretkeyforjwt", "change-me-in-production"])
def test_token_forged_with_a_placeholder_is_refused(api, monkeypatch, placeholder):
    uid = api.add_user(email="a@example.com", display_name="A")
    # The server still runs with the published value...
    monkeypatch.setattr(settings, "jwt_secret", placeholder)
    # ...so a token anyone can sign must not open the account.
    response = me(api, forge_token(placeholder, uid))
    assert response.status_code == 503


def test_token_forged_with_another_secret_is_unauthorised(api):
    uid = api.add_user(email="a@example.com", display_name="A")
    response = me(api, forge_token("supersecretkeyforjwt", uid))
    assert response.status_code == 401


def test_register_creates_no_account_without_a_secret(api, monkeypatch):
    monkeypatch.setattr(settings, "jwt_secret", "")
    response = api.post(
        "/auth/register", json={"email": "new@example.com", "password": "long-password-1"}
    )
    assert response.status_code == 503
    assert api.users() == []


def test_register_works_with_a_strong_secret(api):
    response = api.post(
        "/auth/register", json={"email": "new@example.com", "password": "long-password-1"}
    )
    assert response.status_code == 201
    assert me(api, response.json()["access_token"]).status_code == 200


def test_login_is_unavailable_with_a_weak_secret(api, monkeypatch):
    api.post("/auth/register", json={"email": "a@example.com", "password": "long-password-1"})
    monkeypatch.setattr(settings, "jwt_secret", "too-short")
    response = api.post(
        "/auth/login", json={"email": "a@example.com", "password": "long-password-1"}
    )
    assert response.status_code == 503


# ─── /webhook ────────────────────────────────────────────────────────────────


def test_polling_mode_refuses_every_webhook_request():
    assert webhook_rejection_status("s3cret", expected="s3cret", bot_mode="polling") == 404


@pytest.mark.parametrize("expected", [None, ""])
def test_webhook_mode_without_a_secret_refuses_requests(expected):
    assert webhook_rejection_status(None, expected=expected, bot_mode="webhook") == 401
    assert webhook_rejection_status("", expected=expected, bot_mode="webhook") == 401


@pytest.mark.parametrize("provided", [None, "", "wrong", "s3cre", "s3cret "])
def test_webhook_mode_refuses_a_wrong_secret(provided):
    assert webhook_rejection_status(provided, expected="s3cret", bot_mode="webhook") == 401


def test_webhook_mode_accepts_the_right_secret():
    assert webhook_rejection_status("s3cret", expected="s3cret", bot_mode="webhook") is None


@pytest.fixture
def bot(monkeypatch):
    """``app.main`` with a fake token and a recorder in place of the bot."""
    monkeypatch.setattr(settings, "telegram_bot_token", "123456:TEST-bot-token")
    main = importlib.import_module("app.main")
    processed = []

    class RecordingBot:
        bot = main.bot_app.bot

        async def process_update(self, update):
            processed.append(update)

    monkeypatch.setattr(main, "bot_app", RecordingBot())
    # No lifespan: the test must not reach Telegram, MySQL or Redis.
    client = TestClient(main.app)
    client.processed = processed
    return client


UPDATE = {
    "update_id": 1,
    "message": {
        "message_id": 1,
        "date": 0,
        "chat": {"id": 7, "type": "private"},
        "from": {"id": 7, "is_bot": False, "first_name": "Eve"},
        "text": "/start",
    },
}


def post_update(bot, secret=None):
    headers = {} if secret is None else {"X-Telegram-Bot-Api-Secret-Token": secret}
    return bot.post("/webhook", json=UPDATE, headers=headers)


def test_forged_update_in_polling_mode_is_not_processed(bot, monkeypatch):
    monkeypatch.setattr(settings, "bot_mode", "polling")
    monkeypatch.setattr(settings, "webhook_secret", None)
    assert post_update(bot).status_code == 404
    assert bot.processed == []


def test_update_without_the_secret_header_is_not_processed(bot, monkeypatch):
    monkeypatch.setattr(settings, "bot_mode", "webhook")
    monkeypatch.setattr(settings, "webhook_secret", "s3cret")
    assert post_update(bot).status_code == 401
    assert post_update(bot, "wrong").status_code == 401
    assert bot.processed == []


def test_update_from_telegram_is_processed(bot, monkeypatch):
    monkeypatch.setattr(settings, "bot_mode", "webhook")
    monkeypatch.setattr(settings, "webhook_secret", "s3cret")
    assert post_update(bot, "s3cret").status_code == 200
    [update] = bot.processed
    assert update.effective_user.id == 7
