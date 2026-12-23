"""Each PDF's text cut into passages, for the bookshelf's index (index.py): one of pdfwork's jobs, so it runs in pdfwork's process of its
own, with its limits, never in the server. A passage is within one page (so what's found is said by its page), about PASSAGE characters,
cut at the end of a sentence where there's one, the next starting a little before (OVERLAP: words cut apart are found in one of the two).

    job: {'op': 'passages', 'in': [paths], 'pages_most'?, 'chars_most'?}
    ->   [{'pages', 'passages': [[page, text], ...], 'cut': whether it stopped at a limit} | {'error': 'locked' | 'failed'}] (one each)"""
import re

import pypdfium2 as pdfium

PASSAGE = 900          # (characters, about: a paragraph or two, enough for a model to read it as it is)
OVERLAP = 150          # (characters the next begins before the end of the last)
PAGES_MOST = 1500      # (pages of a file read, at most)
CHARS_MOST = 400_000   # (characters of a file kept, at most: a long book's first 250 pages or so)
_END = re.compile(r'[.!?。？！](?:["”’)\]]*)\s')


def _flat(s: str) -> str:
    return re.sub(r'\s+', ' ', s.replace('\ufffe', '').replace('\x02', '')).strip()


def pieces(text: str, size: int = PASSAGE, overlap: int = OVERLAP) -> list[str]:
    """A page's text in passages of about `size` characters, each from where the last one's last `overlap` began"""
    if len(text) <= size:
        return [text] if text else []
    out, start = [], 0
    while start < len(text):
        end = min(len(text), start + size)
        if end < len(text):
            # (at a sentence's end in its last 40%, else at a space, else where it is)
            ends = [m.end() for m in _END.finditer(text, start + int(size * 0.6), end)]
            if ends:
                end = ends[-1]
            else:
                space = text.rfind(' ', start + int(size * 0.6), end)
                end = space if space > 0 else end
        out.append(text[start:end].strip())
        if end >= len(text):
            break
        nxt = max(start + 1, end - overlap)
        space = text.find(' ', nxt, end)  # (from a word's start)
        start = space + 1 if space >= 0 else nxt
    return [p for p in out if p]


def passages(job):
    pages_most, chars_most = job.get('pages_most', PAGES_MOST), job.get('chars_most', CHARS_MOST)
    out = []
    for path in job['in']:
        try:
            doc = pdfium.PdfDocument(path)
        except pdfium.PdfiumError as e:
            out.append({'error': 'locked' if 'password' in str(e).lower() else 'failed'})
            continue
        kept, chars, full = [], 0, False
        for i in range(min(len(doc), pages_most)):
            page = doc[i]
            text = _flat(page.get_textpage().get_text_range())
            page.close()
            for p in pieces(text):
                if chars + len(p) > chars_most:
                    full = True
                    break
                kept.append([i + 1, p])
                chars += len(p)
            if full:
                break
        out.append({'pages': len(doc), 'passages': kept, 'cut': full or len(doc) > pages_most})
        doc.close()
    return out
