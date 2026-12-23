"""The PDF work of pdfcat's tools for askcat, in a process of its own (`python -I -m pdfcat_server.pdfwork`), with limits on its memory
and time set by the plugin, as corecat's small pictures are made: a PDF is someone's file, maybe made to break what reads it, so it's
never opened in the server itself. It reads one job, as JSON, from stdin, and writes one answer, as JSON, to stdout:
{'ok': ...} or {'error': code, 'message': ...}. What it makes (a PDF) it writes where the job says.

It reads with PDFium (pypdfium2, corecat-server's own dependency, for small pictures): no other PDF library on the server."""
import ctypes
import json
import re
import sys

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
            at = hay.find(needle)
            while at >= 0 and needle:
                total += 1
                found_here += 1
                if len(hits) < HITS_MOST:
                    a, b = max(0, at - AROUND), min(len(text), at + len(needle) + AROUND)
                    hits.append({'file': path, 'page': p, 'text': ('…' if a else '') + text[a:b] + ('…' if b < len(text) else '')})
                at = hay.find(needle, at + len(needle))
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
                a = {'page': p, 'kind': kind}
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


def annotate(job):
    doc = _open(job['in'][0])
    _check_pages(doc, [job['page']])
    page = doc[job['page'] - 1]
    tp = page.get_textpage()
    w, h = page.get_size()
    rects, over = [], ''
    if words := _flat(job.get('text') or ''):
        found = []
        s = tp.search(words, match_case=False)
        while (m := s.get_next()) is not None:
            found.append(m)
            if len(found) > 20:
                break
        if not found:
            raise Fail('bad-args', f'"{words}" is not on page {job["page"]} (as its text reads). Use pdfcat_search to find where it is.')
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


from .passages import passages  # noqa: E402 (search by meaning: each PDF's text in passages, for the index: index.py)

OPS = {f.__name__: f for f in (info, outline, search, annotations, render, rotate, delete_pages, reorder, extract, merge, annotate, count, passages)}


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
