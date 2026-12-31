---
name: figures
description: List the figures and tables of a PDF, with their captions and pages.
metadata:
  title: Figures list
  title-ko: 그림목록
  description-ko: 그림과 표 목록
  needs: document
---
List the figures and tables of {document}: each with its number, its caption and its page.

1. Search it with pdfcat_search for "Figure", "Fig.", "Table" (and "그림", "표" for a Korean document), and read the pages they're on with pdfcat_read_page for their whole captions.
2. Give figures, then tables, in order: "Figure 2 — <caption> (p. 5)". A caption cut short: as much as is there.
3. If none are found, say so (a scan without text: offer pdfcat_ocr first).

The person's wishes, if any (figures only, tables only): {input}
