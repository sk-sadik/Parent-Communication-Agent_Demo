from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.assistant.faq import FAQ_ENTRIES
from app.assistant.service import (
    MAX_HISTORY_TURNS,
    MAX_TOOL_ROUNDS,
    OFFLINE_FALLBACK_MESSAGE,
    build_system_prompt,
    run_assistant_chat,
)
from app.assistant.tools import aggregate, get_student, list_attributes, query_students
from app.config import settings
from app.ingestion.service import build_preview, commit_upload
from app.llm.base import FakeProvider, LLMToolResponse, ToolCall
from app.seed import DEMO_TEACHER_EMAIL, DEMO_TEACHER_PASSWORD, create_teacher, seed_demo_data

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def test_faq_endpoints_return_12_entries_and_builtin_answer_with_zero_llm_calls(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
):
    seed_demo_data(db_session)
    client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )

    monkeypatch.setattr(settings, "gemini_api_key", "")
    faq_res = client.get("/api/assistant/faq")
    assert faq_res.status_code == 200
    body = faq_res.json()
    assert len(body["items"]) == 15
    assert len(body["categories"]) == 4

    # Track that get_llm_provider is NOT called to generate an answer for POST /faq/{id}
    called = False

    class BoomLLM(FakeProvider):
        def tool_call(self, system_prompt, messages, tools):
            nonlocal called
            called = True
            raise AssertionError("LLM must not be called for /faq/{id}")

    monkeypatch.setattr("app.routers.assistant.get_llm_provider", lambda: BoomLLM())
    ans_res = client.post("/api/assistant/faq/1")
    assert ans_res.status_code == 200
    ans_data = ans_res.json()
    assert ans_data["source"] == "builtin"
    assert ans_data["answer"] == FAQ_ENTRIES[0]["answer"]
    assert called is False


def test_offline_chat_matches_exact_typo_and_unrelated_fallback(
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
    assert status_res.json()["configured"] is False
    assert "Built-in answers are available." in status_res.json()["message"]

    # Exact match without LLM
    r1 = client.post(
        "/api/assistant/chat",
        json={"messages": [{"role": "user", "content": "how can a student improve their marks"}]},
    )
    assert r1.status_code == 200
    assert r1.json()["source"] == "builtin"
    assert r1.json()["faq_id"] == 1
    assert r1.json()["answer"] == FAQ_ENTRIES[0]["answer"]

    # Typo match (score >= 80) without LLM
    r2 = client.post(
        "/api/assistant/chat",
        json={"messages": [{"role": "user", "content": "how to improve marks of a studnt"}]},
    )
    assert r2.status_code == 200
    assert r2.json()["source"] == "builtin"
    assert r2.json()["faq_id"] == 1
    assert r2.json()["answer"] == FAQ_ENTRIES[0]["answer"]

    # Unrelated question -> offline fallback message + 5 clickable suggestions
    r3 = client.post(
        "/api/assistant/chat",
        json={"messages": [{"role": "user", "content": "what is the capital of mars"}]},
    )
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["source"] == "builtin"
    assert d3["answer"] == OFFLINE_FALLBACK_MESSAGE
    assert len(d3["offline_suggestions"]) == 5


def test_llm_configured_general_question_returns_llm_source_and_not_builtin(
    db_session: Session,
):
    seed = seed_demo_data(db_session)
    fake = FakeProvider(
        tool_responses=[
            LLMToolResponse(
                text="Custom LLM guidance: use spaced retrieval and weekly mock quizzes."
            )
        ]
    )
    reply = run_assistant_chat(
        db=db_session,
        teacher_id=seed["teacher_id"],
        messages=[{"role": "user", "content": "How can a student improve their marks?"}],
        llm_provider=fake,
    )
    assert reply["configured"] is True
    assert reply["source"] == "llm"
    assert reply["tool_calls_made"] == []
    assert reply["based_on"] == []
    assert "Custom LLM guidance" in reply["answer"]
    assert reply["answer"] != FAQ_ENTRIES[0]["answer"]
    sys_prompt = fake.tool_call_history[0]["system_prompt"]
    assert "helpful assistant for teachers and parents" in sys_prompt
    assert "Do not" not in build_system_prompt([])


def test_llm_error_falls_back_to_match_faq(
    client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
):
    seed_demo_data(db_session)
    client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )

    class ErrorProvider(FakeProvider):
        def tool_call(self, system_prompt, messages, tools):
            raise TimeoutError("Gemini quota or timeout")

    monkeypatch.setattr("app.routers.assistant.get_llm_provider", lambda: ErrorProvider())
    res = client.post(
        "/api/assistant/chat",
        json={"messages": [{"role": "user", "content": "tips to improve marks"}]},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["source"] == "builtin"
    assert data["llm_unavailable"] is True
    assert data["faq_id"] == 1
    assert data["answer"] == FAQ_ENTRIES[0]["answer"]


def test_data_question_uses_tools_and_returns_database_source(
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
    assert reply["source"] == "database"
    assert len(reply["tool_calls_made"]) == 1
    assert reply["tool_calls_made"][0]["name"] == "query_students"
    assert "library_fine (Term 1)" in reply["based_on"]
    assert "Kavya Reddy (150)" in reply["answer"]


def test_mixed_question_and_isolation_and_limits(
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
        return LLMToolResponse(
            text=f"Aarav Mehta has {marks} marks (Term 1). Practise timed problems daily."
        )

    reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_id,
        messages=[{"role": "user", "content": "How can I help Aarav Mehta improve marks?"}],
        llm_provider=FakeProvider(tool_responder=mixed_responder),
    )
    assert reply["source"] == "database"
    assert "68 marks" in reply["answer"]
    assert "marks (Term 1)" in reply["based_on"]

    # Teacher B cannot read Teacher A's students
    teacher_b = create_teacher(db_session, "Teacher B", "b@school.edu", "secret123")
    db_session.commit()
    assert query_students(db_session, teacher_b.id)["total_matched"] == 0
    assert get_student(db_session, teacher_b.id, "Aarav Mehta")["found"] is False
    assert len(list_attributes(db_session, teacher_b.id)["attributes"]) == 4

    # Aggregate & history truncation + max tool rounds
    assert aggregate(db_session, teacher_id, attribute="marks", operation="avg")["results"]["all"] is not None
    many_turns = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"msg-{i}"}
        for i in range(15)
    ] + [{"role": "user", "content": "Show stored parameters for students"}]

    def looping_responder(_sys: str, _msgs: list[dict], tools: list[dict]):
        if tools:
            return LLMToolResponse(
                tool_calls=[ToolCall(id="loop", name="list_attributes", arguments={})]
            )
        return LLMToolResponse(text="Final summary.")

    fake_loop = FakeProvider(tool_responder=looping_responder)
    loop_reply = run_assistant_chat(
        db=db_session,
        teacher_id=teacher_id,
        messages=many_turns,
        llm_provider=fake_loop,
    )
    assert len(fake_loop.tool_call_history[0]["messages"]) == MAX_HISTORY_TURNS
    assert len(loop_reply["tool_calls_made"]) == MAX_TOOL_ROUNDS
