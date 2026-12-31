---
name: odd-pages
description: Put the odd pages of a PDF into a new document.
metadata:
  title: Odd pages
  title-ko: 홀수쪽
  description-ko: 홀수 쪽만 새 문서로
  needs: document
---
Put the odd pages of {document} into a new document, open in pdfcat, leaving it as it is.

Use pdfcat_extract with pages "odd" on it (its file as the context gives it: a handle "open:…" or its id). Don't list the page numbers: say "odd".
Then say how many pages the new document has, and its name.

The person's wishes, if any (a name for it): {input}
