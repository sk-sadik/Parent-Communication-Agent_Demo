from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.assistant.faq import get_offline_suggestions, match_faq
from app.assistant.tools import aggregate, get_student, list_attributes, query_students
from app.llm.base import LLMProvider
from app.models import ClassRoom, Student

MAX_TOOL_ROUNDS = 5
MAX_HISTORY_TURNS = 10

OFFLINE_FALLBACK_MESSAGE = (
    "I could not reach the language model and I have no built-in answer for this. "
    "These questions are available offline:"
)

TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "name": "list_attributes",
        "description": "List all stored student parameters (attributes) for the current teacher.",
        "parameters": {
            "type": "object",
            "properties": {},
        },
    },
    {
        "name": "get_student",
        "description": "Look up a specific student by student_code, full_name, or telegram_id.",
        "parameters": {
            "type": "object",
            "properties": {
                "identifier": {
                    "type": "string",
                    "description": "Student code (e.g. STU001), student name, or Telegram ID.",
                }
            },
            "required": ["identifier"],
        },
    },
    {
        "name": "query_students",
        "description": "Filter and sort students by stored attribute values.",
        "parameters": {
            "type": "object",
            "properties": {
                "filters": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "attribute": {"type": "string"},
                            "op": {
                                "type": "string",
                                "enum": [
                                    "gt",
                                    "gte",
                                    "lt",
                                    "lte",
                                    "eq",
                                    "neq",
                                    "contains",
                                    "is_missing",
                                    "is_present",
                                ],
                            },
                            "value": {},
                        },
                        "required": ["attribute", "op"],
                    },
                },
                "sort": {
                    "type": "object",
                    "properties": {
                        "attribute": {"type": "string"},
                        "direction": {"type": "string", "enum": ["asc", "desc"]},
                    },
                },
                "limit": {"type": "integer"},
                "period_label": {"type": "string"},
            },
        },
    },
    {
        "name": "aggregate",
        "description": "Compute avg, min, max, sum, or count over a stored attribute, optionally grouped by class or another attribute.",
        "parameters": {
            "type": "object",
            "properties": {
                "attribute": {"type": "string"},
                "operation": {"type": "string", "enum": ["avg", "min", "max", "sum", "count"]},
                "group_by": {"type": "string"},
                "period_label": {"type": "string"},
            },
            "required": ["attribute", "operation"],
        },
    },
]


def execute_tool(
    db: Session,
    teacher_id: int,
    name: str,
    arguments: dict[str, Any],
) -> dict[str, Any]:
    if name == "list_attributes":
        return list_attributes(db, teacher_id)
    if name == "get_student":
        return get_student(db, teacher_id, str(arguments.get("identifier", "")))
    if name == "query_students":
        return query_students(
            db,
            teacher_id,
            filters=arguments.get("filters"),
            sort=arguments.get("sort"),
            limit=arguments.get("limit", 25),
            period_label=arguments.get("period_label"),
        )
    if name == "aggregate":
        return aggregate(
            db,
            teacher_id,
            attribute=str(arguments.get("attribute", "")),
            operation=str(arguments.get("operation", "count")),
            group_by=arguments.get("group_by"),
            period_label=arguments.get("period_label"),
        )
    return {"error": f"Unknown tool '{name}'."}


def build_system_prompt(attributes: list[dict[str, Any]]) -> str:
    attr_lines = "\n".join(
        f"- {a['key']} ({a['label']}, type: {a['data_type']})" for a in attributes
    )
    return (
        "You are a helpful assistant for teachers and parents. You can answer general questions about "
        "education, study techniques, parenting, communication with schools, and anything else the user asks. "
        "You also have tools to read this teacher's stored student records.\n\n"
        "Currently stored student parameters for this teacher:\n"
        f"{attr_lines}\n\n"
        "Tool use rules:\n"
        "a. Use tools only when the question refers to stored records (a student, a class, or a stored parameter).\n"
        "b. For general questions, answer directly and do not call any tool.\n"
        "c. For personal advice about a specific student, call get_student first, then base the advice on the real values. Say which values you used.\n"
        "d. Never invent student data. If a value is not stored, say it is not stored.\n"
        "e. If the user asks about a parameter that does not exist, say so, list the stored parameters, and still give a useful general answer if one is possible.\n\n"
        "Safety and guidance:\n"
        "- For medical, legal, or mental-health questions, give general information and suggest consulting a qualified professional, without refusing to engage.\n"
        "- Never include student data that this teacher cannot access."
    )


def get_suggested_questions(db: Session, teacher_id: int) -> dict[str, list[str]]:
    attrs = list_attributes(db, teacher_id)["attributes"]
    keys = {a["key"]: a for a in attrs}
    record_suggestions: list[str] = []

    if "library_fine" in keys:
        record_suggestions.append("Who has a library fine above 50?")
    if "attendance" in keys:
        record_suggestions.append("Who has attendance below 75?")
    if "marks" in keys:
        record_suggestions.append("Who are the top 5 students by marks?")
        record_suggestions.append("What is the average marks across all students?")
    if "fees" in keys:
        record_suggestions.append("What is the total fees recorded?")
    for a in attrs:
        if not a["is_core"] and a["key"] != "library_fine" and len(record_suggestions) < 5:
            record_suggestions.append(f"Show all students with {a['label']} values.")

    if not record_suggestions:
        record_suggestions.append("What parameters are currently stored?")

    general_suggestions = [
        "How can a student improve in maths?",
        "How do I talk to parents about low attendance?",
        "What study techniques help students remember concepts before exams?",
    ]

    return {
        "records": record_suggestions[:5],
        "general": general_suggestions,
    }


def _collect_based_on(
    tool_name: str,
    arguments: dict[str, Any],
    result: dict[str, Any],
    seen: list[str],
) -> None:
    def _add(attr_key: str, period: str | None = None) -> None:
        label = f"{attr_key} ({period})" if period else attr_key
        if label not in seen:
            seen.append(label)

    if tool_name == "get_student" and result.get("found") and not result.get("ambiguous"):
        values = result.get("student", {}).get("values", {})
        for key, entry in values.items():
            _add(key, entry.get("period_label"))
    elif tool_name == "query_students" and not result.get("error") and result.get("students"):
        students = result["students"]
        requested_keys: list[str] = []
        for f in arguments.get("filters") or []:
            if f.get("attribute"):
                requested_keys.append(f["attribute"])
        sort_attr = (arguments.get("sort") or {}).get("attribute")
        if sort_attr and sort_attr not in {"student_code", "full_name"}:
            requested_keys.append(sort_attr)

        for key in requested_keys:
            periods = {
                s.get("values", {}).get(key, {}).get("period_label")
                for s in students
                if key in s.get("values", {})
            }
            periods.discard(None)
            if periods:
                for p in sorted(periods):
                    _add(key, p)
            elif any(key in s.get("values", {}) for s in students):
                _add(key, None)
    elif tool_name == "aggregate" and not result.get("error") and result.get("results"):
        attr = result.get("attribute")
        if attr:
            _add(attr, arguments.get("period_label"))


def _needs_stored_records(
    db: Session,
    teacher_id: int,
    messages: list[dict[str, str]],
    attributes: list[dict[str, Any]],
) -> bool:
    """Heuristic check for whether the message refers to stored student/class records."""
    latest = ""
    for m in reversed(messages):
        if m.get("role") == "user":
            latest = (m.get("content") or "").lower()
            break
    if not latest:
        return False

    record_cues = (
        "who has",
        "which student",
        "which students",
        "how many student",
        "average",
        "highest",
        "lowest",
        "top ",
        "above ",
        "below ",
        "greater than",
        "less than",
        "student ",
        "students ",
        "stored parameter",
        "parameters stored",
        "fee status",
        "library fine",
        "sports grade",
        "parent-",
        "stu0",
        "bus route",
    )
    if any(cue in latest for cue in record_cues):
        return True

    for attr in attributes:
        if not attr.get("is_core"):
            if attr["key"].replace("_", " ") in latest or attr["label"].lower() in latest:
                return True

    # Check if any student code or full/first name in this teacher's classes is mentioned
    students = db.execute(
        select(Student.student_code, Student.full_name)
        .join(ClassRoom, Student.class_id == ClassRoom.id)
        .where(ClassRoom.teacher_id == teacher_id)
    ).all()
    for code, full_name in students:
        if code and code.lower() in latest:
            return True
        if full_name and full_name.lower() in latest:
            return True
        first = (full_name or "").strip().split(" ")[0].lower()
        if len(first) >= 3 and first in latest:
            return True

    return False


def _offline_faq_response(
    last_user_message: str,
    configured: bool,
    llm_unavailable: bool,
) -> dict[str, Any]:
    matched = match_faq(last_user_message)
    if matched is not None:
        return {
            "configured": configured,
            "answer": matched["answer"],
            "source": "builtin",
            "faq_id": matched["id"],
            "llm_unavailable": llm_unavailable,
            "offline_suggestions": [],
            "tool_calls_made": [],
            "based_on": [],
        }

    return {
        "configured": configured,
        "answer": OFFLINE_FALLBACK_MESSAGE,
        "source": "builtin",
        "faq_id": None,
        "llm_unavailable": llm_unavailable,
        "offline_suggestions": get_offline_suggestions(5),
        "tool_calls_made": [],
        "based_on": [],
    }


def run_assistant_chat(
    db: Session,
    teacher_id: int,
    messages: list[dict[str, str]],
    llm_provider: LLMProvider | None,
) -> dict[str, Any]:
    last_user_message = ""
    for m in reversed(messages):
        if m.get("role") == "user":
            last_user_message = m.get("content") or ""
            break

    if llm_provider is None:
        return _offline_faq_response(
            last_user_message=last_user_message,
            configured=False,
            llm_unavailable=False,
        )

    attrs = list_attributes(db, teacher_id)["attributes"]
    system_prompt = build_system_prompt(attrs)

    recent_messages = messages[-MAX_HISTORY_TURNS:]
    conversation: list[dict[str, Any]] = [
        {"role": m["role"], "content": m["content"]} for m in recent_messages
    ]
    tool_calls_made: list[dict[str, Any]] = []
    based_on: list[str] = []

    use_tools = _needs_stored_records(db, teacher_id, recent_messages, attrs)
    active_tools = TOOL_SCHEMAS if use_tools else []

    try:
        for _ in range(MAX_TOOL_ROUNDS):
            resp = llm_provider.tool_call(
                system_prompt=system_prompt,
                messages=conversation,
                tools=active_tools,
            )

            if not resp.tool_calls:
                return {
                    "configured": True,
                    "answer": resp.text or "No response generated.",
                    "source": "database" if tool_calls_made else "llm",
                    "faq_id": None,
                    "llm_unavailable": False,
                    "offline_suggestions": [],
                    "tool_calls_made": tool_calls_made,
                    "based_on": based_on,
                }

            conversation.append(
                {
                    "role": "assistant",
                    "content": resp.text or "",
                    "raw_parts": resp.raw_parts,
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "name": tc.name,
                            "arguments": tc.arguments,
                            "thought_signature": tc.thought_signature,
                        }
                        for tc in resp.tool_calls
                    ],
                }
            )

            for tc in resp.tool_calls:
                result = execute_tool(db, teacher_id, tc.name, tc.arguments)
                tool_calls_made.append(
                    {"name": tc.name, "arguments": tc.arguments, "result": result}
                )
                _collect_based_on(tc.name, tc.arguments, result, based_on)
                conversation.append(
                    {
                        "role": "tool",
                        "name": tc.name,
                        "result": result,
                    }
                )

        final_resp = llm_provider.tool_call(
            system_prompt=system_prompt,
            messages=conversation,
            tools=[],
        )
        return {
            "configured": True,
            "answer": final_resp.text
            or "Reached maximum tool-calling rounds without a final summary.",
            "source": "database" if tool_calls_made else "llm",
            "faq_id": None,
            "llm_unavailable": False,
            "offline_suggestions": [],
            "tool_calls_made": tool_calls_made,
            "based_on": based_on,
        }
    except Exception:
        return _offline_faq_response(
            last_user_message=last_user_message,
            configured=True,
            llm_unavailable=True,
        )
