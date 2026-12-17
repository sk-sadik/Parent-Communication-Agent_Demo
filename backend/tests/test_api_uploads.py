from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

from app.config import settings
from app.seed import DEMO_TEACHER_EMAIL, DEMO_TEACHER_PASSWORD, seed_demo_data

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


@pytest.fixture(autouse=True)
def _isolated_upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))


def _login_demo(client: TestClient, db_session: Session) -> int:
    seed = seed_demo_data(db_session)
    res = client.post(
        "/api/auth/login",
        json={"email": DEMO_TEACHER_EMAIL, "password": DEMO_TEACHER_PASSWORD},
    )
    assert res.status_code == 200
    return seed["class_id"]


def _upload_and_commit(
    client: TestClient,
    class_id: int,
    filename: str,
    file_bytes: bytes,
    period_label: str | None = None,
    commit_body: dict | None = None,
) -> tuple[dict, dict]:
    mime = "application/pdf" if filename.endswith(".pdf") else "text/csv"
    data = {"class_id": str(class_id)}
    if period_label:
        data["period_label"] = period_label

    prev_res = client.post(
        "/api/uploads",
        data=data,
        files={"file": (filename, file_bytes, mime)},
    )
    assert prev_res.status_code == 200, prev_res.text
    preview = prev_res.json()

    comm_res = client.post(
        f"/api/uploads/{preview['upload_id']}/commit",
        json=commit_body or {},
    )
    assert comm_res.status_code == 200, comm_res.text
    return preview, comm_res.json()


def test_scenario_a_full_csv_populates_all_four_core_parameters(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    preview, commit = _upload_and_commit(
        client,
        class_id,
        "full.csv",
        (SAMPLES_DIR / "full.csv").read_bytes(),
        period_label="Term 1",
    )
    assert preview["counts"]["matched_rows"] == 20
    assert commit["rows_written"] == 20

    students_res = client.get(f"/api/students?class_id={class_id}&page=1&page_size=25")
    assert students_res.status_code == 200
    body = students_res.json()
    assert body["total"] == 20
    assert len(body["items"]) == 20
    for s in body["items"]:
        assert {"attendance", "fees", "remarks", "marks"}.issubset(s["values"].keys())


def test_scenario_b_partial_csv_updates_only_mapped_parameters(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    _upload_and_commit(
        client,
        class_id,
        "full.csv",
        (SAMPLES_DIR / "full.csv").read_bytes(),
        period_label="Term 1",
    )
    before = {
        s["student_code"]: s["values"]
        for s in client.get(f"/api/students?class_id={class_id}").json()["items"]
    }

    preview, _ = _upload_and_commit(
        client,
        class_id,
        "partial.csv",
        (SAMPLES_DIR / "partial.csv").read_bytes(),
        period_label="Term 2",
    )
    mapped_targets = {m["column_key"]: m["target_attribute_key"] for m in preview["mappings"]}
    assert mapped_targets["marks_obtained"] == "marks"
    assert mapped_targets["att"] == "attendance"

    after = {
        s["student_code"]: s["values"]
        for s in client.get(f"/api/students?class_id={class_id}").json()["items"]
    }
    for code in before:
        # Fees and remarks untouched
        assert after[code]["fees"]["value_number"] == before[code]["fees"]["value_number"]
        assert after[code]["remarks"]["value_text"] == before[code]["remarks"]["value_text"]
        # Period filter returns Term 1 vs Term 2 cleanly
    term1 = client.get(f"/api/students?class_id={class_id}&period=Term+1").json()
    assert "Term 1" in term1["periods"] and "Term 2" in term1["periods"]
    assert term1["items"][0]["values"]["marks"]["period_label"] == "Term 1"


def test_scenario_c_extended_csv_creates_new_attributes_and_appears_everywhere(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    preview, commit = _upload_and_commit(
        client,
        class_id,
        "extended.csv",
        (SAMPLES_DIR / "extended.csv").read_bytes(),
        period_label="Term 1",
    )
    new_keys = {a["key"] for a in preview["new_attributes"]}
    assert new_keys == {"library_fine", "sports_grade"}
    assert commit["attributes_created"] == 2

    # Appears in GET /attributes
    attrs_res = client.get("/api/attributes")
    assert attrs_res.status_code == 200
    attr_keys = {a["key"] for a in attrs_res.json()["items"]}
    assert {"library_fine", "sports_grade"}.issubset(attr_keys)

    # Appears in GET /students
    students = client.get(f"/api/students?class_id={class_id}").json()["items"]
    first_student = students[0]
    assert "library_fine" in first_student["values"]
    assert "sports_grade" in first_student["values"]

    # Appears in GET /students/{id} profile
    profile = client.get(f"/api/students/{first_student['id']}").json()
    profile_keys = {p["key"] for p in profile["parameters"] if p["latest"] is not None}
    assert {"marks", "library_fine", "sports_grade"}.issubset(profile_keys)


def test_scenario_d_messy_csv_cleaning_dedup_unmatched_and_create_on_commit(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    prev_res = client.post(
        "/api/uploads",
        data={"class_id": str(class_id), "period_label": "Term 1"},
        files={"file": ("messy.csv", (SAMPLES_DIR / "messy.csv").read_bytes(), "text/csv")},
    )
    assert prev_res.status_code == 200
    preview = prev_res.json()

    assert preview["counts"]["unmatched_rows"] == 1
    assert preview["unmatched_rows"][0]["student_code"] == "STU999"
    assert any("last row wins" in w for w in preview["warnings"])
    assert any("outside 0-100%" in w for w in preview["warnings"])

    # Commit while creating the unmatched student STU999 and ignoring nothing
    commit_res = client.post(
        f"/api/uploads/{preview['upload_id']}/commit",
        json={"create_unmatched_rows": [preview["unmatched_rows"][0]["row_number"]]},
    )
    assert commit_res.status_code == 200
    assert commit_res.json()["students_created"] == 1

    students = {
        s["student_code"]: s["values"]
        for s in client.get(f"/api/students?class_id={class_id}&page_size=50").json()["items"]
    }
    # STU001 duplicate: last row wins (89%, ₹14,000, Updated note, 86)
    assert students["STU001"]["attendance"]["value_number"] == 89.0
    assert students["STU001"]["fees"]["value_number"] == 14000.0
    assert students["STU001"]["marks"]["value_number"] == 86.0
    # STU002: 12,000.50 parsed, '-' remark skipped
    assert students["STU002"]["fees"]["value_number"] == 12000.5
    assert "remarks" not in students["STU002"]
    # STU004: formula escaped
    assert students["STU004"]["remarks"]["value_text"] == "'=SUM(A1:A2)"
    # STU999 created and populated with a Telegram ID
    assert "STU999" in students
    assert students["STU999"]["marks"]["value_number"] == 82.0

    # Search by Telegram ID works on GET /api/students
    tg_search = client.get(f"/api/students?class_id={class_id}&search=PARENT-STU999").json()
    assert tg_search["total"] == 1
    assert tg_search["items"][0]["telegram_id"] == "PARENT-STU999"
    stu999_profile = client.get(f"/api/students/{tg_search['items'][0]['id']}").json()
    assert stu999_profile["telegram_id"] == "PARENT-STU999"


def test_scenario_e_pdf_matches_equivalent_csv(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    pdf_bytes = (SAMPLES_DIR / "marks_table.pdf").read_bytes()

    _, commit_pdf = _upload_and_commit(
        client, class_id, "marks_table.pdf", pdf_bytes, period_label="PDF"
    )
    pdf_students = {
        s["student_code"]: s["values"]["marks"]["value_number"]
        for s in client.get(f"/api/students?class_id={class_id}&period=PDF").json()["items"]
    }

    # Build equivalent CSV string from same values
    csv_lines = ["student_code,marks"] + [f"{code},{int(val)}" for code, val in sorted(pdf_students.items())]
    csv_bytes = "\n".join(csv_lines).encode("utf-8")

    _, commit_csv = _upload_and_commit(
        client, class_id, "marks_equiv.csv", csv_bytes, period_label="CSV"
    )
    csv_students = {
        s["student_code"]: s["values"]["marks"]["value_number"]
        for s in client.get(f"/api/students?class_id={class_id}&period=CSV").json()["items"]
    }

    assert commit_pdf["values_written"] == commit_csv["values_written"] == 20
    assert pdf_students == csv_students


def test_scenario_f_undo_removes_values_attributes_and_created_students(
    client: TestClient, db_session: Session
):
    class_id = _login_demo(client, db_session)
    preview, _ = _upload_and_commit(
        client,
        class_id,
        "extended.csv",
        (SAMPLES_DIR / "extended.csv").read_bytes(),
    )
    assert any(a["key"] == "library_fine" for a in client.get("/api/attributes").json()["items"])

    undo_res = client.post(f"/api/uploads/{preview['upload_id']}/undo")
    assert undo_res.status_code == 200
    assert undo_res.json()["status"] == "undone"
    assert undo_res.json()["attributes_deleted"] == 2

    attr_keys = {a["key"] for a in client.get("/api/attributes").json()["items"]}
    assert "library_fine" not in attr_keys
    assert "sports_grade" not in attr_keys

    students = client.get(f"/api/students?class_id={class_id}").json()["items"]
    assert all(s["values"] == {} for s in students)


def test_scenario_g_teacher_isolation_and_pagination_and_commit_overrides(
    client: TestClient, db_session: Session
):
    class_a_id = _login_demo(client, db_session)
    preview_a, _ = _upload_and_commit(
        client,
        class_a_id,
        "extended.csv",
        (SAMPLES_DIR / "extended.csv").read_bytes(),
    )

    # Check pagination on Teacher A's 20 students
    page1 = client.get(f"/api/students?class_id={class_a_id}&page=1&page_size=7").json()
    page3 = client.get(f"/api/students?class_id={class_a_id}&page=3&page_size=7").json()
    assert page1["total"] == 20
    assert page1["total_pages"] == 3
    assert len(page1["items"]) == 7
    assert len(page3["items"]) == 6

    student_a_id = page1["items"][0]["id"]

    # Register & switch cookie session to Teacher B
    reg_b = client.post(
        "/api/auth/register",
        json={"name": "Teacher B", "email": "teacherb@school.edu", "password": "password123"},
    )
    assert reg_b.status_code == 201

    assert client.get("/api/classes").json() == []
    assert client.get("/api/students").json()["total"] == 0
    assert client.get(f"/api/students?class_id={class_a_id}").status_code == 404
    assert client.get(f"/api/students/{student_a_id}").status_code == 404
    assert client.get(f"/api/uploads/{preview_a['upload_id']}").status_code == 404
    assert client.post(f"/api/uploads/{preview_a['upload_id']}/undo").status_code == 404
    assert client.post(f"/api/uploads/{preview_a['upload_id']}/commit", json={}).status_code == 404

    # Teacher B cannot see Teacher A's custom attributes
    b_attrs = {a["key"] for a in client.get("/api/attributes").json()["items"]}
    assert "library_fine" not in b_attrs

    # Teacher B creates own class + tests mapping override & ignored column
    cls_b = client.post("/api/classes", json={"name": "Grade 9", "section": "B"}).json()
    assert cls_b["id"] != class_a_id

    # Commit with ignored_columns + mapping_overrides on Teacher B
    csv_b = b"student_code,name,Custom Score,Unused Note\nB01,Student B,92,ignore me\n"
    prev_b = client.post(
        "/api/uploads",
        data={"class_id": str(cls_b["id"])},
        files={"file": ("b.csv", csv_b, "text/csv")},
    ).json()
    comm_b = client.post(
        f"/api/uploads/{prev_b['upload_id']}/commit",
        json={
            "mapping_overrides": {"custom_score": "marks"},
            "ignored_columns": ["unused_note"],
            "create_unmatched_rows": [1],
        },
    )
    assert comm_b.status_code == 200
    assert comm_b.json()["students_created"] == 1
    b_students = client.get(f"/api/students?class_id={cls_b['id']}").json()["items"]
    assert b_students[0]["values"]["marks"]["value_number"] == 92.0
    b_attrs_after = {a["key"] for a in client.get("/api/attributes").json()["items"]}
    assert "unused_note" not in b_attrs_after
