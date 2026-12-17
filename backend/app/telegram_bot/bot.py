from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from threading import Lock
import time
from typing import Any, Callable

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from app.assistant.faq import (
    get_faq_by_id,
    get_offline_suggestions,
    match_faq,
)
from app.config import ROOT_DIR
from app.llm.base import LLMProvider
from app.llm.gemini import get_llm_provider

ALLOWED_PARENT_FAQ_IDS: set[int] = {1, 2, 3, 4, 5, 6, 9, 10, 11, 13, 14, 15}

START_MESSAGE = (
    "Hello. I can give practical advice on helping your child with studies, marks, "
    "attendance, exam stress and motivation. Just type your question. "
    "For your child's own marks or attendance, please contact the class teacher."
)

NO_ACCESS_MESSAGE = (
    "I do not have access to individual records. Please ask the class teacher."
)

FALLBACK_PROMPT_MESSAGE = "I cannot answer that right now. Please try one of these:"

PARENT_SYSTEM_PROMPT = (
    "You are a friendly school assistant replying to a parent on Telegram. "
    "Use simple, warm, non-technical language. Never blame the child or the parent. "
    "Give 3 to 5 concrete steps the family can follow at home, tailored to the subject "
    "and class level if the parent mentions them (for example, maths for class 8). "
    "If the question is unclear, give useful general advice first, then ask one short follow-up question. "
    "Do not claim to know the child's marks or any school data. "
    "Do not give medical or psychological diagnoses; for serious concerns suggest the class teacher or a counsellor. "
    "Reply in the language the parent writes in. "
    "Keep replies under 1200 characters, plain text, no markdown tables."
)

MAX_MESSAGE_CHARS = 1000
MAX_REPLY_CHARS = 1200
RATE_LIMIT_MAX = 20
RATE_LIMIT_WINDOW_SECONDS = 3600

DEFAULT_LOG_PATH = ROOT_DIR / "backend" / "storage" / "telegram_message_log.jsonl"

_ADVICE_WORDS_RE = re.compile(
    r"\b(improve|tips|advice|help\s+.*\b(improve|study|learn|focus|with)|motivate|reduce|build)\b",
    re.IGNORECASE,
)
_INDIVIDUAL_RECORD_PATTERNS = (
    re.compile(
        r"\b(what|tell|show|check|give|send|get|fetch)\b.*\b(marks|score|grades?|attendance|fees?|fee\s+status|result|report)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(my|his|her)\s+(child|son|daughter|kid|ward)(?:'s)?\s+(marks|score|grades?|attendance|fees?|fee\s+status|result)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bhow\s+(much|many)\b.*\b(did|has|have)\b.*\b(score|get|marks|fees?|paid|absent|present|miss|attend)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(fee\s+status|pending\s+fees|fees\s+paid)\b", re.IGNORECASE),
    re.compile(r"\b(stu\d+|parent-[a-z0-9]+)\b", re.IGNORECASE),
)


def asks_for_individual_records(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return False
    # If explicitly asking for tips/advice on improving without asking to look up/show/tell values
    if _ADVICE_WORDS_RE.search(s) and not re.search(
        r"\b(what\s+(?:is|are)|check|show|tell\s+me\s+(?:my|his|her)|fee\s+status|stu\d+)\b",
        s,
        re.IGNORECASE,
    ):
        return False
    return any(p.search(s) for p in _INDIVIDUAL_RECORD_PATTERNS)


class TelegramChatRateLimiter:
    """Sliding-window rate limiter: max 20 messages per chat per hour."""

    def __init__(
        self,
        max_messages: int = RATE_LIMIT_MAX,
        window_seconds: int = RATE_LIMIT_WINDOW_SECONDS,
    ) -> None:
        self._max = max_messages
        self._window = window_seconds
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, chat_id: int | str) -> bool:
        now = time.monotonic()
        key = str(chat_id)
        with self._lock:
            q = self._buckets[key]
            cutoff = now - self._window
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self._max:
                return False
            q.append(now)
            return True


class TelegramMessageLogger:
    """Logs chat_id, source ('llm' or 'builtin'), and time. Never logs message text."""

    def __init__(self, log_path: Path | None = DEFAULT_LOG_PATH) -> None:
        self.log_path = log_path
        self.entries: list[dict[str, Any]] = []
        self._lock = Lock()

    def record(self, chat_id: int | str, source: str) -> dict[str, Any]:
        entry = {
            "chat_id": str(chat_id),
            "source": source,
            "time": datetime.now(timezone.utc).isoformat(),
        }
        with self._lock:
            self.entries.append(entry)
            if self.log_path is not None:
                self.log_path.parent.mkdir(parents=True, exist_ok=True)
                with self.log_path.open("a", encoding="utf-8") as f:
                    f.write(json.dumps(entry) + "\n")
        return entry


@dataclass
class BotReply:
    text: str
    source: str | None = None  # "llm" | "builtin" | None
    faq_id: int | None = None
    buttons: list[dict[str, Any]] = field(default_factory=list)


def _trim_reply(text: str) -> str:
    clean = (text or "").strip()
    if len(clean) <= MAX_REPLY_CHARS:
        return clean
    return clean[: MAX_REPLY_CHARS - 3].rstrip() + "..."


class ParentTelegramService:
    """Pure parent Q&A service with zero access to student DB tables or tools."""

    def __init__(
        self,
        llm_provider_factory: Callable[[], LLMProvider | None] = get_llm_provider,
        rate_limiter: TelegramChatRateLimiter | None = None,
        message_logger: TelegramMessageLogger | None = None,
    ) -> None:
        self._get_llm = llm_provider_factory
        self.rate_limiter = rate_limiter or TelegramChatRateLimiter()
        self.message_logger = message_logger or TelegramMessageLogger()

    def handle_start(self) -> BotReply:
        return BotReply(text=START_MESSAGE, source=None)

    def handle_help(self) -> BotReply:
        examples = get_offline_suggestions(limit=5, allowed_ids=ALLOWED_PARENT_FAQ_IDS)
        lines = ["You can ask questions like:"]
        for item in examples:
            lines.append(f"- {item['question']}")
        return BotReply(text="\n".join(lines), source=None)

    def _fallback_builtin(self, chat_id: int | str, text: str) -> BotReply:
        matched = match_faq(text, allowed_ids=ALLOWED_PARENT_FAQ_IDS)
        self.message_logger.record(chat_id, "builtin")
        if matched is not None:
            return BotReply(
                text=_trim_reply(matched["answer"]),
                source="builtin",
                faq_id=matched["id"],
            )
        suggestions = get_offline_suggestions(limit=5, allowed_ids=ALLOWED_PARENT_FAQ_IDS)
        return BotReply(
            text=FALLBACK_PROMPT_MESSAGE,
            source="builtin",
            buttons=suggestions,
        )

    def handle_text(
        self,
        chat_id: int | str,
        chat_type: str,
        text: str,
    ) -> BotReply | None:
        if chat_type != "private":
            return None

        if not self.rate_limiter.allow(chat_id):
            return BotReply(
                text="You have reached the hourly limit of 20 messages. Please try again later.",
                source=None,
            )

        msg = (text or "").strip()
        if not msg:
            return None

        if len(msg) > MAX_MESSAGE_CHARS:
            return BotReply(
                text=f"Please keep your question under {MAX_MESSAGE_CHARS} characters.",
                source=None,
            )

        if asks_for_individual_records(msg):
            return BotReply(text=NO_ACCESS_MESSAGE, source=None)

        llm = self._get_llm()
        if llm is not None:
            try:
                resp = llm.tool_call(
                    system_prompt=PARENT_SYSTEM_PROMPT,
                    messages=[{"role": "user", "content": msg}],
                    tools=[],
                )
                if resp.text and resp.text.strip():
                    self.message_logger.record(chat_id, "llm")
                    return BotReply(text=_trim_reply(resp.text), source="llm")
            except Exception:
                pass

        return self._fallback_builtin(chat_id, msg)

    def handle_callback(
        self,
        chat_id: int | str,
        chat_type: str,
        callback_data: str,
    ) -> BotReply | None:
        if chat_type != "private":
            return None
        if not callback_data.startswith("faq:"):
            return None
        try:
            faq_id = int(callback_data.split(":", 1)[1])
        except ValueError:
            return None
        if faq_id not in ALLOWED_PARENT_FAQ_IDS:
            return None
        entry = get_faq_by_id(faq_id)
        if entry is None:
            return None

        self.message_logger.record(chat_id, "builtin")
        return BotReply(
            text=_trim_reply(entry["answer"]),
            source="builtin",
            faq_id=faq_id,
        )


def _to_reply_markup(buttons: list[dict[str, Any]]) -> InlineKeyboardMarkup | None:
    if not buttons:
        return None
    rows = [
        [InlineKeyboardButton(text=b["question"], callback_data=f"faq:{b['id']}")]
        for b in buttons
    ]
    return InlineKeyboardMarkup(rows)


def build_application(
    token: str,
    service: ParentTelegramService | None = None,
) -> Application:
    svc = service or ParentTelegramService()

    async def cmd_start(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
        if not update.effective_chat or not update.effective_message:
            return
        if update.effective_chat.type != "private":
            return
        reply = svc.handle_start()
        await update.effective_message.reply_text(reply.text)

    async def cmd_help(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
        if not update.effective_chat or not update.effective_message:
            return
        if update.effective_chat.type != "private":
            return
        reply = svc.handle_help()
        await update.effective_message.reply_text(reply.text)

    async def on_text(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
        if not update.effective_chat or not update.effective_message:
            return
        reply = svc.handle_text(
            chat_id=update.effective_chat.id,
            chat_type=update.effective_chat.type,
            text=update.effective_message.text or "",
        )
        if reply is None:
            return
        markup = _to_reply_markup(reply.buttons)
        await update.effective_message.reply_text(reply.text, reply_markup=markup)

    async def on_callback(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
        query = update.callback_query
        if query is None or not update.effective_chat:
            return
        await query.answer()
        reply = svc.handle_callback(
            chat_id=update.effective_chat.id,
            chat_type=update.effective_chat.type,
            callback_data=query.data or "",
        )
        if reply is None or query.message is None:
            return
        await query.message.reply_text(reply.text)

    app = Application.builder().token(token).build()
    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(CommandHandler("help", cmd_help))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))
    app.add_handler(CallbackQueryHandler(on_callback))
    return app
