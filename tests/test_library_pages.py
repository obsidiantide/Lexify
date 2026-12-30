"""What /library and /mycollocations send, on the first page and when paging.

The handlers run against an in-memory SQLite database; Telegram messages are
fakes that record what the bot sent, so no request leaves the test.
"""

import asyncio
from types import SimpleNamespace

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.bot import handlers
from app.bot.keyboards import COLLOC_LIBRARY_PAGE, LIBRARY_PAGE
from app.database.models import Base, Collocation, User, UserCollocation, UserWord, Word

TELEGRAM_ID = 777


class FakeMessage:
    """Records reply_text and edit_text calls with their keyword arguments."""

    def __init__(self):
        self.sent = []

    async def reply_text(self, text, **kwargs):
        self.sent.append(("reply", text, kwargs))

    async def edit_text(self, text, **kwargs):
        self.sent.append(("edit", text, kwargs))


class FakeQuery:
    def __init__(self, data):
        self.data = data
        self.message = FakeMessage()
        self.answered = False

    async def answer(self):
        self.answered = True


@pytest.fixture
def bot(monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def create():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    asyncio.run(create())
    monkeypatch.setattr(handlers, "async_session_factory", factory)

    def add_user(ui_language="en"):
        async def insert():
            async with factory() as session:
                user = User(telegram_id=TELEGRAM_ID, ui_language=ui_language)
                session.add(user)
                await session.commit()
                return user.id

        return asyncio.run(insert())

    def add_words(uid, count, word="word"):
        async def insert():
            async with factory() as session:
                for i in range(count):
                    entry = Word(
                        word=f"{word}{i}",
                        translation=f"перевод{i}",
                        meaning="a meaning",
                        example=f"An example {i}.",
                        simple_explanation="simple",
                    )
                    session.add(entry)
                    await session.flush()
                    # Higher wrong_count first, so word0 opens the library.
                    session.add(UserWord(user_id=uid, word_id=entry.id, wrong_count=count - i))
                await session.commit()

        asyncio.run(insert())

    def add_collocations(uid, phrases):
        async def insert():
            async with factory() as session:
                for i, (phrase, translation) in enumerate(phrases):
                    entry = Collocation(phrase=phrase, translation=translation)
                    session.add(entry)
                    await session.flush()
                    session.add(
                        UserCollocation(
                            user_id=uid, collocation_id=entry.id, wrong_count=len(phrases) - i
                        )
                    )
                await session.commit()

        asyncio.run(insert())

    def command(handler):
        message = FakeMessage()
        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=TELEGRAM_ID, username="learner"),
            message=message,
        )
        asyncio.run(handler(update, None))
        return message.sent

    def press(handler, data):
        query = FakeQuery(data)
        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=TELEGRAM_ID, username="learner"),
            callback_query=query,
        )
        asyncio.run(handler(update, None))
        assert query.answered
        return query.message.sent

    yield SimpleNamespace(
        add_user=add_user,
        add_words=add_words,
        add_collocations=add_collocations,
        command=command,
        press=press,
    )
    asyncio.run(engine.dispose())


def buttons(kwargs):
    markup = kwargs.get("reply_markup")
    if markup is None:
        return None
    return [button.callback_data for row in markup.inline_keyboard for button in row]


# ─── /library ────────────────────────────────────────────────────────────────


def test_an_empty_library_says_so_without_buttons(bot):
    bot.add_user()
    [(kind, text, kwargs)] = bot.command(handlers.library_handler)
    assert kind == "reply"
    assert "Your vocabulary is empty" in text
    assert kwargs["parse_mode"] == "HTML"
    assert buttons(kwargs) is None


def test_the_empty_library_is_in_the_users_language(bot):
    bot.add_user(ui_language="ru")
    [(_, text, _)] = bot.command(handlers.library_handler)
    assert "Словарь пуст" in text


def test_the_first_library_page_lists_five_words_with_paging(bot):
    uid = bot.add_user()
    bot.add_words(uid, 7)
    [(kind, text, kwargs)] = bot.command(handlers.library_handler)
    assert kind == "reply"
    assert text.startswith("📚 <b>Your Library</b>  (7 words)\n")
    assert "<b>1. word0</b>\n    🌐 перевод0\n    💬 <i>An example 0.</i>" in text
    assert "<b>5. word4</b>" in text
    assert "word5" not in text
    assert buttons(kwargs) == ["noop", f"{LIBRARY_PAGE}:1"]


def test_a_single_page_library_has_no_buttons(bot):
    uid = bot.add_user()
    bot.add_words(uid, 2)
    [(_, text, kwargs)] = bot.command(handlers.library_handler)
    assert "<b>2. word1</b>" in text
    assert buttons(kwargs) is None


def test_words_are_escaped_as_html(bot):
    uid = bot.add_user()
    bot.add_words(uid, 1, word="<b>&")
    [(_, text, _)] = bot.command(handlers.library_handler)
    assert "<b>1. &lt;b&gt;&amp;0</b>" in text


def test_next_page_edits_the_message_and_keeps_numbering(bot):
    uid = bot.add_user()
    bot.add_words(uid, 7)
    [(kind, text, kwargs)] = bot.press(handlers.library_page_callback, f"{LIBRARY_PAGE}:1")
    assert kind == "edit"
    assert "<b>6. word5</b>" in text and "<b>7. word6</b>" in text
    assert "word4" not in text
    assert buttons(kwargs) == [f"{LIBRARY_PAGE}:0", "noop"]


def test_a_broken_page_button_opens_the_first_page(bot):
    uid = bot.add_user()
    bot.add_words(uid, 7)
    for data in (f"{LIBRARY_PAGE}:x", LIBRARY_PAGE):
        [(kind, text, _)] = bot.press(handlers.library_page_callback, data)
        assert kind == "edit"
        assert "<b>1. word0</b>" in text


def test_paging_an_emptied_library_edits_in_the_empty_text(bot):
    bot.add_user()
    [(kind, text, kwargs)] = bot.press(handlers.library_page_callback, f"{LIBRARY_PAGE}:2")
    assert kind == "edit"
    assert "Your vocabulary is empty" in text
    assert buttons(kwargs) is None


# ─── /mycollocations ─────────────────────────────────────────────────────────


def test_an_empty_collocation_library_says_so(bot):
    bot.add_user()
    [(kind, text, kwargs)] = bot.command(handlers.mycollocations_handler)
    assert kind == "reply"
    assert "You haven't saved any collocations yet" in text
    assert buttons(kwargs) is None


def test_collocations_show_their_translation_or_a_placeholder(bot):
    uid = bot.add_user()
    bot.add_collocations(uid, [("make a decision", "принять решение"), ("heavy rain", "")])
    [(kind, text, kwargs)] = bot.command(handlers.mycollocations_handler)
    assert kind == "reply"
    assert text.startswith("🔗 <b>Your Collocations</b> (2)\n")
    assert "<b>1. make a decision</b>\n    🌐 принять решение" in text
    assert "<b>2. heavy rain</b>\n    <i>(no translation saved)</i>" in text
    assert buttons(kwargs) is None


def test_collocation_paging_edits_the_message(bot):
    uid = bot.add_user()
    bot.add_collocations(uid, [(f"phrase {i}", f"t{i}") for i in range(6)])
    [(_, _, first)] = bot.command(handlers.mycollocations_handler)
    assert buttons(first) == ["noop", f"{COLLOC_LIBRARY_PAGE}:1"]

    [(kind, text, kwargs)] = bot.press(
        handlers.colloc_library_page_callback, f"{COLLOC_LIBRARY_PAGE}:1"
    )
    assert kind == "edit"
    assert "<b>6. phrase 5</b>" in text and "phrase 4" not in text
    assert buttons(kwargs) == [f"{COLLOC_LIBRARY_PAGE}:0", "noop"]
