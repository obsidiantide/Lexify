"""Every API response agrees on the study streak and on today's activity."""

import asyncio
import datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api import auth as auth_module
from app.api import quiz as quiz_module
from app.api import users as users_module
from app.api import words as words_module
from app.api.deps import get_db
from app.api.security import create_access_token
from app.database.models import Base, User, UserWord, Word
from app.services import activity_service as activity_module
from app.services.quiz_service import quiz_service
from app.services.srs_service import QUALITY_PERFECT, QUALITY_SKIPPED, QUALITY_WRONG
from app.services.word_service import word_service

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
    app.include_router(quiz_module.router, prefix="/quiz")
    app.include_router(words_module.router, prefix="/words")
    app.dependency_overrides[get_db] = override_get_db

    def add_user(**fields):
        async def insert():
            async with factory() as session:
                user = User(**fields)
                session.add(user)
                await session.commit()
                return user.id

        return asyncio.run(insert())

    def add_word(uid=None, word="resilient", translation="устойчивый"):
        """A dictionary word, in ``uid``'s library when a uid is given."""

        async def insert():
            async with factory() as session:
                entry = Word(
                    word=word,
                    translation=translation,
                    meaning="able to recover quickly",
                    example="Children are resilient.",
                    simple_explanation="recovers fast",
                )
                session.add(entry)
                await session.flush()
                if uid is not None:
                    session.add(UserWord(user_id=uid, word_id=entry.id))
                await session.commit()
                return entry.id

        return asyncio.run(insert())

    def in_session(work):
        """Run ``work(session)`` the way a bot handler does: own session, commit."""

        async def main():
            async with factory() as session:
                result = await work(session)
                await session.commit()
                return result

        return asyncio.run(main())

    with TestClient(app) as client:
        client.add_user = add_user
        client.add_word = add_word
        client.in_session = in_session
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


# ─── Quiz answers ────────────────────────────────────────────────────────────


def today_on_dashboard(api, uid):
    stats = get(api, "/users/me/stats", uid)
    return stats["reviews_today"], stats["streak_days"]


def test_a_web_quiz_answer_counts_once(api):
    uid = api.add_user(email="a@example.com")
    word_id = api.add_word(uid)
    response = api.post(
        "/quiz/answer",
        json={"word_id": word_id, "answer": "устойчивый"},
        headers={"Authorization": f"Bearer {create_access_token(uid)}"},
    )
    assert response.status_code == 200 and response.json()["correct"]
    assert today_on_dashboard(api, uid) == (1, 1)


def test_quiz_answers_in_the_telegram_chat_count_towards_today(api):
    uid = api.add_user(telegram_id=777, email="a@example.com")
    word_id = api.add_word(uid)

    # What the chat quiz handlers call after a typed answer, a wrong pick
    # and a "skip".
    for quality in (QUALITY_PERFECT, QUALITY_WRONG, QUALITY_SKIPPED):
        api.in_session(
            lambda session, q=quality: quiz_service.record_answer(session, 777, word_id, q)
        )

    assert today_on_dashboard(api, uid) == (3, 1)
    [point] = get(api, "/users/me/activity", uid)
    assert (point["day"], point["reviews"], point["correct"]) == (TODAY.isoformat(), 3, 1)


def test_chat_practice_keeps_the_streak_going(api):
    uid = api.add_user(
        telegram_id=777,
        email="a@example.com",
        streak_days=6,
        last_active_day=TODAY - datetime.timedelta(days=1),
    )
    word_id = api.add_word(uid)
    api.in_session(lambda session: quiz_service.record_answer(session, 777, word_id, 5))
    assert get(api, "/users/me", uid)["streak_days"] == 7


# ─── Saved words ─────────────────────────────────────────────────────────────
# The words are already in the shared dictionary, so no request reaches Groq.


def words_today(api, uid):
    return get(api, "/users/me/stats", uid)["words_today"]


def test_words_saved_on_the_website_count_once_each(api):
    uid = api.add_user(email="a@example.com")
    api.add_word(word="resilient")
    api.add_word(word="scarce", translation="редкий")
    response = api.post(
        "/words/",
        json={"words": ["resilient", "scarce", "resilient"]},
        headers={"Authorization": f"Bearer {create_access_token(uid)}"},
    )
    assert response.json() == {"added": 2, "already_known": 1, "failed": []}
    assert words_today(api, uid) == 2


def test_a_word_saved_in_the_telegram_chat_counts_towards_today(api):
    uid = api.add_user(telegram_id=777, email="a@example.com")
    api.add_word(word="resilient")

    def save(session):
        return word_service.process_word(session, 777, "resilient")

    _, created = api.in_session(save)
    assert created
    _, created = api.in_session(save)  # sending the same word again adds nothing
    assert not created

    assert words_today(api, uid) == 1
    assert get(api, "/users/me", uid)["streak_days"] == 1
