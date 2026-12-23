"""A reference cited in a PDF, looked up in the person's bibcat library (task 109, 5): through bibcat's own tools on this server
(core.tools, as askcat calls them), never a copy of its code. pdfcat's page sends what one entry of the PDF's list of references says
(its title, authors, year, DOI or arXiv number; nothing else of the PDF), and is told whether the library has it.

- POST /api/pdfcat/cite/find {title, authors, year, doi, arxiv}: bibcat_find, by its DOI first, else by words of its title; a match is
  the same DOI, or the same title (near enough) and year. {bibcat: true, there: [references], add}; {bibcat: false} where bibcat isn't
  on the server, is turned off, or has no such tool (answered, not a 404, so no page logs it as a failure): the page then shows nothing
  of this.
- POST /api/pdfcat/cite/card {ids, lang}: what bibcat_add would do, in bibcat's own words (its approval card), for the page to ask first.
- POST /api/pdfcat/cite/add {ids, lang}: bibcat_add, once the person has said yes to that card. Only by a DOI or an arXiv number: that's
  all bibcat's add takes."""
import difflib
import re
import unicodedata

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from corecat import ToolError

from .plugin import app

BY = 'pdfcat'
WORDS_MOST = 6          # (words of a title bibcat is asked for: each must be in what it has, so a few, the longest)
ALIKE = 0.9             # (titles as alike as this are one: a word broken at a line's end, a dash)
IDS_MOST = 10           # (bibcat's add: at most 10 at once)


def _plain(s) -> str:
    s = unicodedata.normalize('NFKD', str(s or ''))
    return ''.join(c for c in s if not unicodedata.combining(c)).casefold()


def _letters(s) -> str:
    return re.sub(r'[\W_]+', '', _plain(s))


def _doi(s) -> str:
    s = str(s or '').strip()
    s = re.sub(r'^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)', '', s, flags=re.I)
    return s.lower() if re.match(r'^10\.\d{4,9}/\S+$', s) else ''


def _arxiv(s) -> str:
    s = str(s or '').strip()
    return s if re.match(r'^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?/\d{7})(?:v\d+)?$', s, flags=re.I) else ''


def _text(body, key, most=600) -> str:
    v = body.get(key) if isinstance(body, dict) else None
    return re.sub(r'\s+', ' ', v).strip()[:most] if isinstance(v, str) else ''


def _lang(body) -> str:
    return 'ko' if _text(body, 'lang', 10).startswith('ko') else 'en'


async def _call(core, user, tool, args, lang='en'):
    try:
        with await core.tools.acall(user, 'bibcat', tool, args, by=BY, lang=lang) as r:
            return r.data if r.data is not None else r.text
    except ToolError as e:
        raise _http(e) from None


def _http(e: ToolError) -> HTTPException:
    if e.code == 'no-tool':
        return HTTPException(404, 'no-bibcat')
    return HTTPException({'bad-args': 400, 'not-found': 404, 'not-allowed': 403, 'busy': 429, 'timeout': 504}.get(e.code, 502),
                         {'code': e.code, 'message': e.message[:300]})


def _has(core, user, tool) -> bool:
    try:
        core.tools.spec(user, 'bibcat', tool)
        return True
    except ToolError:
        return False


def _title_words(title: str) -> str:
    """The longest words of a title, as bibcat looks for them (each in what it has: so no punctuation that it might not have)"""
    words = [w for w in re.split(r'[^\w]+', _plain(title)) if len(w) > 2 and not w.isdigit()]
    seen, out = set(), []
    for w in sorted(words, key=len, reverse=True):
        if w not in seen:
            seen.add(w); out.append(w)
    return ' '.join(out[:WORDS_MOST])


def _same(asked: dict, ref: dict) -> bool:
    """One of bibcat's references is the one cited: the same DOI; else the same title, near enough, and the same year where both say (a preprint and its paper: one)"""
    doi, theirs = asked['doi'], _doi(ref.get('doi'))
    if doi and doi == theirs:
        return True
    if asked['arxiv'] and theirs and theirs == f'10.48550/arxiv.{asked["arxiv"].lower()}':
        return True
    a, b = _letters(asked['title']), _letters(ref.get('title'))
    if len(a) < 8 or len(b) < 8:
        return False
    if a != b and difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() < ALIKE:
        return False
    year, theirs_year = asked['year'], str(ref.get('year') or '')
    return not (year and theirs_year) or abs(int(year) - int(theirs_year)) <= 1


def _shown(ref: dict) -> dict:
    return {k: ref.get(k) for k in ('id', 'title', 'authors', 'year', 'venue', 'doi', 'has_pdf') if k in ref}


@app.route.post('/cite/find', max_body=16 * 1024)
async def cite_find(user, body, core):
    if not _has(core, user, 'find'):
        return {'bibcat': False}
    asked = {'title': _text(body, 'title'), 'doi': _doi(_text(body, 'doi')), 'arxiv': _arxiv(_text(body, 'arxiv', 40)),
             'year': (re.match(r'^(?:19|20)\d\d', _text(body, 'year', 10)) or [''])[0]}
    if not (asked['title'] or asked['doi'] or asked['arxiv']):
        raise HTTPException(400, 'nothing to look it up by')
    there: list[dict] = []
    tries = [w for w in (asked['doi'], asked['arxiv'] and f'arxiv.{asked["arxiv"]}', _title_words(asked['title'])) if w]
    for words in tries:
        said = await _call(core, user, 'find', {'words': words})
        refs = said.get('references') if isinstance(said, dict) else None
        there = [_shown(r) for r in refs or [] if isinstance(r, dict) and _same(asked, r)]
        if there:
            break
    return {'bibcat': True, 'there': there, 'add': _has(core, user, 'add') and bool(asked['doi'] or asked['arxiv'])}


def _ids(body) -> list[str]:
    ids = body.get('ids') if isinstance(body, dict) else None
    ids = [x.strip() for x in ids if isinstance(x, str) and x.strip()] if isinstance(ids, list) else []
    if not 0 < len(ids) <= IDS_MOST or not all(_doi(x) or _arxiv(x) for x in ids):
        raise HTTPException(400, 'ids: one to ten DOIs or arXiv numbers')
    return ids


@app.route.post('/cite/card', max_body=16 * 1024)
async def cite_card(user, body, core):
    ids = _ids(body)
    try:
        # (bibcat words it from what it finds of each: it may ask elsewhere, so not in the server's loop)
        return {'card': await run_in_threadpool(core.tools.card, user, 'bibcat', 'add', {'ids': ids}, _lang(body))}
    except ToolError as e:
        raise _http(e) from None


@app.route.post('/cite/add', max_body=16 * 1024)
async def cite_add(user, body, core):
    said = await _call(core, user, 'add', {'ids': _ids(body)}, _lang(body))
    return said if isinstance(said, dict) else {'text': said}
