---
name: even-pages
description: Put the even pages of a PDF into a new document.
metadata:
  title: Even pages
  title-ko: 짝수쪽
  description-ko: 짝수 쪽만 새 문서로
  needs: document
---
Put the even pages of {document} into a new document, open in pdfcat, leaving it as it is.

Use pdfcat_extract with pages "even" on it (its file as the context gives it: a handle "open:…" or its id). Don't list the page numbers: say "even".
Then say how many pages the new document has, and its name.

The person's wishes, if any (a name for it): {input}
