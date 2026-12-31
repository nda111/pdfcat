---
name: add-to-bibcat
description: Add the paper a PDF is to the person's bibcat library.
metadata:
  title: Add to bibcat
  title-ko: 서지추가
  description-ko: 이 논문을 bibcat에 추가
  needs: document
---
Add the paper {document} is to the person's bibcat library.

1. Get its BibTeX with pdfcat_bibtex (from what's written in it). If its DOI or arXiv number isn't there, or the entry looks thin, ask pdfcat_look_up_bibtex for a better one (that sends its title or DOI to Crossref, DataCite or Semantic Scholar: the person is asked).
2. Add it with bibcat_add (by its DOI or arXiv number if it has one, else the BibTeX text).
3. Say what was added: its title, authors and year.

The person's wishes, if any (a collection, a tag): {input}
