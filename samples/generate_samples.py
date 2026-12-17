"""Generate the 5 sample files in /samples for testing and manual demos."""
import csv
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet

SAMPLES_DIR = Path(__file__).resolve().parent

STUDENTS = [
    ("STU001", "Aarav Mehta"),
    ("STU002", "Diya Nair"),
    ("STU003", "Rohan Kulkarni"),
    ("STU004", "Priya Deshmukh"),
    ("STU005", "Kabir Verma"),
    ("STU006", "Sneha Iyer"),
    ("STU007", "Aditya Joshi"),
    ("STU008", "Meera Krishnan"),
    ("STU009", "Vivaan Gupta"),
    ("STU010", "Ishita Bose"),
    ("STU011", "Arjun Malhotra"),
    ("STU012", "Kavya Reddy"),
    ("STU013", "Siddharth Menon"),
    ("STU014", "Neha Chatterjee"),
    ("STU015", "Pranav Patil"),
    ("STU016", "Anjali Bansal"),
    ("STU017", "Devansh Kapoor"),
    ("STU018", "Riya Sengupta"),
    ("STU019", "Karan Bhatia"),
    ("STU020", "Tanvi Kulkarni"),
]


def write_full_csv() -> None:
    path = SAMPLES_DIR / "full.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["student_code", "name", "attendance", "fees", "remarks", "marks"])
        for i, (code, name) in enumerate(STUDENTS):
            att = 82 + (i % 17)
            fees = 15000 + (i % 4) * 1500
            remark = "Consistent progress" if i % 2 == 0 else "Needs extra practice in math"
            marks = 68 + (i * 3) % 31
            w.writerow([code, name, att, fees, remark, marks])


def write_partial_csv() -> None:
    path = SAMPLES_DIR / "partial.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["student_code", "Marks Obtained", "Att %"])
        for i, (code, _name) in enumerate(STUDENTS):
            marks = 74 + (i * 2) % 25
            att = f"{85 + (i % 15)}%"
            w.writerow([code, marks, att])


def write_extended_csv() -> None:
    path = SAMPLES_DIR / "extended.csv"
    fines = [0, 120, 25, 75, 0, 60, 15, 0, 95, 0, 40, 150, 0, 30, 55, 0, 10, 80, 0, 45]
    grades = ["A", "B+", "A+", "B", "A", "A-", "B+", "A", "C+", "A+", "B", "A-", "A", "B+", "B", "A+", "A-", "B+", "A", "B"]
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["student_code", "name", "marks", "Library Fine", "Sports Grade"])
        for i, (code, name) in enumerate(STUDENTS):
            marks = 70 + (i * 3) % 29
            w.writerow([code, name, marks, fines[i], grades[i]])


def write_messy_csv() -> None:
    path = SAMPLES_DIR / "messy.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["student_code", "name", "attendance", "fees", "remarks", "marks"])
        w.writerow(["STU001", "Aarav Mehta", "85%", "₹12,000", "Initial note", "70"])
        w.writerow(["STU002", "Diya Nair", "92%", "12,000.50", "-", "88"])
        w.writerow(["STU003", "Rohan Kulkarni", "N/A", "₹15,500", "NA", "76"])
        w.writerow(["STU004", "Priya Deshmukh", "105%", "", "=SUM(A1:A2)", "91"])
        # Duplicate row for STU001 (last row wins)
        w.writerow(["STU001", "Aarav Mehta", "89%", "₹14,000", "Updated note", "86"])
        # Student not in the class
        w.writerow(["STU999", "Vikram Rao", "90%", "₹12,000", "Transfer student", "82"])


def write_marks_table_pdf() -> None:
    path = SAMPLES_DIR / "marks_table.pdf"
    doc = SimpleDocTemplate(str(path), pagesize=A4)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("Grade 10 - Section A: Term Assessment Marks", styles["Heading2"]),
        Spacer(1, 12),
    ]
    data = [["student_code", "marks"]]
    for i, (code, _name) in enumerate(STUDENTS):
        marks = 72 + (i * 3) % 27
        data.append([code, str(marks)])

    table = Table(data, colWidths=[160, 120], repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F3A5F")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("ALIGN", (1, 1), (1, -1), "RIGHT"),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(table)
    doc.build(elements)


def main() -> None:
    write_full_csv()
    write_partial_csv()
    write_extended_csv()
    write_messy_csv()
    write_marks_table_pdf()
    print(f"Generated sample files in {SAMPLES_DIR}")


if __name__ == "__main__":
    main()
