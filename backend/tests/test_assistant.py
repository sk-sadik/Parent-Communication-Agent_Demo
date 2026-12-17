from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.assistant.service import MAX_HISTORY_TURNS, MAX_TOOL_ROUNDS, build_system_prompt, run_assistant_chat
from app.assistant.tools import aggregate, get_student, list_attributes, query_students
from app.config import settings
from app.ingestion.service import build_preview, commit_upload
from app.llm.base import FakeProvider, LLMToolResponse, ToolCall
from app.seed import DEMO_TEACHER_EMAIL, DEMO_TEACHER_PASSWORD, create_teacher, seed_demo_data

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def test_assistant_tools_scoping_and_unknown_parameter(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))
    seed = seed_demo_data(db_session)
    teacher_a_id = seed["teacher_id"]
    class_a_id = seed["class_id"]

    preview = build_preview(
        db=db_session,
        teacher_id=teacher_a_id,
        class_id=class_a_id,
        filename="extended.csv",
        file_bytes=(SAMPLES_DIR / "extended.csv").read_bytes(),
    )
    commit_upload(db=db_session, teacher_id=teacher_a_id, upload_id=preview["upload_id"])

    q_res = query_students(
        db_session,
        teacher_a_id,
        filters=[{"attribute": "library_fine", "op": "gt", "value": 50}],
        sort={"attribute": "library_fine", "direction": "desc"},
    )
    assert q_res["total_matched"] == 7
    assert q_res["students"][0]["values"]["library_fine"]["value_number"] == 150.0

    agg_res = aggregate(db_session, teacher_a_id, attribute="marks", operation="avg")
    assert agg_res["results"]["all"] is not None

    stu_res = get_student(db_session, teacher_a_id, "STU002")
    assert stu_res["found"] is True
    assert stu_res["student"]["values"]["library_fine"]["value_number"] == 120.0

    unk = query_students(
        db_session,
        teacher_a_id,
        filters=[{"attribute": "bus_route", "op": "eq", "value": "12"}],
    )
    assert unk["error"] == "unknown_attribute"
    assert any(a["key"] == "library_fine" for a in unk["stored_attributes"])

    # Teacher B cannot get Teacher A's students through assistant tools or chat
    teacher_b = create_teacher(db_session, "Teacher B", "b@school.edu", "secret123")
    db_session.commit()
    assert query_students(db_session, teacher_b.id)["total_matched"] == 0
    assert get_student(db_session, teacher_b.id, "STU002")["found"] is False
    assert get_student(db_session, teacher_b.id, "Aarav Mehta")["found"] is False
    assert all(
        a["key"] != "library_fine"
        for a in list_attributes(db_session, teacher_b.id)["attributes"]
    )

    def b_lookup(_sys: str, msgs: list[dict], _tools: list[dict]):
        if not any(m.get("role") == "tool" for m in msgs):
            return LLMToolResponse(
                tool_calls=[ToolCall(id="1", name="get_student", arguments={"identifier": "Aarav Mehta"})]
            )
        tool_res = [m for m in msgs if m.get("role") == "tool"][-1]["result"]
        assert tool_res["found"] is False
        return LLMToolResponse(text="No matching student found in your classes.")

    b_reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_b.id,
        messages=[{"role": "user", "content": "What are Aarav Mehta's marks?"}],
        llm_provider=FakeProvider(tool_responder=b_lookup),
    )
    assert b_reply["based_on"] == []
    assert "No matching student" in b_reply["answer"]


def test_general_question_results_in_zero_tool_calls(db_session: Session):
    seed = seed_demo_data(db_session)
    fake = FakeProvider(
        tool_responses=[
            LLMToolResponse(
                text="Encourage daily 20-minute practice with worked examples and spaced review."
            )
        ]
    )
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=seed["teacher_id"],
        messages=[{"role": "user", "content": "How to improve my son's marks?"}],
        llm_provider=fake,
    )
    assert reply["configured"] is True
    assert reply["tool_calls_made"] == []
    assert reply["based_on"] == []
    assert "practice" in reply["answer"].lower()
    # Verify updated prompt role & rules
    sys_prompt = fake.tool_call_history[0]["system_prompt"]
    assert "helpful assistant for teachers and parents" in sys_prompt
    assert "Do not" not in build_system_prompt([])


def test_data_question_library_fine_above_50(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))
    seed = seed_demo_data(db_session)
    teacher_id = seed["teacher_id"]
    class_id = seed["class_id"]

    preview = build_preview(
        db=db_session,
        teacher_id=teacher_id,
        class_id=class_id,
        filename="extended.csv",
        file_bytes=(SAMPLES_DIR / "extended.csv").read_bytes(),
        period_label="Term 1",
    )
    commit_upload(db=db_session, teacher_id=teacher_id, upload_id=preview["upload_id"])

    def scripted_responder(system_prompt: str, messages: list[dict], _tools: list[dict]):
        assert "library_fine" in system_prompt
        assert "sports_grade" in system_prompt

        if not any(m.get("role") == "tool" for m in messages):
            return LLMToolResponse(
                tool_calls=[
                    ToolCall(
                        id="call_1",
                        name="query_students",
                        arguments={
                            "filters": [{"attribute": "library_fine", "op": "gt", "value": 50}],
                            "sort": {"attribute": "library_fine", "direction": "desc"},
                        },
                    )
                ]
            )

        tool_result = [m for m in messages if m.get("role") == "tool"][-1]["result"]
        names = [
            f"{s['full_name']} ({int(s['values']['library_fine']['value_number'])})"
            for s in tool_result["students"]
        ]
        return LLMToolResponse(text="Students with library fine above 50: " + ", ".join(names))

    fake = FakeProvider(tool_responder=scripted_responder)
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_id,
        messages=[{"role": "user", "content": "who has a library fine above 50"}],
        llm_provider=fake,
    )
    assert reply["configured"] is True
    assert len(reply["tool_calls_made"]) == 1
    assert reply["tool_calls_made"][0]["name"] == "query_students"
    assert "library_fine (Term 1)" in reply["based_on"]
    assert "Diya Nair (120)" in reply["answer"]
    assert "Kavya Reddy (150)" in reply["answer"]


def test_mixed_question_calls_get_student_and_references_stored_marks(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))
    seed = seed_demo_data(db_session)
    teacher_id = seed["teacher_id"]
    class_id = seed["class_id"]

    preview = build_preview(
        db=db_session,
        teacher_id=teacher_id,
        class_id=class_id,
        filename="full.csv",
        file_bytes=(SAMPLES_DIR / "full.csv").read_bytes(),
        period_label="Term 1",
    )
    commit_upload(db=db_session, teacher_id=teacher_id, upload_id=preview["upload_id"])

    def mixed_responder(_sys: str, messages: list[dict], _tools: list[dict]):
        if not any(m.get("role") == "tool" for m in messages):
            return LLMToolResponse(
                tool_calls=[
                    ToolCall(
                        id="call_stu",
                        name="get_student",
                        arguments={"identifier": "Aarav Mehta"},
                    )
                ]
            )
        tool_result = [m for m in messages if m.get("role") == "tool"][-1]["result"]
        marks = tool_result["student"]["values"]["marks"]["value_text"]
        att = tool_result["student"]["values"]["attendance"]["value_text"]
        return LLMToolResponse(
            text=(
                f"Aarav Mehta currently has {marks} marks and {att}% attendance (Term 1). "
                "Focus on timed practice problems for weak topics."
            )
        )

    fake = FakeProvider(tool_responder=mixed_responder)
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_id,
        messages=[{"role": "user", "content": "How can I help Aarav Mehta improve marks?"}],
        llm_provider=fake,
    )
    assert len(reply["tool_calls_made"]) == 1
    assert reply["tool_calls_made"][0]["name"] == "get_student"
    assert "68 marks" in reply["answer"]
    assert "marks (Term 1)" in reply["based_on"]


def test_non_existent_parameter_question_lists_stored_parameters(db_session: Session):
    seed = seed_demo_data(db_session)
    teacher_id = seed["teacher_id"]

    def missing_param_responder(_sys: str, messages: list[dict], _tools: list[dict]):
        if not any(m.get("role") == "tool" for m in messages):
            return LLMToolResponse(
                tool_calls=[
                    ToolCall(
                        id="call_attrs",
                        name="list_attributes",
                        arguments={},
                    )
                ]
            )
        attrs = [m for m in messages if m.get("role") == "tool"][-1]["result"]["attributes"]
        labels = ", ".join(a["label"] for a in attrs)
        return LLMToolResponse(
            text=f"Bus route is not stored. Stored parameters are: {labels}."
        )

    fake = FakeProvider(tool_responder=missing_param_responder)
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_id,
        messages=[{"role": "user", "content": "What is Aarav's bus route?"}],
        llm_provider=fake,
    )
    assert reply["based_on"] == []
    assert "not stored" in reply["answer"].lower()
    for param in ("Attendance", "Fees", "Remarks", "Marks"):
        assert param in reply["answer"]


def test_history_truncation_and_max_tool_rounds(db_session: Session):
    seed = seed_demo_data(db_session)
    many_turns = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"msg-{i}"}
        for i in range(16)
    ]

    # Responder loops with tool calls beyond MAX_TOOL_ROUNDS
    def looping_responder(_sys: str, _msgs: list[dict], tools: list[dict]):
        if tools:
            return LLMToolResponse(
                tool_calls=[ToolCall(id="loop", name="list_attributes", arguments={})]
            )
        return LLMToolResponse(text="Final summary after max rounds.")

    fake = FakeProvider(tool_responder=looping_responder)
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=seed["teacher_id"],
        messages=many_turns,
        llm_provider=fake,
    )
    # Initial history in first call is capped at MAX_HISTORY_TURNS (10)
    first_call_msgs = fake.tool_call_history[0]["messages"]
    assert len(first_call_msgs) == MAX_HISTORY_TURNS
    assert first_call_msgs[0]["content"] == "msg-6"
    assert len(reply["tool_calls_made"]) == MAX_TOOL_ROUNDS
    assert reply["answer"] == "Final summary after max rounds."


def test_assistant_endpoints_without_api_key(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
):
    seed_demo_data(db_session)
    client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )

    monkeypatch.setattr(settings, "gemini_api_key", "")
    status_res = client.get("/api/assistant/status")
    assert status_res.status_code == 200
    body = status_res.json()
    assert body["configured"] is False
    assert body["message"] == "Assistant needs an API key"
    assert "records" in body["suggested_question_groups"]
    assert "general" in body["suggested_question_groups"]

    chat_res = client.post(
        "/api/assistant/chat",
        json={"messages": [{"role": "user", "content": "How to improve my son's marks?"}]},
    )
    assert chat_res.status_code == 200
    assert chat_res.json()["configured"] is False
    assert chat_res.json()["answer"] == "Assistant needs an API key"
    assert chat_res.json()["based_on"] == []
