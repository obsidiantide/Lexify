"""Every API response agrees on the study streak and on today's activity."""

import asyncio
import datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import auth as auth_module
from app.api import users as users_module
from app.api.deps import get_db
from app.api.security import create_access_token
from app.database.models import Base, User
from app.services import activity_service as activity_module

TODAY = datetime.date(2026, 3, 4)


@pytest.fixture
def api(monkeypatch):
    """Auth and users routers on an in-memory SQLite database, with a fixed today."""
    monkeypatch.setattr(activity_module, "today", lambda: TODAY)
    monkeypatch.setattr(users_module, "today", lambda: TODAY)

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

    def add_user(**fields):
        async def insert():
            async with factory() as session:
                user = User(**fields)
                session.add(user)
                await session.commit()
                return user.id

        return asyncio.run(insert())

    with TestClient(app) as client:
        client.add_user = add_user
        client.factory = factory
        yield client
    asyncio.run(engine.dispose())


def get(api, path, uid):
    response = api.get(path, headers={"Authorization": f"Bearer {create_access_token(uid)}"})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize(
    ("last_active", "expected"),
    [
        (TODAY, 5),
        (TODAY - datetime.timedelta(days=1), 5),  # still time to keep it today
        (TODAY - datetime.timedelta(days=2), 0),  # a day was missed
        (None, 0),
    ],
)
def test_profile_and_stats_report_the_same_streak(api, last_active, expected):
    uid = api.add_user(
        email="a@example.com", streak_days=5 if last_active else 0, last_active_day=last_active
    )
    assert get(api, "/users/me", uid)["streak_days"] == expected
    assert get(api, "/users/me/stats", uid)["streak_days"] == expected


def test_saving_settings_does_not_bring_back_an_expired_streak(api):
    uid = api.add_user(
        email="a@example.com",
        streak_days=12,
        last_active_day=TODAY - datetime.timedelta(days=10),
    )
    response = api.patch(
        "/users/me",
        json={"daily_goal": 20},
        headers={"Authorization": f"Bearer {create_access_token(uid)}"},
    )
    assert response.status_code == 200
    assert response.json()["daily_goal"] == 20
    assert response.json()["streak_days"] == 0
