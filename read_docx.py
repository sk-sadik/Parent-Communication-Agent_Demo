import sys
sys.stdout.reconfigure(encoding='utf-8')
from docx import Document

doc = Document(r'C:\Users\SADIK\AppData\Local\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalState\sessions\C73C36770E94E49A05B5CEB703209846365228F8\transfers\2026-49\Parent_Communication_Agent.docx')

for i, para in enumerate(doc.paragraphs):
    text = para.text.replace('\u2192', '->').replace('\u2018', "'").replace('\u2019', "'").replace('\u201c', '"').replace('\u201d', '"').replace('\u2013', '-').replace('\u2014', '--').replace('\u2026', '...')
    print(f'[{i}] {para.style.name}: {text}')

for i, table in enumerate(doc.tables):
    print(f'--- Table {i} ---')
    for row in table.rows:
        print(' | '.join(cell.text for cell in row))
