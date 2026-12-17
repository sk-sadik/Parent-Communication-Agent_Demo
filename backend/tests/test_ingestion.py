import io
from pathlib import Path

import pytest
from reportlab.pdfgen import canvas
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.ingestion.cleaner import clean_value
from app.ingestion.mapper import infer_type, map_columns
from app.ingestion.normalizer import (
    find_identity_column,
    match_students_and_deduplicate,
    normalize_header,
    normalize_headers,
)
from app.ingestion.reader import IngestionError, ScannedPDFError, read_file
from app.ingestion.service import build_preview, commit_upload, undo_upload
from app.llm.base import FakeProvider, LLMToolResponse, ToolCall
from app.models import AttributeDefinition, ClassRoom, Student, StudentValue, Teacher
from app.seed import CORE_ATTRIBUTES, seed_demo_data

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def _make_blank_pdf_bytes() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.showPage()
    c.save()
    return buf.getvalue()


def _make_text_only_pdf_bytes(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    y = 780
    for line in lines:
        c.drawString(50, y, line)
        y -= 20
    c.showPage()
    c.save()
    return buf.getvalue()


def test_fake_provider_tool_call_interface():
    provider = FakeProvider(
        tool_responses=[
            LLMToolResponse(
                tool_calls=[ToolCall(id="1", name="list_attributes", arguments={})]
            ),
            LLMToolResponse(text="Done."),
        ]
    )
    r1 = provider.tool_call("sys", [{"role": "user", "content": "hi"}], [{"name": "list_attributes"}])
    assert len(r1.tool_calls) == 1
    assert r1.tool_calls[0].name == "list_attributes"
    r2 = provider.tool_call("sys", [{"role": "user", "content": "hi"}], [])
    assert r2.text == "Done."
    assert len(provider.tool_call_history) == 2


def test_read_file_csv_delimiter_encoding_and_magic_bytes():
    # Semicolon-delimited cp1252 CSV with string-preserved leading zeros
    csv_text = "student_code;name;marks\n001;Aarav Mehta;85\n002;Diya Nair;92\n"
    parsed = read_file(csv_text.encode("cp1252"), "scores.csv")
    assert parsed.file_type == "csv"
    assert parsed.raw_headers == ["student_code", "name", "marks"]
    assert parsed.rows[0] == ["001", "Aarav Mehta", "85"]

    # Spoofed magic bytes rejected
    with pytest.raises(IngestionError, match="Invalid PDF"):
        read_file(b"not,a,pdf", "fake.pdf")

    with pytest.raises(IngestionError, match="binary"):
        read_file(b"%PDF-1.4\nfake", "spoofed.csv")

    # Size limit check
    oversized = b"a" * (settings.max_upload_bytes + 1)
    with pytest.raises(IngestionError, match="10 MB"):
        read_file(oversized, "huge.csv")


def test_read_file_pdf_table_scanned_and_llm_fallback():
    pdf_bytes = (SAMPLES_DIR / "marks_table.pdf").read_bytes()
    parsed = read_file(pdf_bytes, "marks_table.pdf")
    assert parsed.file_type == "pdf"
    assert parsed.raw_headers == ["student_code", "marks"]
    assert len(parsed.rows) == 20

    # Scanned PDF (no text layer)
    blank_pdf = _make_blank_pdf_bytes()
    with pytest.raises(
        ScannedPDFError,
        match="Scanned PDFs are not supported. Upload a text-based PDF or a CSV.",
    ):
        read_file(blank_pdf, "scanned.pdf")

    # Unstructured text PDF structured via LLM
    text_pdf = _make_text_only_pdf_bytes(
        ["Aarav Mehta scored 88 in math", "Diya Nair scored 94 in math"]
    )
    fake_llm = FakeProvider(
        pdf_rows=[
            {"name": "Aarav Mehta", "marks": "88"},
            {"name": "Diya Nair", "marks": "94"},
        ]
    )
    parsed_text = read_file(text_pdf, "notes.pdf", llm_provider=fake_llm)
    assert parsed_text.raw_headers == ["name", "marks"]
    assert parsed_text.rows == [["Aarav Mehta", "88"], ["Diya Nair", "94"]]


def test_normalize_headers_and_identity_and_deduplication(db_session: Session):
    assert normalize_header("  Att % ") == "att"
    assert normalize_header("Marks Obtained!!") == "marks_obtained"
    assert normalize_headers(["Student ID", "Marks", "Marks"]) == [
        "student_id",
        "marks",
        "marks_2",
    ]

    id_code = find_identity_column(["student_code", "name", "marks"])
    assert id_code.identity_col == "student_code"
    assert id_code.excluded_columns == {"student_code", "name"}

    id_name = find_identity_column(["full_name", "marks"])
    assert id_name.identity_col == "full_name"
    assert id_name.identity_kind == "name"

    seed_demo_data(db_session)
    students = db_session.scalars(select(Student)).all()
    # Add two students with identical full_name to test ambiguity
    classroom = db_session.scalar(select(ClassRoom))
    db_session.add(Student(class_id=classroom.id, student_code="STU098", full_name="Same Name"))
    db_session.add(Student(class_id=classroom.id, student_code="STU099", full_name="Same Name"))
    db_session.flush()
    students = db_session.scalars(select(Student)).all()

    match_res = match_students_and_deduplicate(
        rows=[
            ["Aarav Mehta", "70"],
            ["Aarav Mehta", "88"],  # duplicate: last row wins
            ["Same Name", "75"],    # ambiguous
            ["Nobody Here", "80"],  # unmatched
        ],
        norm_headers=["name", "marks"],
        identity=find_identity_column(["name", "marks"]),
        existing_students=students,
    )
    assert len(match_res.matched_rows) == 1
    assert match_res.matched_rows[0].values["marks"] == "88"
    assert any("last row wins" in w for w in match_res.warnings)
    assert len(match_res.unmatched_rows) == 2
    assert {u.reason for u in match_res.unmatched_rows} == {"ambiguous_name", "name_not_found"}


def test_map_columns_and_infer_type():
    existing_attrs = [
        {"key": c["key"], "label": c["key"].title(), "data_type": c["data_type"], "aliases": c["aliases"]}
        for c in CORE_ATTRIBUTES
    ]
    fake_llm = FakeProvider(column_suggestions={"behaviour_note": "remarks"})
    mappings = map_columns(
        raw_headers=["Marks Obtained", "Att %", "Attendanc", "Total Marks", "Max Marks", "Behaviour Note", "Library Fine"],
        norm_headers=["marks_obtained", "att", "attendanc", "total_marks", "max_marks", "behaviour_note", "library_fine"],
        excluded_columns=set(),
        sample_values_by_col={
            "marks_obtained": ["85", "90"],
            "att": ["90%", "95%"],
            "attendanc": ["88%", "91%"],
            "total_marks": ["100", "100"],
            "max_marks": ["100", "100"],
            "behaviour_note": ["Polite", "Helpful"],
            "library_fine": ["₹120", "₹0"],
        },
        existing_attributes=existing_attrs,
        llm_provider=fake_llm,
    )
    by_col = {m.column_key: m for m in mappings}
    assert by_col["marks_obtained"].status == "matched"
    assert by_col["marks_obtained"].target_attribute_key == "marks"
    assert by_col["att"].status == "matched"
    assert by_col["att"].target_attribute_key == "attendance"
    assert by_col["attendanc"].status == "suggested"
    assert by_col["attendanc"].target_attribute_key == "attendance"
    # Critical rule: total_marks / max_marks must be NEW, never matched to marks
    assert by_col["total_marks"].status == "new"
    assert by_col["max_marks"].status == "new"
    assert by_col["behaviour_note"].status == "suggested"
    assert by_col["behaviour_note"].target_attribute_key == "remarks"
    assert by_col["library_fine"].status == "new"
    assert by_col["library_fine"].data_type == "currency"

    assert infer_type(["85%", "90%"]) == "percentage"
    assert infer_type(["12,000.50", "120"]) == "number"
    assert infer_type(["₹12,000", "120"]) == "currency"
    assert infer_type(["₹12,000", "₹500"]) == "currency"
    assert infer_type(["2026-09-01", "15/09/2026"]) == "date"
    assert infer_type(["yes", "no"]) == "boolean"
    assert infer_type(["Good", "Needs practice"]) == "text"


def test_clean_value_rules():
    assert clean_value("  85% ", "percentage", "attendance", "Attendance", 1).value_number == 85.0
    assert clean_value("₹12,000", "currency", "fees", "Fees", 1).value_number == 12000.0
    assert clean_value("12,000.50", "currency", "fees", "Fees", 1).value_number == 12000.5
    assert clean_value("15/09/2026", "date", "exam_date", "Exam Date", 1).value_text == "2026-09-15"

    for blank in ("", " ", "-", "NA", "N/A", "na"):
        assert clean_value(blank, "text", "remarks", "Remarks", 1).skip is True

    # Formula injection protection
    for payload in ("=SUM(A1)", "+1+1", "-2+3", "@cmd"):
        cleaned = clean_value(payload, "text", "remarks", "Remarks", 1)
        assert cleaned.value_text == f"'{payload}"

    # Out-of-range produces warning, not failure
    oor = clean_value("108%", "percentage", "attendance", "Attendance", 4)
    assert oor.value_number == 108.0
    assert oor.warning is not None and "outside 0-100%" in oor.warning


def test_preview_commit_and_undo_with_shared_attribute_and_student_cleanup(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))
    seed_data = seed_demo_data(db_session)
    teacher_id = seed_data["teacher_id"]
    class_id = seed_data["class_id"]

    # Upload 1 creates new attribute 'library_fine' AND new student STU999
    messy_bytes = (SAMPLES_DIR / "messy.csv").read_bytes()
    preview1 = build_preview(
        db=db_session,
        teacher_id=teacher_id,
        class_id=class_id,
        filename="messy.csv",
        file_bytes=messy_bytes,
        period_label="Term 1",
    )
    assert preview1["counts"]["unmatched_rows"] == 1
    assert any("last row wins" in w for w in preview1["warnings"])
    # Disk file saved
    saved_files = list((tmp_path / "uploads").iterdir())
    assert len(saved_files) == 1

    # Preview writes nothing to student_values
    assert db_session.scalars(select(StudentValue)).all() == []

    # Commit creating STU999
    unmatched_row_num = preview1["unmatched_rows"][0]["row_number"]
    commit1 = commit_upload(
        db=db_session,
        teacher_id=teacher_id,
        upload_id=preview1["upload_id"],
        create_unmatched_rows=[{"row_number": unmatched_row_num}],
    )
    assert commit1["students_created"] == 1
    stu999 = db_session.scalar(select(Student).where(Student.student_code == "STU999"))
    assert stu999 is not None and stu999.created_by_upload_id == preview1["upload_id"]

    # Upload 2: extended.csv creates 'library_fine' & 'sports_grade'
    ext_bytes = (SAMPLES_DIR / "extended.csv").read_bytes()
    preview2 = build_preview(
        db=db_session,
        teacher_id=teacher_id,
        class_id=class_id,
        filename="extended.csv",
        file_bytes=ext_bytes,
    )
    commit2 = commit_upload(db=db_session, teacher_id=teacher_id, upload_id=preview2["upload_id"])
    assert commit2["attributes_created"] == 2

    # Upload 3: another upload referencing library_fine before undoing upload 2
    csv3 = b"student_code,Library Fine\nSTU001,200\n"
    preview3 = build_preview(
        db=db_session,
        teacher_id=teacher_id,
        class_id=class_id,
        filename="extra_fine.csv",
        file_bytes=csv3,
    )
    commit_upload(db=db_session, teacher_id=teacher_id, upload_id=preview3["upload_id"])

    # Undo upload 2: library_fine must STAY (referenced by upload 3), sports_grade must be DELETED
    undo2 = undo_upload(db=db_session, teacher_id=teacher_id, upload_id=preview2["upload_id"])
    assert undo2["attributes_deleted"] == 1
    remaining_keys = {
        a.key
        for a in db_session.scalars(
            select(AttributeDefinition).where(AttributeDefinition.teacher_id == teacher_id)
        ).all()
    }
    assert "library_fine" in remaining_keys
    assert "sports_grade" not in remaining_keys

    # Undo upload 1: STU999 has no other values -> STU999 must be DELETED
    undo1 = undo_upload(db=db_session, teacher_id=teacher_id, upload_id=preview1["upload_id"])
    assert undo1["students_deleted"] == 1
    assert db_session.scalar(select(Student).where(Student.student_code == "STU999")) is None
