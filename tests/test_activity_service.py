"""Daily activity rollups and the study streak derived from them."""

import asyncio
import datetime

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database.models import Base, DailyActivity, User
from app.services import activity_service as activity_module
from app.services.activity_service import ActivityService, activity_service

MONDAY = datetime.date(2026, 3, 2)


class Clock:
    """Stands in for ``activity_service.today`` so a test can move the calendar."""

    def __init__(self, day: datetime.date):
        self.day = day

    def __call__(self) -> datetime.date:
        return self.day

    def advance(self, days: int = 1) -> None:
        self.day += datetime.timedelta(days=days)


@pytest.fixture
def clock(monkeypatch):
    fake = Clock(MONDAY)
    monkeypatch.setattr(activity_module, "today", fake)
    return fake


def _run(scenario):
    async def main():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with factory() as session:
                user = User(telegram_id=1)
                session.add(user)
                await session.flush()
                return await scenario(session, user)
        finally:
            await engine.dispose()

    return asyncio.run(main())


async def _rows(session, user):
    result = await session.execute(
        select(DailyActivity)
        .where(DailyActivity.user_id == user.id)
        .order_by(DailyActivity.day)
    )
    return list(result.scalars().all())


# ─── Rollups ─────────────────────────────────────────────────────────────────


def test_activity_on_one_day_adds_up_in_one_row(clock):
    async def scenario(session, user):
        await activity_service.record(session, user, words_added=2)
        await activity_service.record(session, user, reviews=1, correct=1)
        await activity_service.record(session, user, reviews=1)
        return await _rows(session, user)

    [row] = _run(scenario)
    assert (row.day, row.words_added, row.reviews, row.correct) == (MONDAY, 2, 2, 1)


def test_each_day_gets_its_own_row(clock):
    async def scenario(session, user):
        await activity_service.record(session, user, reviews=3)
        clock.advance()
        await activity_service.record(session, user, reviews=1)
        return await _rows(session, user)

    rows = _run(scenario)
    assert [(r.day, r.reviews) for r in rows] == [
        (MONDAY, 3),
        (MONDAY + datetime.timedelta(days=1), 1),
    ]


def test_history_covers_the_last_n_days_oldest_first(clock):
    async def scenario(session, user):
        for _ in range(5):
            await activity_service.record(session, user, reviews=1)
            clock.advance()
        clock.advance(-1)  # "today" is the last active day
        return await activity_service.history(session, user, days=3)

    days = [entry.day for entry in _run(scenario)]
    assert days == [MONDAY + datetime.timedelta(days=d) for d in (2, 3, 4)]


# ─── Streak ──────────────────────────────────────────────────────────────────


def test_first_activity_starts_a_streak(clock):
    async def scenario(session, user):
        assert ActivityService.current_streak(user) == 0
        await activity_service.record(session, user, reviews=1)
        return user

    user = _run(scenario)
    assert (user.streak_days, user.last_active_day) == (1, MONDAY)


def test_more_activity_on_the_same_day_keeps_the_streak(clock):
    async def scenario(session, user):
        await activity_service.record(session, user, reviews=1)
        await activity_service.record(session, user, words_added=1)
        return user

    assert _run(scenario).streak_days == 1


def test_activity_on_consecutive_days_extends_the_streak(clock):
    async def scenario(session, user):
        for _ in range(3):
            await activity_service.record(session, user, reviews=1)
            clock.advance()
        return user

    assert _run(scenario).streak_days == 3


def test_a_missed_day_restarts_the_streak(clock):
    async def scenario(session, user):
        await activity_service.record(session, user, reviews=1)
        clock.advance()
        await activity_service.record(session, user, reviews=1)
        clock.advance(2)  # nothing on Wednesday
        await activity_service.record(session, user, reviews=1)
        return user

    user = _run(scenario)
    assert user.streak_days == 1
    assert user.last_active_day == MONDAY + datetime.timedelta(days=3)


def test_streak_survives_until_the_end_of_the_next_day(clock):
    user = User(streak_days=4, last_active_day=MONDAY)
    assert ActivityService.current_streak(user) == 4
    clock.advance()  # no activity yet today: there is still time to keep it
    assert ActivityService.current_streak(user) == 4
    clock.advance()  # a whole day was missed
    assert ActivityService.current_streak(user) == 0
