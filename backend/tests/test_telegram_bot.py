import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.assistant.faq import FAQ_ENTRIES
from app.llm.base import FakeProvider, LLMToolResponse
from app.telegram_bot.bot import (
    ALLOWED_PARENT_FAQ_IDS,
    FALLBACK_PROMPT_MESSAGE,
    NO_ACCESS_MESSAGE,
    PARENT_SYSTEM_PROMPT,
    START_MESSAGE,
    ParentTelegramService,
    TelegramChatRateLimiter,
    TelegramMessageLogger,
    build_application,
)


def _make_fake_update(
    *,
    chat_id: int = 12345,
    chat_type: str = "private",
    text: str = "",
    callback_data: str | None = None,
):
    reply_text = AsyncMock()
    answer = AsyncMock()
    message = SimpleNamespace(text=text, reply_text=reply_text)
    chat = SimpleNamespace(id=chat_id, type=chat_type)
    callback_query = (
        SimpleNamespace(data=callback_data, answer=answer, message=message)
        if callback_data is not None
        else None
    )
    return SimpleNamespace(
        effective_chat=chat,
        effective_message=message,
        callback_query=callback_query,
    )


def test_telegram_llm_free_text_uses_parent_prompt_and_no_tools(tmp_path: Path):
    log_path = tmp_path / "tg.jsonl"
    fake_llm = FakeProvider(
        tool_responses=[
            LLMToolResponse(text="1. Set a 20 minute daily study slot.\n2. Practise together.")
        ]
    )
    svc = ParentTelegramService(
        llm_provider_factory=lambda: fake_llm,
        message_logger=TelegramMessageLogger(log_path=log_path),
    )

    reply = svc.handle_text(
        chat_id=101,
        chat_type="private",
        text="My daughter in class 6 struggles with fractions.",
    )
    assert reply is not None
    assert reply.source == "llm"
    assert "20 minute" in reply.text
    assert len(fake_llm.tool_call_history) == 1
    assert fake_llm.tool_call_history[0]["tools"] == []
    assert fake_llm.tool_call_history[0]["system_prompt"] == PARENT_SYSTEM_PROMPT


def test_telegram_maths_question_with_llm_failure_returns_faq_4(tmp_path: Path):
    class FailingLLM(FakeProvider):
        def tool_call(self, system_prompt, messages, tools):
            raise TimeoutError("timed out")

    svc = ParentTelegramService(
        llm_provider_factory=lambda: FailingLLM(),
        message_logger=TelegramMessageLogger(log_path=tmp_path / "tg.jsonl"),
    )

    reply = svc.handle_text(
        chat_id=102,
        chat_type="private",
        text="How can we improve my son's performance in maths?",
    )
    assert reply is not None
    assert reply.source == "builtin"
    assert reply.faq_id == 4
    faq4 = next(e for e in FAQ_ENTRIES if e["id"] == 4)
    assert reply.text == faq4["answer"]


def test_telegram_fallback_never_returns_teacher_faq_ids_7_8_12(tmp_path: Path):
    svc = ParentTelegramService(
        llm_provider_factory=lambda: None,
        message_logger=TelegramMessageLogger(log_path=tmp_path / "tg.jsonl"),
    )

    for teacher_query in (
        "How should I talk to parents about low marks?",
        "How should I talk to parents about low attendance?",
        "What should a teacher write in remarks for a weak student?",
    ):
        reply = svc.handle_text(chat_id=103, chat_type="private", text=teacher_query)
        assert reply is not None
        assert reply.faq_id not in {7, 8, 12}

    # Direct callback attempt for teacher FAQ id 7 must be rejected
    assert svc.handle_callback(chat_id=103, chat_type="private", callback_data="faq:7") is None
    assert svc.handle_callback(chat_id=103, chat_type="private", callback_data="faq:8") is None
    assert svc.handle_callback(chat_id=103, chat_type="private", callback_data="faq:12") is None

    # Science, English, and phone FAQs (ids 13-15) are allowed and work
    assert svc.handle_text(chat_id=103, chat_type="private", text="How can my child improve in science?").faq_id == 13
    assert svc.handle_text(chat_id=103, chat_type="private", text="How can my child improve in English?").faq_id == 14
    assert svc.handle_text(chat_id=103, chat_type="private", text="My child spends too much time on the phone").faq_id == 15


def test_telegram_individual_records_query_calls_no_llm_and_no_db(tmp_path: Path):
    called = False

    class GuardLLM(FakeProvider):
        def tool_call(self, system_prompt, messages, tools):
            nonlocal called
            called = True
            raise AssertionError("LLM must not be called for individual record queries")

    svc = ParentTelegramService(
        llm_provider_factory=lambda: GuardLLM(),
        message_logger=TelegramMessageLogger(log_path=tmp_path / "tg.jsonl"),
    )

    for q in (
        "What are my son's marks?",
        "Check my daughter's attendance",
        "What is the fee status of STU001?",
    ):
        reply = svc.handle_text(chat_id=104, chat_type="private", text=q)
        assert reply is not None
        assert reply.text == NO_ACCESS_MESSAGE
        assert called is False


def test_telegram_ignores_group_chats_and_enforces_rate_limit_and_length(tmp_path: Path):
    svc = ParentTelegramService(
        llm_provider_factory=lambda: None,
        rate_limiter=TelegramChatRateLimiter(max_messages=20, window_seconds=3600),
        message_logger=TelegramMessageLogger(log_path=tmp_path / "tg.jsonl"),
    )

    assert svc.handle_text(chat_id=-1001, chat_type="group", text="Hello") is None
    assert svc.handle_text(chat_id=-1002, chat_type="supergroup", text="Hello") is None
    assert svc.handle_text(chat_id=-1003, chat_type="channel", text="Hello") is None

    too_long = "a" * 1001
    long_reply = svc.handle_text(chat_id=200, chat_type="private", text=too_long)
    assert long_reply is not None and "1000 characters" in long_reply.text

    # 19 more messages allowed (message #1 above consumed slot 1, so total 20 allowed)
    for _ in range(19):
        ok = svc.handle_text(chat_id=200, chat_type="private", text="How can my child improve in science?")
        assert ok is not None and ok.faq_id == 13

    # Message 21 in the hour is rate-limited
    limited = svc.handle_text(chat_id=200, chat_type="private", text="How can my child improve in science?")
    assert limited is not None
    assert "limit of 20" in limited.text


def test_telegram_message_log_never_contains_message_text(tmp_path: Path):
    log_path = tmp_path / "tg.jsonl"
    secret_text = "UNIQUE_PARENT_SECRET_TEXT_XYZ"
    fake_llm = FakeProvider(tool_responses=[LLMToolResponse(text="Helpful plain text reply.")])
    svc = ParentTelegramService(
        llm_provider_factory=lambda: fake_llm,
        message_logger=TelegramMessageLogger(log_path=log_path),
    )

    svc.handle_text(chat_id=555, chat_type="private", text=secret_text)
    raw = log_path.read_text(encoding="utf-8")
    assert secret_text not in raw
    record = json.loads(raw.strip())
    assert set(record.keys()) == {"chat_id", "source", "time"}
    assert record["chat_id"] == "555"
    assert record["source"] == "llm"


@pytest.mark.anyio
async def test_python_telegram_bot_handlers_with_fake_updates(tmp_path: Path):
    svc = ParentTelegramService(
        llm_provider_factory=lambda: None,
        message_logger=TelegramMessageLogger(log_path=tmp_path / "tg.jsonl"),
    )
    app = build_application(token="123456:FAKE_TOKEN_FOR_TEST", service=svc)

    # handlers[0] has CommandHandler("start"), CommandHandler("help"), MessageHandler, CallbackQueryHandler
    handlers = app.handlers[0]
    start_handler, help_handler, text_handler, cb_handler = handlers

    upd_start = _make_fake_update(chat_id=777, chat_type="private", text="/start")
    await start_handler.callback(upd_start, None)
    upd_start.effective_message.reply_text.assert_awaited_once_with(START_MESSAGE)

    upd_help = _make_fake_update(chat_id=777, chat_type="private", text="/help")
    await help_handler.callback(upd_help, None)
    assert "You can ask questions like:" in upd_help.effective_message.reply_text.call_args[0][0]

    # Unmatched text -> inline buttons
    upd_unmatched = _make_fake_update(
        chat_id=777, chat_type="private", text="tell me a random astronomy fact"
    )
    await text_handler.callback(upd_unmatched, None)
    args, kwargs = upd_unmatched.effective_message.reply_text.call_args
    assert args[0] == FALLBACK_PROMPT_MESSAGE
    assert kwargs["reply_markup"] is not None
    assert len(kwargs["reply_markup"].inline_keyboard) == 5

    # Button press returns stored answer without LLM call
    upd_cb = _make_fake_update(chat_id=777, chat_type="private", callback_data="faq:4")
    await cb_handler.callback(upd_cb, None)
    upd_cb.callback_query.answer.assert_awaited_once()
    faq4 = next(e for e in FAQ_ENTRIES if e["id"] == 4)
    upd_cb.callback_query.message.reply_text.assert_awaited_once_with(faq4["answer"])

    # Group update ignored
    upd_group = _make_fake_update(chat_id=-999, chat_type="group", text="hello")
    await text_handler.callback(upd_group, None)
    upd_group.effective_message.reply_text.assert_not_called()
