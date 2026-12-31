---
name: glossary
description: Make a glossary of the terms a PDF uses.
metadata:
  title: Glossary
  title-ko: 용어집
  description-ko: PDF에 나오는 용어 풀이
  needs: document
---
Make a glossary of {document}: the terms a reader needs, each explained as the document uses it.

1. Read it with pdfcat_outline and pdfcat_read_page (10 pages at a time: all of it, or its first sections and where terms are defined, for a long one). pdfcat_search finds where a term is first used.
2. Pick the terms: technical words, abbreviations, names of methods and measures; leave out everyday words.
3. For each: the term (with its full form for an abbreviation), one or two sentences as the document means it, and the page where it's defined or first used ("p. 4").
4. Sort them alphabetically (in the document's language), as a list.

The person's wishes, if any (how many, which kind): {input}
