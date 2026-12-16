"""Telegram Mini App sign-in: ``initData`` must be signed by our bot and fresh.

The signing helper below follows Telegram's documented algorithm
(https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app),
so these tests check the server against the real format, not against itself.
"""

import asyncio
import hashlib
import hmac
import json
from urllib.parse import urlencode

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import auth as auth_module
from app.api.auth import validate_init_data
from app.api.deps import get_db
from app.api.security import create_access_token
from app.database.models import Base, User

BOT_TOKEN = "123456:TEST-bot-token"
NOW = 1_800_000_000  # a fixed "current" Unix time
DAY = 24 * 60 * 60


def sign(fields: dict, bot_token: str = BOT_TOKEN) -> str:
    """Build an ``initData`` query string the way Telegram signs it."""
    check_string = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    digest = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode({**fields, "hash": digest})


def init_data(
    user: object = None,
    auth_date: object = NOW,
    bot_token: str = BOT_TOKEN,
    **extra,
) -> str:
    fields = {"query_id": "AAE1", **extra}
    if auth_date is not None:
        fields["auth_date"] = str(auth_date)
    if user is None:
        user = {"id": 42, "first_name": "Aysel"}
    fields["user"] = json.dumps(user, separators=(",", ":"))
    return sign(fields, bot_token)


# ─── validate_init_data ──────────────────────────────────────────────────────


def test_accepts_fresh_data_signed_by_our_bot():
    user = validate_init_data(init_data(), BOT_TOKEN, now=NOW)
    assert user == {"id": 42, "first_name": "Aysel"}


def test_rejects_data_signed_by_another_bot():
    data = init_data(bot_token="999:other-bot")
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is None


def test_rejects_tampered_user():
    data = init_data().replace("%22id%22%3A42", "%22id%22%3A43")
    assert "43" in data  # the edit really happened
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is None


def test_rejects_everything_when_no_bot_token_is_configured():
    # Without a token the HMAC key is a public constant, so anyone could sign
    # initData for any Telegram id. `python -m app.web` runs without a token.
    forged = init_data(bot_token="")
    assert validate_init_data(forged, "", now=NOW) is None


@pytest.mark.parametrize(
    "age",
    [0, 60, DAY - 1, DAY, -30],  # -30: device clock a little ahead of ours
)
def test_accepts_auth_date_within_max_age(age):
    data = init_data(auth_date=NOW - age)
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is not None


@pytest.mark.parametrize("age", [DAY + 1, 30 * DAY, -3600])
def test_rejects_stale_or_future_auth_date(age):
    # A copied initData must not work as a login forever.
    data = init_data(auth_date=NOW - age)
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is None


def test_max_age_is_configurable():
    data = init_data(auth_date=NOW - 600)
    assert validate_init_data(data, BOT_TOKEN, max_age_seconds=900, now=NOW) is not None
    assert validate_init_data(data, BOT_TOKEN, max_age_seconds=300, now=NOW) is None


@pytest.mark.parametrize("auth_date", [None, "", "yesterday", "1.5e9", "-5"])
def test_rejects_missing_or_malformed_auth_date(auth_date):
    data = init_data(auth_date=auth_date)
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is None


@pytest.mark.parametrize(
    "user",
    [
        {},
        {"first_name": "No id"},
        {"id": "42"},
        {"id": True},
        {"id": 0},
        [42],
        42,
        "id",
    ],
)
def test_rejects_signed_data_without_a_valid_user(user):
    # Signed by us, but not something we can turn into an account.
    data = init_data(user=user)
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is None


@pytest.mark.parametrize("raw", ["", "hash=", "user=%7B%7D", "%%%", None, 42])
def test_rejects_garbage(raw):
    assert validate_init_data(raw, BOT_TOKEN, now=NOW) is None


def test_extra_fields_are_part_of_the_signature():
    data = init_data(start_param="ref_7")
    assert validate_init_data(data, BOT_TOKEN, now=NOW) is not None
    assert validate_init_data(data.replace("ref_7", "ref_8"), BOT_TOKEN, now=NOW) is None


# ─── /auth/telegram and /auth/link-telegram ──────────────────────────────────


@pytest.fixture
def api(monkeypatch):
    """The auth router on an in-memory SQLite database, with a fixed clock."""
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
    app.dependency_overrides[get_db] = override_get_db

    monkeypatch.setattr(auth_module.settings, "telegram_bot_token", BOT_TOKEN)
    monkeypatch.setattr(auth_module.time, "time", lambda: NOW + 0.25)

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


def test_telegram_login_creates_an_account(api):
    response = api.post("/auth/telegram", json={"initData": init_data()})
    assert response.status_code == 200
    assert response.json()["access_token"]
    [user] = api.users()
    assert (user.telegram_id, user.display_name) == (42, "Aysel")


def test_telegram_login_rejects_stale_init_data(api):
    response = api.post("/auth/telegram", json={"initData": init_data(auth_date=NOW - 2 * DAY)})
    assert response.status_code == 401
    assert api.users() == []


def test_telegram_login_is_unavailable_without_a_bot_token(api, monkeypatch):
    monkeypatch.setattr(auth_module.settings, "telegram_bot_token", "")
    forged = init_data(bot_token="")
    response = api.post("/auth/telegram", json={"initData": forged})
    assert response.status_code == 503
    assert api.users() == []


def test_link_telegram_attaches_the_account(api):
    uid = api.add_user(email="a@example.com", display_name="A")
    response = api.post(
        "/auth/link-telegram",
        json={"initData": init_data()},
        headers={"Authorization": f"Bearer {create_access_token(uid)}"},
    )
    assert response.status_code == 200
    assert response.json()["telegram_id"] == 42


def test_link_telegram_rejects_forged_data_without_a_bot_token(api, monkeypatch):
    uid = api.add_user(email="a@example.com", display_name="A")
    monkeypatch.setattr(auth_module.settings, "telegram_bot_token", "")
    response = api.post(
        "/auth/link-telegram",
        json={"initData": init_data(bot_token="")},
        headers={"Authorization": f"Bearer {create_access_token(uid)}"},
    )
    assert response.status_code == 503
    [user] = api.users()
    assert user.telegram_id is None
