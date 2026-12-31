---
name: tables-to-xlsx
description: Take the tables of a PDF out into an Excel file.
metadata:
  title: Tables to Excel
  title-ko: 표추출
  description-ko: 표를 엑셀 파일로
  needs: document
---
Take the tables of {document} out into an Excel file, beside it in dbcat.

1. Find the pages with tables: pdfcat_search for "Table" (and "표"), or the pages the person names below.
2. Export those pages with pdfcat_export_as, format "xlsx", pages as found (numbers here are right: they're this document's own pages, not a pipeline's).
3. Say the new file's name and which pages' tables are in it. A scan without text has no tables to take out: offer pdfcat_ocr first.

The person's wishes, if any (which tables or pages): {input}
