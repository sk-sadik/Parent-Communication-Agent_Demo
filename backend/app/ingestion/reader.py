import csv
import io
import re
from dataclasses import dataclass
from pathlib import Path

import chardet
import pandas as pd
import pdfplumber

from app.config import settings
from app.llm.base import LLMProvider


class IngestionError(Exception):
    """Base error raised when an uploaded file cannot be parsed."""


class ScannedPDFError(IngestionError):
    """Raised when a PDF contains no text layer."""


@dataclass
class ParsedFile:
    file_type: str  # "csv" or "pdf"
    raw_headers: list[str]
    rows: list[list[str]]  # positional string cells matching raw_headers


BINARY_SIGNATURES = (
    b"%PDF-",
    b"\x89PNG\r\n\x1a\n",
    b"PK\x03\x04",
    b"PK\x05\x06",
    b"\xff\xd8\xff",
    b"GIF87a",
    b"GIF89a",
    b"MZ",
    b"\x7fELF",
)


def validate_file_content(file_bytes: bytes, filename: str) -> str:
    """Validate size and magic bytes, returning normalized file_type ('csv' or 'pdf')."""
    if not file_bytes:
        raise IngestionError("Uploaded file is empty.")
    if len(file_bytes) > settings.max_upload_bytes:
        raise IngestionError("File exceeds the 10 MB size limit.")

    ext = Path(filename or "").suffix.lower()
    if ext not in {".csv", ".pdf"}:
        raise IngestionError("Unsupported file type. Upload a CSV or text-based PDF.")

    header = file_bytes[:1024]
    if ext == ".pdf":
        if b"%PDF-" not in header:
            raise IngestionError("Invalid PDF file: missing PDF magic bytes.")
        return "pdf"

    # CSV validation: reject known binary headers and unexpected NUL bytes (unless UTF-16 BOM)
    for sig in BINARY_SIGNATURES:
        if file_bytes.startswith(sig):
            raise IngestionError("Invalid CSV file: binary content detected.")

    has_utf16_bom = file_bytes.startswith((b"\xff\xfe", b"\xfe\xff"))
    if not has_utf16_bom and b"\x00" in file_bytes[:4096]:
        raise IngestionError("Invalid CSV file: binary NUL bytes detected.")

    return "csv"


def _decode_csv_bytes(file_bytes: bytes) -> str:
    detected = chardet.detect(file_bytes)
    candidates: list[str] = []
    if detected and detected.get("encoding") and (detected.get("confidence") or 0) >= 0.5:
        candidates.append(str(detected["encoding"]))
    candidates.extend(["utf-8-sig", "utf-8", "cp1252", "latin-1"])

    for enc in candidates:
        try:
            return file_bytes.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue
    raise IngestionError("Could not decode CSV text encoding.")


def _detect_csv_delimiter(text: str) -> str:
    sample_lines = [line for line in text.splitlines()[:10] if line.strip()]
    sample = "\n".join(sample_lines)
    if not sample:
        return ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        return dialect.delimiter
    except csv.Error:
        first = sample_lines[0]
        for delim in (",", ";", "\t", "|"):
            if delim in first:
                return delim
        return ","


def _read_csv(file_bytes: bytes) -> ParsedFile:
    text = _decode_csv_bytes(file_bytes)
    if not text.strip():
        raise IngestionError("CSV file contains no data.")

    delimiter = _detect_csv_delimiter(text)
    try:
        df = pd.read_csv(
            io.StringIO(text),
            sep=delimiter,
            dtype=str,
            keep_default_na=False,
        )
    except Exception as exc:
        raise IngestionError(f"Failed to parse CSV: {exc}") from exc

    raw_headers = [str(c) for c in df.columns.tolist()]
    if not raw_headers:
        raise IngestionError("CSV file has no header row.")

    rows = [["" if cell is None else str(cell) for cell in row] for row in df.values.tolist()]
    return ParsedFile(file_type="csv", raw_headers=raw_headers, rows=rows)


def _clean_pdf_cell(cell: str | None) -> str:
    if cell is None:
        return ""
    return re.sub(r"\s+", " ", str(cell)).strip()


def _parse_text_lines_fallback(lines: list[str]) -> tuple[list[str], list[list[str]]] | None:
    non_empty = [line.strip() for line in lines if line.strip()]
    if len(non_empty) < 2:
        return None
    split_rows = [re.split(r"\s{2,}|\t|\|", line) for line in non_empty]
    col_counts = [len(r) for r in split_rows]
    if max(col_counts) < 2:
        return None
    header_len = col_counts[0]
    matching = [r for r in split_rows[1:] if len(r) == header_len]
    if not matching:
        return None
    return split_rows[0], matching


def _read_pdf(file_bytes: bytes, llm_provider: LLMProvider | None = None) -> ParsedFile:
    tables_rows: list[list[str]] = []
    text_lines: list[str] = []

    try:
        with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
            for page in pdf.pages:
                extracted_tables = page.extract_tables() or []
                for table in extracted_tables:
                    for row in table or []:
                        cleaned = [_clean_pdf_cell(c) for c in row]
                        if any(cleaned):
                            tables_rows.append(cleaned)

                page_text = page.extract_text() or ""
                for line in page_text.splitlines():
                    if line.strip():
                        text_lines.append(line.strip())
    except Exception as exc:
        raise IngestionError(f"Failed to read PDF: {exc}") from exc

    if tables_rows:
        raw_headers = tables_rows[0]
        width = len(raw_headers)
        data_rows: list[list[str]] = []
        for row in tables_rows[1:]:
            padded = (row + [""] * width)[:width]
            # Skip repeated header rows across multi-page PDF tables
            if [c.strip().lower() for c in padded] == [h.strip().lower() for h in raw_headers]:
                continue
            data_rows.append(padded)
        return ParsedFile(file_type="pdf", raw_headers=raw_headers, rows=data_rows)

    if not text_lines:
        raise ScannedPDFError(
            "Scanned PDFs are not supported. Upload a text-based PDF or a CSV."
        )

    if llm_provider is not None:
        structured = llm_provider.structure_pdf_lines(text_lines)
        if structured:
            headers = list(structured[0].keys())
            rows = [[str(item.get(h, "")) for h in headers] for item in structured]
            return ParsedFile(file_type="pdf", raw_headers=headers, rows=rows)

    fallback = _parse_text_lines_fallback(text_lines)
    if fallback is not None:
        raw_headers, data_rows = fallback
        return ParsedFile(file_type="pdf", raw_headers=raw_headers, rows=data_rows)

    raise IngestionError(
        "No table could be extracted from the PDF text. Upload a table-based PDF or CSV."
    )


def read_file(
    file_bytes: bytes,
    filename: str,
    llm_provider: LLMProvider | None = None,
) -> ParsedFile:
    """Validate file content (magic bytes + size) and parse CSV or PDF into string cells."""
    file_type = validate_file_content(file_bytes, filename)
    if file_type == "csv":
        return _read_csv(file_bytes)
    return _read_pdf(file_bytes, llm_provider=llm_provider)
