from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.config import settings
from app.ingestion.service import build_preview, commit_upload
from app.seed import seed_demo_data
from app.telegram_bot import handle_telegram_message

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def test_telegram_link_and_query_flow(
    db_session: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "upload_storage_dir", str(tmp_path / "uploads"))
    seed = seed_demo_data(db_session)

    # Upload full.csv so STU001 has marks, attendance, fees, remarks
    preview = build_preview(
        db=db_session,
        teacher_id=seed["teacher_id"],
        class_id=seed["class_id"],
        filename="full.csv",
        file_bytes=(SAMPLES_DIR / "full.csv").read_bytes(),
        period_label="Term 1",
    )
    commit_upload(db=db_session, teacher_id=seed["teacher_id"], upload_id=preview["upload_id"])

    # Before linking
    unlinked = handle_telegram_message(db_session, chat_id=999001, text="/summary")
    assert "not linked" in unlinked.lower()

    # Invalid code
    bad = handle_telegram_message(db_session, chat_id=999001, text="/start PARENT-BAD")
    assert "not found" in bad.lower()

    # Valid /start PARENT-STU001
    ok = handle_telegram_message(db_session, chat_id=999001, text="/start parent-stu001")
    assert "Linked to Aarav Mehta (STU001" in ok

    # Summary returns all stored values for Aarav Mehta only
    summary = handle_telegram_message(db_session, chat_id=999001, text="/summary")
    assert "Aarav Mehta (STU001" in summary
    assert "Attendance:" in summary
    assert "Marks:" in summary
    assert "Diya Nair" not in summary

    # Specific keyword query works without API key
    marks_reply = handle_telegram_message(db_session, chat_id=999001, text="what are marks?")
    assert "Marks:" in marks_reply
    assert "Fees:" not in marks_reply

    # Unlink
    unlink_reply = handle_telegram_message(db_session, chat_id=999001, text="/unlink")
    assert "Unlinked" in unlink_reply
    after_unlink = handle_telegram_message(db_session, chat_id=999001, text="/summary")
    assert "not linked" in after_unlink.lower()
