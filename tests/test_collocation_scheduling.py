"""Self-graded collocation reviews are scheduled with SM-2."""

import asyncio
import datetime

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.bot.keyboards import COLLOC_GRADE, colloc_grade_keyboard, parse_colloc_grade
from app.database.models import Base, Collocation, User, UserCollocation
from app.services import collocation_library_service as colloc_module
from app.services.collocation_library_service import collocation_library_service as service
from app.services.quiz_service import WRONG_INTERVAL
from app.services.srs_service import (
    QUALITY_SELF_EASY,
    QUALITY_SELF_FORGOT,
    QUALITY_SELF_HARD,
    QUALITY_SKIPPED,
)

NOW = datetime.datetime(2026, 3, 1, 9, 0, 0)


@pytest.mark.parametrize(
    ("data", "expected"),
    [
        (f"{COLLOC_GRADE}:easy", QUALITY_SELF_EASY),
        (f"{COLLOC_GRADE}:hard", QUALITY_SELF_HARD),
        (f"{COLLOC_GRADE}:forgot", QUALITY_SELF_FORGOT),
        # buttons sent before SM-2 still work
        (f"{COLLOC_GRADE}:1", 4),
        (f"{COLLOC_GRADE}:0", QUALITY_SELF_FORGOT),
        (f"{COLLOC_GRADE}:great", None),
        (f"{COLLOC_GRADE}", None),
        ("quiz_choice:easy", None),
        (None, None),
    ],
)
def test_parse_colloc_grade(data, expected):
    assert parse_colloc_grade(data) == expected


def test_every_grade_button_parses_to_a_quality():
    buttons = [row[0] for row in colloc_grade_keyboard().inline_keyboard]
    grades = [parse_colloc_grade(b.callback_data) for b in buttons]
    assert grades == [QUALITY_SELF_EASY, QUALITY_SELF_HARD, QUALITY_SELF_FORGOT]


def _run(scenario):
    async def main():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with factory() as session:
                user = User(telegram_id=1)
                colloc = Collocation(phrase="make a decision", translation="принять решение")
                session.add_all([user, colloc])
                await session.flush()
                session.add(UserCollocation(user_id=user.id, collocation_id=colloc.id))
                await session.flush()
                return await scenario(session, user, colloc)
        finally:
            await engine.dispose()

    return asyncio.run(main())


@pytest.fixture
def frozen_now(monkeypatch):
    monkeypatch.setattr(colloc_module, "_now_utc", lambda: NOW)


def _review(qualities):
    async def scenario(session, user, colloc):
        seen = []
        for quality in qualities:
            link = await service.record_answer_for_user(session, user, colloc.id, quality)
            seen.append((link.interval_days, link.repetitions, link.easiness_factor))
        return seen, link

    return _run(scenario)


def test_new_collocation_starts_with_default_sm2_state():
    async def scenario(session, user, colloc):
        link = await session.get(UserCollocation, 1)
        return link.easiness_factor, link.interval_days, link.repetitions

    assert _run(scenario) == (2.5, 0, 0)


def test_easy_answers_follow_sm2(frozen_now):
    seen, link = _review([QUALITY_SELF_EASY] * 3)
    # EF 2.5 -> 2.6 -> 2.7 -> 2.8; the third interval uses the EF before it: 6 * 2.7
    assert [s[:2] for s in seen] == [(1, 1), (6, 2), (16, 3)]
    assert link.easiness_factor == pytest.approx(2.8)
    assert link.next_review == NOW + datetime.timedelta(days=16)
    assert (link.correct_count, link.wrong_count) == (3, 0)


def test_hard_answers_pass_but_grow_more_slowly(frozen_now):
    seen, link = _review([QUALITY_SELF_HARD] * 4)
    # each "hard" costs 0.14 EF: 2.5 -> 2.36 -> 2.22 -> 2.08 -> 1.94
    assert [s[:2] for s in seen] == [(1, 1), (6, 2), (13, 3), (27, 4)]
    assert link.easiness_factor == pytest.approx(1.94)
    assert (link.correct_count, link.wrong_count) == (4, 0)

    easy, _ = _review([QUALITY_SELF_EASY] * 4)
    assert seen[-1][0] < easy[-1][0]


def test_forgot_resets_and_relearns_same_day(frozen_now):
    seen, link = _review([QUALITY_SELF_EASY, QUALITY_SELF_EASY, QUALITY_SELF_FORGOT])
    assert (link.repetitions, link.interval_days) == (0, 1)
    assert link.next_review == NOW + WRONG_INTERVAL
    assert link.easiness_factor == pytest.approx(2.7 - 0.54)
    assert (link.correct_count, link.wrong_count) == (2, 1)


def test_relearned_card_starts_the_ladder_again(frozen_now):
    seen, _ = _review([QUALITY_SELF_EASY, QUALITY_SELF_EASY, QUALITY_SELF_FORGOT, QUALITY_SELF_EASY])
    assert seen[-1][:2] == (1, 1)


def test_skip_counts_as_forgotten_and_lowers_easiness_most(frozen_now):
    _, link = _review([QUALITY_SKIPPED])
    assert link.wrong_count == 1
    assert link.easiness_factor == pytest.approx(1.7)
    assert link.next_review == NOW + WRONG_INTERVAL


def test_easiness_never_drops_below_floor(frozen_now):
    _, link = _review([QUALITY_SELF_FORGOT] * 10)
    assert link.easiness_factor == pytest.approx(1.3)


def test_collocation_outside_library_is_rejected():
    async def scenario(session, user, colloc):
        with pytest.raises(ValueError):
            await service.record_answer_for_user(session, user, 999, QUALITY_SELF_EASY)

    _run(scenario)


def test_record_answer_resolves_user_by_telegram_id(frozen_now):
    async def scenario(session, user, colloc):
        return await service.record_answer(session, 1, colloc.id, QUALITY_SELF_EASY)

    link = _run(scenario)
    assert (link.interval_days, link.repetitions) == (1, 1)
