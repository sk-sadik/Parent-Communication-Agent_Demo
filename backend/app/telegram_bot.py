import asyncio
import json
import logging
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.llm.base import LLMProvider
from app.llm.gemini import get_llm_provider
from app.models import AttributeDefinition, ClassRoom, Student, StudentValue

logger = logging.getLogger("telegram_bot")


def _format_attr_value(val: StudentValue, data_type: str) -> str:
    if data_type == "percentage" and val.value_number is not None:
        num_str = (
            str(int(val.value_number))
            if float(val.value_number).is_integer()
            else f"{val.value_number:.1f}".rstrip("0").rstrip(".")
        )
        return f"{num_str}%"
    if data_type == "currency" and val.value_number is not None:
        return f"₹{val.value_number:,.2f}".rstrip("0").rstrip(".")
    if data_type == "number" and val.value_number is not None:
        return (
            str(int(val.value_number))
            if float(val.value_number).is_integer()
            else f"{val.value_number:.2f}".rstrip("0").rstrip(".")
        )
    if data_type == "date" and val.value_date is not None:
        return val.value_date.isoformat()
    return val.value_text or (str(val.value_number) if val.value_number is not None else "—")


def _get_student_latest_records(
    db: Session, student: Student, teacher_id: int
) -> tuple[list[AttributeDefinition], dict[int, StudentValue]]:
    attrs = db.scalars(
        select(AttributeDefinition)
        .where(AttributeDefinition.teacher_id == teacher_id)
        .order_by(AttributeDefinition.is_core.desc(), AttributeDefinition.id.asc())
    ).all()

    latest_by_attr_id: dict[int, StudentValue] = {}
    values = db.scalars(
        select(StudentValue)
        .where(StudentValue.student_id == student.id)
        .order_by(StudentValue.id.asc())
    ).all()
    for sv in values:
        latest_by_attr_id[sv.attribute_id] = sv
    return attrs, latest_by_attr_id


def _format_student_summary(
    student: Student,
    classroom: ClassRoom,
    attrs: list[AttributeDefinition],
    latest_by_attr_id: dict[int, StudentValue],
    filter_attrs: list[AttributeDefinition] | None = None,
) -> str:
    class_label = f"{classroom.name} {classroom.section}".strip()
    lines = [f"{student.full_name} ({student.student_code}, {class_label})"]
    target_attrs = filter_attrs if filter_attrs is not None else attrs

    written = 0
    for attr in target_attrs:
        sv = latest_by_attr_id.get(attr.id)
        if sv is None:
            continue
        formatted = _format_attr_value(sv, attr.data_type)
        period = f" ({sv.period_label})" if sv.period_label else ""
        lines.append(f"- {attr.label}: {formatted}{period}")
        written += 1

    if written == 0:
        lines.append("No records have been uploaded for the requested parameter yet.")
    return "\n".join(lines)


def _match_requested_attributes(text: str, attrs: list[AttributeDefinition]) -> list[AttributeDefinition]:
    lowered = text.lower()
    matched: list[AttributeDefinition] = []
    for attr in attrs:
        candidates = [attr.key.replace("_", " "), attr.label.lower()] + [
            str(a).lower() for a in (attr.aliases_json or [])
        ]
        if any(c and c in lowered for c in candidates):
            matched.append(attr)
    return matched


def handle_telegram_message(
    db: Session,
    chat_id: int | str,
    text: str,
    llm_provider: LLMProvider | None = None,
) -> str:
    """Process one incoming Telegram message and return the reply text."""
    chat_key = str(chat_id)
    msg = (text or "").strip()
    if not msg:
        return "Send /summary to view records, or /start <Telegram ID> to link your student."

    lower = msg.lower()

    # Handle /start [CODE]
    if lower.startswith("/start"):
        parts = msg.split(maxsplit=1)
        if len(parts) < 2 or not parts[1].strip():
            return (
                "Welcome to the Student Records Portal.\n"
                "Send /start <Telegram ID> (for example: /start PARENT-STU001) to link your student."
            )

        code = parts[1].strip()
        row = db.execute(
            select(Student, ClassRoom)
            .join(ClassRoom, Student.class_id == ClassRoom.id)
            .where(func.upper(Student.telegram_id) == code.upper())
        ).first()
        if row is None:
            return (
                f"Telegram ID '{code}' was not found. "
                "Please check the ID shown on your teacher's Students table."
            )

        student, classroom = row
        student.telegram_chat_id = chat_key
        db.commit()
        class_label = f"{classroom.name} {classroom.section}".strip()
        return (
            f"Linked to {student.full_name} ({student.student_code}, {class_label}).\n"
            "You can now ask for /summary, /marks, /attendance, /fees, or ask a question directly."
        )

    if lower.startswith("/help"):
        return (
            "Available commands:\n"
            "/start <Telegram ID> — link a student (e.g. /start PARENT-STU001)\n"
            "/summary — view all latest records for your linked student\n"
            "/unlink — unlink this chat from your student\n"
            "Or send any question such as 'marks', 'attendance', or 'library fine'."
        )

    linked_rows = db.execute(
        select(Student, ClassRoom)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(Student.telegram_chat_id == chat_key)
        .order_by(Student.student_code.asc())
    ).all()

    if lower.startswith("/unlink"):
        if not linked_rows:
            return "This chat is not currently linked to any student."
        for student, _ in linked_rows:
            student.telegram_chat_id = None
        db.commit()
        return "Unlinked from your student records. Send /start <Telegram ID> anytime to re-link."

    if not linked_rows:
        return (
            "Your Telegram chat is not linked to a student yet.\n"
            "Send /start <Telegram ID> (for example: /start PARENT-STU001) to link."
        )

    # Gather linked students' records strictly for this chat_id
    sections: list[str] = []
    llm_payload: list[dict[str, Any]] = []

    is_summary_cmd = lower.startswith(("/summary", "/status"))
    clean_query = msg.lstrip("/") if msg.startswith("/") else msg

    for student, classroom in linked_rows:
        attrs, latest_by_attr_id = _get_student_latest_records(db, student, classroom.teacher_id)
        requested = [] if is_summary_cmd else _match_requested_attributes(clean_query, attrs)
        sections.append(
            _format_student_summary(
                student,
                classroom,
                attrs,
                latest_by_attr_id,
                filter_attrs=requested if requested else None,
            )
        )
        student_data = {
            "student_code": student.student_code,
            "full_name": student.full_name,
            "class": f"{classroom.name} {classroom.section}".strip(),
            "parameters": {
                attr.key: {
                    "label": attr.label,
                    "value": _format_attr_value(latest_by_attr_id[attr.id], attr.data_type),
                    "period": latest_by_attr_id[attr.id].period_label,
                }
                for attr in attrs
                if attr.id in latest_by_attr_id
            },
        }
        llm_payload.append(student_data)

    # Optional Gemini response for natural-language parent questions
    if llm_provider is not None and not is_summary_cmd and not msg.startswith("/"):
        try:
            system_prompt = (
                "You are a concise school parent assistant on Telegram. "
                "Answer ONLY using the linked student data below. Never invent or guess missing fields. "
                "If a requested parameter is not present, say so clearly and list what is recorded.\n\n"
                f"Linked student data:\n{json.dumps(llm_payload)}"
            )
            resp = llm_provider.tool_call(
                system_prompt=system_prompt,
                messages=[{"role": "user", "content": msg}],
                tools=[],
            )
            if resp.text:
                return resp.text
        except Exception:
            pass

    return "\n\n".join(sections)


async def _telegram_polling_loop(token: str) -> None:
    base_url = f"https://api.telegram.org/bot{token}"
    offset = 0

    async with httpx.AsyncClient(timeout=35.0) as client:
        try:
            me = await client.get(f"{base_url}/getMe")
            if me.status_code == 200 and me.json().get("ok"):
                username = me.json()["result"].get("username")
                logger.info("Telegram bot polling started as @%s", username)
                await client.post(
                    f"{base_url}/setMyCommands",
                    json={
                        "commands": [
                            {"command": "start", "description": "Link student: /start PARENT-STU001"},
                            {"command": "summary", "description": "View all stored student records"},
                            {"command": "help", "description": "Show help"},
                            {"command": "unlink", "description": "Unlink this chat"},
                        ]
                    },
                )
            else:
                logger.error("Telegram getMe failed with status %s", me.status_code)
        except Exception as exc:
            logger.error("Telegram bot startup check failed: %s", exc)

        while True:
            try:
                resp = await client.get(
                    f"{base_url}/getUpdates",
                    params={"timeout": 25, "offset": offset, "allowed_updates": ["message"]},
                )
                if resp.status_code != 200:
                    await asyncio.sleep(5)
                    continue

                data = resp.json()
                if not data.get("ok"):
                    await asyncio.sleep(5)
                    continue

                for update in data.get("result", []):
                    offset = max(offset, int(update["update_id"]) + 1)
                    message = update.get("message")
                    if not message:
                        continue
                    chat_id = message.get("chat", {}).get("id")
                    text = message.get("text")
                    if chat_id is None or not text:
                        continue

                    with SessionLocal() as db:
                        reply = handle_telegram_message(
                            db=db,
                            chat_id=chat_id,
                            text=text,
                            llm_provider=get_llm_provider(),
                        )

                    await client.post(
                        f"{base_url}/sendMessage",
                        json={"chat_id": chat_id, "text": reply},
                    )
            except asyncio.CancelledError:
                logger.info("Telegram bot polling stopped.")
                raise
            except Exception as exc:
                logger.warning("Telegram polling error: %s", exc)
                await asyncio.sleep(5)


def start_telegram_polling_if_configured() -> asyncio.Task[None] | None:
    token = (settings.telegram_bot_token or "").strip()
    if not token:
        logger.warning("Telegram bot disabled: TELEGRAM_BOT_TOKEN is not set.")
        return None
    return asyncio.create_task(_telegram_polling_loop(token))
