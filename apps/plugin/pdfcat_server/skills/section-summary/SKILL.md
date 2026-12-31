---
name: section-summary
description: Summarize each section of a PDF.
metadata:
  title: Section summaries
  title-ko: 절별요약
  description-ko: PDF의 절마다 요약
  needs: document
---
Summarize {document} section by section.

1. Get its outline with pdfcat_outline. If it has none, find the section headings by reading its first pages with pdfcat_read_page (10 pages at a time) and searching for words like "Introduction", "Method", "Results", "Conclusion" with pdfcat_search.
2. For each section, read its pages with pdfcat_read_page and write two to four sentences: what it says, its main point, and its pages ("pp. 3–5").
3. Give them in the order of the document, each headed by the section's title.

Only what's in the document: say so if a section can't be read (a scan without text: offer pdfcat_ocr first).

The person's wishes, if any (which sections, how long): {input}
