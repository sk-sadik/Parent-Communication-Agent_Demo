from typing import Any

from sqlalchemy.orm import Session

from app.assistant.tools import aggregate, get_student, list_attributes, query_students
from app.llm.base import LLMProvider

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
        "description": "Look up a specific student by student_code or full_name.",
        "parameters": {
            "type": "object",
            "properties": {
                "identifier": {
                    "type": "string",
                    "description": "Student code (e.g. STU001) or student name.",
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
                                "enum": ["gt", "gte", "lt", "lte", "eq", "neq", "contains", "is_missing", "is_present"],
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
        "You are a concise, factual records assistant for a teacher's Student Records Portal.\n"
        "You can ONLY answer using the provided backend tools, which are already scoped to this teacher's classes and students.\n"
        "Currently stored student parameters for this teacher:\n"
        f"{attr_lines}\n\n"
        "Rules:\n"
        "1. Always use tool calls to look up students, filter, or aggregate data.\n"
        "2. Never write SQL or guess values.\n"
        "3. If the teacher asks about a parameter that is NOT in the stored parameters list above, "
        "state clearly that it is not stored and list the parameters that are currently stored.\n"
        "4. Keep responses plain, specific, and accurate with exact student codes, names, and numbers."
    )


def get_suggested_questions(db: Session, teacher_id: int) -> list[str]:
    attrs = list_attributes(db, teacher_id)["attributes"]
    keys = {a["key"]: a for a in attrs}
    suggestions: list[str] = []

    if "library_fine" in keys:
        suggestions.append("Who has a library fine above 50?")
    if "attendance" in keys:
        suggestions.append("Which students have attendance below 85%?")
    if "marks" in keys:
        suggestions.append("Who are the top 5 students by marks?")
        suggestions.append("What is the average marks across all students?")
    if "fees" in keys:
        suggestions.append("What is the total fees recorded?")
    for a in attrs:
        if not a["is_core"] and a["key"] != "library_fine" and len(suggestions) < 5:
            suggestions.append(f"Show all students with {a['label']} values.")

    if not suggestions:
        suggestions.append("What parameters are currently stored?")
    return suggestions[:5]


def run_assistant_chat(
    db: Session,
    teacher_id: int,
    messages: list[dict[str, str]],
    llm_provider: LLMProvider | None,
) -> dict[str, Any]:
    if llm_provider is None:
        return {
            "configured": False,
            "answer": "Assistant needs an API key",
            "tool_calls_made": [],
        }

    attrs = list_attributes(db, teacher_id)["attributes"]
    system_prompt = build_system_prompt(attrs)

    conversation: list[dict[str, Any]] = [
        {"role": m["role"], "content": m["content"]} for m in messages
    ]
    tool_calls_made: list[dict[str, Any]] = []

    for _ in range(6):
        resp = llm_provider.tool_call(
            system_prompt=system_prompt,
            messages=conversation,
            tools=TOOL_SCHEMAS,
        )

        if not resp.tool_calls:
            return {
                "configured": True,
                "answer": resp.text or "No response generated.",
                "tool_calls_made": tool_calls_made,
            }

        conversation.append(
            {
                "role": "assistant",
                "content": resp.text or "",
                "tool_calls": [
                    {"id": tc.id, "name": tc.name, "arguments": tc.arguments}
                    for tc in resp.tool_calls
                ],
            }
        )

        for tc in resp.tool_calls:
            result = execute_tool(db, teacher_id, tc.name, tc.arguments)
            tool_calls_made.append(
                {"name": tc.name, "arguments": tc.arguments, "result": result}
            )
            conversation.append(
                {
                    "role": "tool",
                    "name": tc.name,
                    "result": result,
                }
            )

    return {
        "configured": True,
        "answer": "Reached maximum tool-calling steps without a final summary.",
        "tool_calls_made": tool_calls_made,
    }
