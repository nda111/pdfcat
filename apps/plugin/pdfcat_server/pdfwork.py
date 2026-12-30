"""The PDF work of pdfcat's tools for askcat, in a process of its own (`python -I -m pdfcat_server.pdfwork`), with limits on its memory
and time set by the plugin, as corecat's small pictures are made: a PDF is someone's file, maybe made to break what reads it, so it's
never opened in the server itself. It reads one job, as JSON, from stdin, and writes one answer, as JSON, to stdout:
{'ok': ...} or {'error': code, 'message': ...}. What it makes (a PDF) it writes where the job says.

It reads with PDFium (pypdfium2, corecat-server's own dependency, for small pictures): no other PDF library on the server."""
import ctypes
import json
import re
import sys
import unicodedata

import pypdfium2 as pdfium
import pypdfium2.raw as c

HITS_MOST = 200     # (search: places found, at most, in all)
AROUND = 70         # (search: characters each side of what's found)
ANNOTS_MOST = 500   # (annotations: at most, in all)
SUBTYPES = {c.FPDF_ANNOT_TEXT: 'note', c.FPDF_ANNOT_FREETEXT: 'text box', c.FPDF_ANNOT_HIGHLIGHT: 'highlight',
            c.FPDF_ANNOT_UNDERLINE: 'underline', c.FPDF_ANNOT_SQUIGGLY: 'squiggly', c.FPDF_ANNOT_STRIKEOUT: 'strikeout',
            c.FPDF_ANNOT_SQUARE: 'square', c.FPDF_ANNOT_CIRCLE: 'circle', c.FPDF_ANNOT_INK: 'ink', c.FPDF_ANNOT_LINE: 'line',
            c.FPDF_ANNOT_STAMP: 'stamp', c.FPDF_ANNOT_POLYGON: 'polygon', c.FPDF_ANNOT_POLYLINE: 'polyline'}
COLORS = {'yellow': (255, 214, 0), 'green': (94, 214, 102), 'blue': (92, 168, 255), 'pink': (255, 128, 192), 'red': (230, 60, 50)}
BY = 'askcat'  # (who an annotation made here is said to be by)
PICTURE_MOST = 4 * 1024 * 1024 - 64 * 1024  # (render: bytes of one picture, at most: corecat's 4 MB, with room)
PIXELS_MOST = 2048 * 2048 * 2                # (render: pixels of one picture, at most)


class Fail(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message


def _open(path):
    try:
        return pdfium.PdfDocument(path)
    except pdfium.PdfiumError as e:
        if 'password' in str(e).lower():
            raise Fail('locked', 'It has a password: open it in pdfcat, with its password, to read it.') from None
        raise Fail('failed', 'It could not be read as a PDF.') from None


def _flat(s: str) -> str:
    return re.sub(r'\s+', ' ', s.replace('\ufffe', '').replace('\x02', '')).strip()


def _string(annot, key: str) -> str:
    n = c.FPDFAnnot_GetStringValue(annot, key.encode(), None, 0)
    if n <= 2:
        return ''
    buf = ctypes.create_string_buffer(n)
    c.FPDFAnnot_GetStringValue(annot, key.encode(), ctypes.cast(buf, ctypes.POINTER(c.FPDF_WCHAR)), n)
    return buf.raw[:n - 2].decode('utf-16-le', errors='replace')


def _set_string(annot, key: str, value: str):
    data = (value + '\0').encode('utf-16-le')
    buf = ctypes.create_string_buffer(data, len(data))
    c.FPDFAnnot_SetStringValue(annot, key.encode(), ctypes.cast(buf, ctypes.POINTER(c.FPDF_WCHAR)))


def _check_pages(doc, pages):
    n = len(doc)
    bad = [p for p in pages if p > n]
    if bad:
        raise Fail('bad-args', f'It has {n} pages: page {bad[0]} is not there.')


# ---------- reading ----------
def info(job):
    doc = _open(job['in'][0])
    meta = {k: v for k, v in doc.get_metadata_dict(skip_empty=True).items()}
    sizes, last = [], None
    for i in range(len(doc)):
        w, h = doc.get_page_size(i)
        page = doc[i]
        size = [round(w), round(h), page.get_rotation()]
        page.close()
        if last and last['size'] == size:
            last['to'] = i + 1
        else:
            last = {'from': i + 1, 'to': i + 1, 'size': size}
            sizes.append(last)
    return {'pages': len(doc), 'pdf_version': doc.get_version(), 'metadata': meta, 'tagged': bool(doc.is_tagged()),
            'page_sizes': [{'pages': f"{s['from']}" if s['from'] == s['to'] else f"{s['from']}-{s['to']}", 'width_pt': s['size'][0],
                            'height_pt': s['size'][1], **({'rotated': s['size'][2]} if s['size'][2] else {})} for s in sizes[:50]],
            **({'page_sizes_more': len(sizes) - 50} if len(sizes) > 50 else {})}


def outline(job):
    doc = _open(job['in'][0])
    out, more = [], 0
    for b in doc.get_toc(max_depth=job.get('depth', 6)):
        if len(out) >= job.get('most', 200):
            more += 1
            continue
        d = b.get_dest()
        i = d.get_index() if d else None
        out.append({'level': b.level + 1, 'title': _flat(b.get_title() or ''), 'page': None if i is None else i + 1})
    return {'outline': out, 'total': len(out) + more, **({'more': more} if more else {})}


def search(job):
    words, case = job['words'], job.get('match_case', False)
    hits, total, searched = [], 0, []
    for path in job['in']:
        try:
            doc = _open(path)
        except Fail:
            searched.append(None)
            continue
        found_here = 0
        pages = job.get('pages') or range(1, len(doc) + 1)
        for p in pages:
            if p > len(doc):
                break
            page = doc[p - 1]
            text = _flat(page.get_textpage().get_text_range())
            page.close()
            hay, needle = (text, _flat(words)) if case else (text.casefold(), _flat(words).casefold())
            places = []
            at = hay.find(needle)
            while at >= 0 and needle:
                places.append((at, at + len(needle)))
                at = hay.find(needle, at + len(needle))
            if not places and not case:
                places = _loosely(text, words)
            for at, end in places:
                total += 1
                found_here += 1
                if len(hits) < HITS_MOST:
                    a, b = max(0, at - AROUND), min(len(text), end + AROUND)
                    hits.append({'file': path, 'page': p, 'text': ('…' if a else '') + text[a:b] + ('…' if b < len(text) else '')})
        searched.append(found_here)
        doc.close()
    return {'hits': hits, 'total': total, 'searched': searched}


def _quads(annot):
    out = []
    for k in range(c.FPDFAnnot_CountAttachmentPoints(annot)):
        q = c.FS_QUADPOINTSF()
        if c.FPDFAnnot_GetAttachmentPoints(annot, k, q):
            out.append((min(q.x1, q.x2, q.x3, q.x4), min(q.y1, q.y2, q.y3, q.y4), max(q.x1, q.x2, q.x3, q.x4), max(q.y1, q.y2, q.y3, q.y4)))
    return out


def annotations(job):
    doc = _open(job['in'][0])
    out, total = [], 0
    pages = job.get('pages') or range(1, len(doc) + 1)
    for p in pages:
        if p > len(doc):
            break
        page = doc[p - 1]
        tp = None
        for k in range(c.FPDFPage_GetAnnotCount(page.raw)):
            annot = c.FPDFPage_GetAnnot(page.raw, k)
            try:
                kind = SUBTYPES.get(c.FPDFAnnot_GetSubtype(annot))
                if kind is None:
                    continue  # (links, form fields, pop-ups: not what a person wrote)
                total += 1
                if len(out) >= ANNOTS_MOST:
                    continue
                a = {'id': f'{p}:{k}', 'page': p, 'kind': kind}  # (the id: its page and its place among the page's annotations, for changing it)
                if note := _string(annot, 'Contents').strip():
                    a['note'] = note
                if by := _string(annot, 'T').strip():
                    a['by'] = by
                r, g, b, al = ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint()
                if c.FPDFAnnot_GetColor(annot, c.FPDFANNOT_COLORTYPE_Color, r, g, b, al):
                    a['color'] = f'#{r.value:02x}{g.value:02x}{b.value:02x}'
                if kind in ('highlight', 'underline', 'squiggly', 'strikeout') and (quads := _quads(annot)):
                    tp = tp or page.get_textpage()
                    a['text'] = _flat(' '.join(tp.get_text_bounded(left=x0, bottom=y0, right=x1, top=y1) for x0, y0, x1, y1 in quads))
                out.append(a)
            finally:
                c.FPDFPage_CloseAnnot(annot)
        page.close()
    return {'annotations': out, 'total': total, **({'more': total - len(out)} if total > len(out) else {})}


def render(job):
    """Pages (or the same part of each: region, fractions of the page as seen, from its top left) drawn `width` pixels wide, as
    PNG (JPEG if a PNG is too big, smaller still if that is), each written to job['dir']: their files, sizes and types"""
    import io
    doc = _open(job['in'][0])
    _check_pages(doc, job['pages'])
    x0, y0, x1, y1 = job.get('region') or (0, 0, 1, 1)
    out = []
    for p in job['pages']:
        page = doc[p - 1]
        w, h = page.get_size()
        part_w, part_h = w * (x1 - x0), h * (y1 - y0)
        scale = job['width'] / part_w
        if part_w * part_h * scale * scale > PIXELS_MOST:
            scale = (PIXELS_MOST / (part_w * part_h)) ** 0.5
        crop = (w * x0, h * (1 - y1), w * (1 - x1), h * y0)
        for _ in range(4):
            image = page.render(scale=scale, crop=crop, may_draw_forms=True).to_pil().convert('RGB')
            data = io.BytesIO()
            image.save(data, 'PNG', optimize=True)
            kind = 'image/png'
            if data.tell() > PICTURE_MOST:
                data = io.BytesIO()
                image.save(data, 'JPEG', quality=85)
                kind = 'image/jpeg'
            if data.tell() <= PICTURE_MOST:
                break
            scale *= 0.7
        else:
            raise Fail('too-big', f'Page {p} is too big to draw: ask for a part of it.')
        path = f"{job['dir']}/page-{p}.{'png' if kind == 'image/png' else 'jpg'}"
        with open(path, 'wb') as f:
            f.write(data.getvalue())
        out.append({'page': p, 'path': path, 'type': kind, 'width': image.width, 'height': image.height})
        page.close()
    return out


# ---------- changing: each writes a whole new PDF at job['out'] ----------
def _save(doc, job):
    doc.save(job['out'])


def rotate(job):
    doc = _open(job['in'][0])
    pages = job.get('pages') or list(range(1, len(doc) + 1))
    _check_pages(doc, pages)
    for p in pages:
        page = doc[p - 1]
        page.set_rotation((page.get_rotation() + job['degrees']) % 360)
        page.close()
    _save(doc, job)
    return {'pages': len(doc)}


def delete_pages(job):
    doc = _open(job['in'][0])
    pages = job['pages']
    _check_pages(doc, pages)
    if len(set(pages)) >= len(doc):
        raise Fail('bad-args', 'That is every page: a PDF keeps one at least. Delete the file in dbcat instead.')
    for p in sorted(set(pages), reverse=True):
        doc.del_page(p - 1)
    _save(doc, job)
    return {'pages': len(doc)}


def reorder(job):
    doc = _open(job['in'][0])
    order = job['order']
    if sorted(order) != list(range(1, len(doc) + 1)):
        missing = sorted(set(range(1, len(doc) + 1)) - set(order))
        raise Fail('bad-args', f'order names every one of its {len(doc)} pages once' + (f': {", ".join(map(str, missing[:20]))} missing.' if missing else '.'))
    # (moved in place, so what the document has besides its pages (its outline, its details) stays)
    pos =list(range(1, len(doc) + 1))  # (which original page is at each place now)
    for to, p in enumerate(order):
        at = pos.index(p)
        if at != to:
            arr = (ctypes.c_int * 1)(at)
            if not c.FPDF_MovePages(doc.raw, arr, 1, to):
                raise Fail('failed', 'The pages could not be moved.')
            pos.insert(to, pos.pop(at))
    _save(doc, job)
    return {'pages': len(doc)}


def extract(job):
    src = _open(job['in'][0])
    _check_pages(src, job['pages'])
    new = pdfium.PdfDocument.new()
    new.import_pages(src, [p - 1 for p in job['pages']])
    _save(new, job)
    return {'pages': len(new)}


def merge(job):
    new = pdfium.PdfDocument.new()
    for path in job['in']:
        src = _open(path)
        new.import_pages(src)
        src.close()
    _save(new, job)
    return {'pages': len(new)}


_DASHES = set('-\u00ad\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe63\uff0d\x02\ufffe')
_QUOTES = str.maketrans({'\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u2032': "'", '`': "'",
                         '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u201f': '"', '\u2033': '"'})


def _loose(ch: str) -> str:
    """A character as words are matched loosely: any case, ligatures and full widths as their letters (NFKC), curly quotes straight;
    spaces, hyphens and dashes (and PDFium's line-break hyphen) left out, so "pre-trained", "pretrained" and "pre-\ntrained" are one"""
    if ch in _DASHES or ch.isspace():
        return ''
    return ''.join(x for x in unicodedata.normalize('NFKC', ch).casefold().translate(_QUOTES) if x not in _DASHES and not x.isspace())


def _loosely(text: str, words: str) -> list:
    """Where the words are in a text, matched loosely (_loose): (start, end) each"""
    if not (needle := ''.join(map(_loose, words))):
        return []
    hay, at = [], []
    for k, ch in enumerate(text):
        for x in _loose(ch):
            hay.append(x)
            at.append(k)
    hay, out, i = ''.join(hay), [], 0
    while (i := hay.find(needle, i)) >= 0:
        out.append((at[i], at[i + len(needle) - 1] + 1))
        i += len(needle)
    return out


def _matches(tp, words: str, most: int = 20) -> list:
    """Where the words are in a page's text, as annotate finds them: (start, count) each, at most most + 1. As written first (any
    case); if they aren't there so, loosely (_loose), each match the page's characters from its first to its last"""
    found, s = [], tp.search(words, match_case=False)
    while (m := s.get_next()) is not None:
        found.append(m)
        if len(found) > most:
            return found
    if found or not (needle := ''.join(map(_loose, words))):
        return found
    hay, at = [], []
    for k in range(tp.count_chars()):
        u = c.FPDFText_GetUnicode(tp.raw, k)
        for x in _loose(chr(u)) if 0 < u < 0x110000 and not 0xD800 <= u < 0xE000 else '':
            hay.append(x)
            at.append(k)
    hay, i = ''.join(hay), 0
    while (i := hay.find(needle, i)) >= 0:
        found.append((at[i], at[i + len(needle) - 1] - at[i] + 1))
        if len(found) > most:
            break
        i += len(needle)
    return found


def where(job):
    """How many times the words are on each page that has them, as annotate finds them, and the text around the first: so a card
    can say, before it's approved, that they aren't on the page asked"""
    doc, words, out = _open(job['in'][0]), _flat(job['text']), []
    for p in range(1, len(doc) + 1):
        page = doc[p - 1]
        tp = page.get_textpage()
        if found := _matches(tp, words, 5):
            i, n = found[0]
            text, over = _flat(tp.get_text_range()), _flat(tp.get_text_range(i, n))
            at = text.casefold().find(over.casefold())
            a, b = max(0, at - AROUND), min(len(text), at + len(over) + AROUND)
            out.append({'page': p, 'times': len(found),
                        'text': (('…' if a else '') + text[a:b] + ('…' if b < len(text) else '')) if at >= 0 else over})
        tp.close()
        page.close()
    pages = len(doc)
    doc.close()
    return {'found': out, 'pages': pages}


def annotate(job):
    doc = _open(job['in'][0])
    _check_pages(doc, [job['page']])
    page = doc[job['page'] - 1]
    tp = page.get_textpage()
    w, h = page.get_size()
    rects, over = [], ''
    if words := _flat(job.get('text') or ''):
        found = _matches(tp, words)
        if not found:
            raise Fail('bad-args', f'"{words}" is not on page {job["page"]} (as its text reads). Search the PDF’s text to find where it is.')
        if len(found) > 1:
            raise Fail('bad-args', f'"{words}" is on page {job["page"]} {len(found) if len(found) <= 20 else "more than 20"} times: give a few more words around it, so it is there once.')
        i, n = found[0]
        rects = [tp.get_rect(k) for k in range(tp.count_rects(i, n))]
        over = _flat(tp.get_text_range(i, n))
    elif job['kind'] == 'highlight':
        raise Fail('bad-args', 'A highlight needs the text to go over: give text.')
    kind = c.FPDF_ANNOT_HIGHLIGHT if job['kind'] == 'highlight' else c.FPDF_ANNOT_TEXT
    annot = c.FPDFPage_CreateAnnot(page.raw, kind)
    if not annot:
        raise Fail('failed', 'The annotation could not be made.')
    try:
        r, g, b = COLORS.get(job.get('color') or 'yellow', COLORS['yellow'])
        c.FPDFAnnot_SetColor(annot, c.FPDFANNOT_COLORTYPE_Color, r, g, b, 255)
        if kind == c.FPDF_ANNOT_HIGHLIGHT:
            for x0, y0, x1, y1 in rects:
                q = c.FS_QUADPOINTSF(x0, y1, x1, y1, x0, y0, x1, y0)
                c.FPDFAnnot_AppendAttachmentPoints(annot, q)
            box = (min(x[0] for x in rects), min(x[1] for x in rects), max(x[2] for x in rects), max(x[3] for x in rects))
        else:
            # (a note beside the words it's of, at the page's right; with none, at the top left)
            x, y = (min(w - 28, max(x[2] for x in rects) + 4), max(x[3] for x in rects)) if rects else (24, h - 24)
            box = (x, y - 20, x + 20, y)
        c.FPDFAnnot_SetRect(annot, c.FS_RECTF(box[0], box[3], box[2], box[1]))
        if note := (job.get('note') or '').strip():
            _set_string(annot, 'Contents', note)
        _set_string(annot, 'T', BY)
    finally:
        c.FPDFPage_CloseAnnot(annot)
    page.close()
    _save(doc, job)
    return {'pages': len(doc), 'over': over}


def count(job):
    out = []
    for path in job['in']:
        try:
            d = pdfium.PdfDocument(path)
            out.append(len(d))
            d.close()
        except Exception:  # noqa: BLE001
            out.append(None)
    return out


def split(job):
    """The PDF in parts, each its pages (lists from 1): written as part0.pdf, part1.pdf… in the job's folder"""
    src = _open(job['in'][0])
    out = []
    for i, pages in enumerate(job['parts']):
        _check_pages(src, pages)
        new = pdfium.PdfDocument.new()
        new.import_pages(src, [p - 1 for p in pages])
        new.save(f"{job['dir']}/part{i}.pdf")
        out.append(len(new))
        new.close()
    return {'parts': out}


# (a page turned, where each side as it's shown is on the page as it's kept: shown top, right, bottom, left)
_SIDES = {0: ('top', 'right', 'bottom', 'left'), 90: ('left', 'top', 'right', 'bottom'), 180: ('bottom', 'left', 'top', 'right'), 270: ('right', 'bottom', 'left', 'top')}


def crop(job):
    """Pages cut by margins, parts of the page as it's shown (top, right, bottom, left: 0 to 0.45 each), from what's shown now"""
    doc = _open(job['in'][0])
    pages = job.get('pages') or list(range(1, len(doc) + 1))
    _check_pages(doc, pages)
    cut = job['margins']
    for p in pages:
        page = doc[p - 1]
        l, b, r, t = page.get_cropbox()
        w, h = r - l, t - b
        kept = dict(zip(_SIDES[page.get_rotation() % 360], (cut.get(k, 0) for k in ('top', 'right', 'bottom', 'left'))))
        page.set_cropbox(l + kept['left'] * w, b + kept['bottom'] * h, r - kept['right'] * w, t - kept['top'] * h)
        page.close()
    _save(doc, job)
    return {'pages': len(doc)}


def flatten(job):
    """Annotations and form fields drawn into the pages, as they're shown: no longer to change"""
    doc = _open(job['in'][0])
    pages = job.get('pages') or list(range(1, len(doc) + 1))
    _check_pages(doc, pages)
    done = 0
    for p in pages:
        page = doc[p - 1]
        rc = c.FPDFPage_Flatten(page.raw, c.FLAT_NORMALDISPLAY)  # (PDFium's own: its fields' and annotations' appearances, into the page)
        if rc == c.FLATTEN_FAIL:
            raise Fail('failed', f'Page {p} could not be flattened.')
        if rc == c.FLATTEN_SUCCESS:
            done += 1
        page.close()
    _save(doc, job)
    return {'pages': len(doc), 'flattened': done}


def _hex(color: str):
    if color in COLORS:
        return COLORS[color]
    m = re.fullmatch(r'#?([0-9a-fA-F]{6})', color or '')
    if not m:
        raise Fail('bad-args', f'color is one of {", ".join(COLORS)} or like #ffcc00: not {color!r}.')
    return tuple(int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4))


def edit_annotations(job):
    """Annotations changed (color, note) or taken away, each by its id from `annotations` ("page:place"): all there, or none done"""
    doc = _open(job['in'][0])
    by_page: dict[int, list] = {}
    for e in job['edits']:
        p, _, k = str(e.get('id', '')).partition(':')
        if not p.isdigit() or not k.isdigit():
            raise Fail('bad-args', f'An annotation id is like "3:0" (from the annotations tool): not {e.get("id")!r}.')
        by_page.setdefault(int(p), []).append((int(k), e))
    _check_pages(doc, list(by_page))
    changed = removed = 0
    for p, edits in by_page.items():
        page = doc[p - 1]
        count = c.FPDFPage_GetAnnotCount(page.raw)
        for k, e in edits:
            if k >= count:
                raise Fail('not-found', f'There is no annotation {p}:{k}: list them again (the file may have changed).')
            annot = c.FPDFPage_GetAnnot(page.raw, k)
            try:
                if SUBTYPES.get(c.FPDFAnnot_GetSubtype(annot)) is None:
                    raise Fail('bad-args', f'{p}:{k} is not a highlight, note or other mark a person made (a link or a form field?).')
                if e.get('remove'):
                    continue
                if e.get('color'):
                    r, g, b = _hex(e['color'])
                    c.FPDFAnnot_SetAP(annot, c.FPDF_ANNOT_APPEARANCEMODE_NORMAL, None)  # (drawn again in its new color)
                    if not c.FPDFAnnot_SetColor(annot, c.FPDFANNOT_COLORTYPE_Color, r, g, b, 255):
                        raise Fail('failed', f'The color of {p}:{k} could not be changed.')
                if 'note' in e and e['note'] is not None:
                    _set_string(annot, 'Contents', str(e['note']))
                changed += 1
            finally:
                c.FPDFPage_CloseAnnot(annot)
        for k, e in sorted(edits, key=lambda x: -x[0]):
            if e.get('remove'):
                if not c.FPDFPage_RemoveAnnot(page.raw, k):
                    raise Fail('failed', f'{p}:{k} could not be taken away.')
                removed += 1
        c.FPDFPage_GenerateContent(page.raw)
        page.close()
    _save(doc, job)
    return {'pages': len(doc), 'changed': changed, 'removed': removed}


IMAGES_MOST = 60   # (images: taken out at most, at once)
IMAGE_LEAST = 32   # (images: px of the shorter side, at least: smaller ones are bits of the layout, not pictures)


def images(job):
    """The pictures on pages, each as it's kept in the PDF where it can be (a JPEG as it is), else as a PNG: written in the job's
    folder as image<n>.<ext>; with each its page and size"""
    doc = _open(job['in'][0])
    pages = job.get('pages') or list(range(1, len(doc) + 1))
    _check_pages(doc, pages)
    out, more = [], 0
    for p in pages:
        page = doc[p - 1]
        for obj in page.get_objects(filter=[c.FPDF_PAGEOBJ_IMAGE], max_depth=4):
            w, h = obj.get_px_size()
            if min(w, h) < IMAGE_LEAST:
                continue
            if len(out) >= IMAGES_MOST:
                more += 1
                continue
            base = f"{job['dir']}/image{len(out)}"
            try:
                if obj.get_filters() == ['DCTDecode']:
                    with open(base + '.jpg', 'wb') as f:
                        f.write(bytes(obj.get_data(decode_simple=False)))
                    ext = 'jpg'
                else:
                    obj.get_bitmap(render=False).to_pil().save(base + '.png')
                    ext = 'png'
            except Exception:  # noqa: BLE001
                continue  # (one that can't be read: left out)
            out.append({'page': p, 'file': f'image{len(out)}.{ext}', 'width': w, 'height': h})
        page.close()
    return {'images': out, **({'more': more} if more else {})}


from .passages import passages  # noqa: E402 (search by meaning: each PDF's text in passages, for the index: index.py)

OPS = {f.__name__: f for f in (info, outline, search, annotations, render, rotate, delete_pages, reorder, extract, merge, annotate, where, count, passages,
                               split, crop, flatten, edit_annotations, images)}


def main():
    job = json.loads(sys.stdin.read())
    try:
        out = {'ok': OPS[job['op']](job)}
    except Fail as e:
        out = {'error': e.code, 'message': e.message}
    except MemoryError:
        out = {'error': 'too-big', 'message': 'It is too big to work on here.'}
    except Exception as e:  # noqa: BLE001
        out = {'error': 'failed', 'message': f'It could not be done ({type(e).__name__}).'}
    sys.stdout.write(json.dumps(out, ensure_ascii=False))


if __name__ == '__main__':
    main()
