"""User text is matched literally: `%` and `_` are not LIKE wildcards."""

import asyncio

import pytest
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database.models import Base, Collocation, User, UserCollocation, UserWord, Word
from app.database.text_match import escape_like, ilike_contains
from app.services.collocation_library_service import collocation_library_service
from app.services.word_service import word_service


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("cat", "cat"),
        ("100%", "100\\%"),
        ("c_t", "c\\_t"),
        ("a\\b", "a\\\\b"),
        ("%_\\", "\\%\\_\\\\"),
    ],
)
def test_escape_like(text, expected):
    assert escape_like(text) == expected


def _word(text: str) -> Word:
    return Word(word=text, translation="-", meaning="-", example="-", simple_explanation="-")


def _run(scenario):
    async def main():
        engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with factory() as session:
                user = User(telegram_id=1)
                cat, cut, hundred = _word("cat"), _word("cut"), _word("100 percent")
                colloc = Collocation(phrase="make a decision", translation="-")
                session.add_all([user, cat, cut, hundred, colloc])
                await session.flush()
                session.add_all(
                    [
                        UserWord(user_id=user.id, word_id=cat.id),
                        UserCollocation(user_id=user.id, collocation_id=colloc.id),
                    ]
                )
                await session.flush()
                return await scenario(session)
        finally:
            await engine.dispose()

    return asyncio.run(main())


def test_find_word_is_case_insensitive_and_trims():
    async def scenario(session):
        return await word_service.find_word(session, "  CAT ")

    assert _run(scenario).word == "cat"


@pytest.mark.parametrize("text", ["c_t", "%", "c%", "100%"])
def test_find_word_does_not_treat_input_as_a_pattern(text):
    # Before the fix "c_t" and "c%" matched both "cat" and "cut" (MultipleResultsFound,
    # so the lookup failed) and "100%" returned "100 percent" instead of asking the AI.
    async def scenario(session):
        return await word_service.find_word(session, text)

    assert _run(scenario) is None


def test_delete_word_with_wildcard_removes_nothing():
    # Before the fix "/delete %" removed the user's only word, "cat".
    async def scenario(session):
        deleted = await word_service.delete_user_word(session, 1, "%")
        remaining = (await session.execute(select(UserWord))).scalars().all()
        return deleted, len(remaining)

    assert _run(scenario) == (False, 1)


def test_delete_word_still_deletes_the_named_word():
    async def scenario(session):
        deleted = await word_service.delete_user_word(session, 1, "Cat")
        remaining = (await session.execute(select(UserWord))).scalars().all()
        return deleted, len(remaining)

    assert _run(scenario) == (True, 0)


def test_collocation_lookup_and_delete_are_literal():
    async def scenario(session):
        found = await collocation_library_service.find_collocation(session, "make a _ecision", "English")
        exact = await collocation_library_service.find_collocation(session, "Make a decision", "English")
        deleted = await collocation_library_service.delete_user_collocation(session, 1, "make%")
        return found, exact.phrase, deleted

    assert _run(scenario) == (None, "make a decision", False)


@pytest.mark.parametrize(
    ("search", "expected"),
    [
        ("A", ["cat"]),
        ("_", []),
        ("%", []),
        ("100 p", ["100 percent"]),
    ],
)
def test_library_search_matches_literal_substring(search, expected):
    # The web library search (`GET /words?search=`) uses this filter.
    async def scenario(session):
        stmt = select(Word.word).where(
            or_(ilike_contains(Word.word, search), ilike_contains(Word.translation, search))
        )
        return sorted((await session.execute(stmt)).scalars().all())

    assert _run(scenario) == expected
