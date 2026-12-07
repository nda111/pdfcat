"""Conversions in the built editor: text read in images and scans (columns, figures, text on its side), exports as Markdown,
HTML, text and PowerPoint, Markdown printed, and a citation's reference. Build first (npm run build), then:
uv run python tests/test_convert.py [folder for screenshots]"""
import functools, http.server, io, pathlib, re, sys, tempfile, threading, zipfile
from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject, NameObject, TextStringObject

ROOT = pathlib.Path(__file__).resolve().parent.parent
shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def article():
    """A paper: a title, a heading, two columns with a word divided at a line's end, a list, running titles; its citation leads to its references"""
    w = PdfWriter()
    fonts = DictionaryObject({NameObject(f'/{n}'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject(f)}) for n, f in (('R', '/Helvetica'), ('B', '/Helvetica-Bold'))})
    def page(ops):
        pg = w.add_blank_page(600, 800); c = DecodedStreamObject()
        c.set_data('\n'.join(f'BT {rgb} rg /{font} {size} Tf {x} {y} Td ({text}) Tj ET' for font, size, x, y, text, *rest in ops for rgb in [rest[0] if rest else '0 0 0']).encode('latin-1'))
        pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): fonts}); pg[NameObject('/Contents')] = w._add_object(c); return pg
    left = ['Left column starts here and goes on', 'for a few lines, so that it is a para-', 'graph of its own, as [1] has shown.', 'Then it ends on the left.']
    right = ['Right column starts beside it and is', 'read only after all of the left one,', 'though its lines are at the same', 'height on the page as those.']
    first = page([('R', 8, 250, 780, 'Journal of Cats 1'), ('B', 22, 120, 730, 'A Study of Sleeping Cats', '0.8 0.1 0.1'), ('B', 14, 60, 690, '1 Introduction')]
                 + [('R', 10, 60, 660 - 13 * i, t) for i, t in enumerate(left)] + [('R', 10, 320, 660 - 13 * i, t) for i, t in enumerate(right)]
                 + [('R', 10, 60, 560, '- one thing'), ('R', 10, 60, 545, '- another thing')])
    second = page([('R', 8, 250, 780, 'Journal of Cats 2'), ('B', 14, 60, 730, 'References'), ('R', 10, 60, 700, '[1] A. Cat and B. Dog. Sleeping all day: a long-term'), ('R', 10, 78, 687, 'study. Journal of Naps, 12, 2019. doi:10.1000/nap.12'),
                   ('R', 10, 60, 670, '[2] C. Bird. Singing at dawn. Nature of Birds, 2020.')])
    first[NameObject('/Annots')] = ArrayObject([w._add_object(DictionaryObject({
        NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Link'), NameObject('/Rect'): ArrayObject(map(FloatObject, (155, 630, 175, 645))),
        NameObject('/Dest'): ArrayObject([second.indirect_reference, NameObject('/XYZ'), FloatObject(60), FloatObject(710), FloatObject(0)])}))])
    out = io.BytesIO(); w.write(out); return out.getvalue()


def file(name, data, mime='application/pdf'): return {'name': name, 'mimeType': mime, 'buffer': data}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=str(ROOT / 'apps/web/dist')))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    ctx = p.chromium.launch_persistent_context(f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', viewport={'width': 1500, 'height': 800})
    ctx.add_init_script('delete window.showSaveFilePicker; delete window.showOpenFilePicker')
    problems = []; page = ctx.new_page()
    page.on('pageerror', lambda e: (problems.append(str(e)), print('page error:', str(e)[:400])))
    page.on('console', lambda m: (problems.append(m.text), print(m.type, m.text[:400])) if m.type == 'error' else None)
    page.goto(f'http://localhost:{srv.server_port}/'); page.wait_for_timeout(800)
    picker, dialog, jobs = page.locator('input[type=file]'), page.get_by_role('dialog'), page.locator('[data-jobs]')
    def shot(name): shots and (page.wait_for_timeout(400), page.screenshot(path=shots / f'{name}.png'))
    def button(name): return page.get_by_role('button', name=name, exact=True)
    def download(act):
        with page.expect_download() as d: act()
        return d.value.suggested_filename, pathlib.Path(d.value.path()).read_bytes()
    def export(kind, prepare=lambda: None):
        page.keyboard.press('Escape'); page.keyboard.press('p'); dialog.get_by_role('button', name=kind, exact=True).click(); prepare(); out = download(lambda: dialog.get_by_role('button', name='내보내기').click()); expect(dialog).to_have_count(0); return out
    def words(pdf, n=0): return PdfReader(io.BytesIO(pdf)).pages[n].extract_text()

    # ---- exports
    picker.set_input_files([file('논문.pdf', article())]); expect(page.locator('[data-page]')).to_have_count(2); page.wait_for_timeout(500)
    name, md = export('Markdown'); md = md.decode(); assert name == '논문.md'
    assert '# A Study of Sleeping Cats' in md and '## 1 Introduction' in md and 'a paragraph of its own' in md and '- one thing\n- another thing' in md, md
    assert '\n\n\\[2\\] C. Bird' in md, md
    assert md.index('ends on the left') < md.index('Right column starts') and 'Journal of Cats' not in md.split('References')[0], md
    name, html = export('HTML'); html = html.decode(); assert name == '논문.html' and '<h1>A Study of Sleeping Cats</h1>' in html and '<ul>\n<li>one thing</li>' in html, html
    name, text = export('텍스트'); assert name == '논문.txt' and 'A Study of Sleeping Cats\n\n1 Introduction' in text.decode(), text
    name, deck = export('PowerPoint', lambda: shot('export-pptx')); assert name == '논문.pptx'
    with zipfile.ZipFile(io.BytesIO(deck)) as z:
        slides = [n for n in z.namelist() if re.fullmatch(r'ppt/slides/slide\d+\.xml', n)]; one = z.read('ppt/slides/slide1.xml').decode()
        assert z.testzip() is None and len(slides) == 2 and 'A Study of Sleeping Cats' in one , z.namelist()
        red = re.search(r'srgbClr val="(\w{6})"(?:(?!</a:r>).)*A Study', one, re.S)[1]; assert re.search(r'Left column starts here.*?Then it ends on the left\.', re.sub(r'<[^>]+>', '', max(re.findall(r'<p:sp>.*?</p:sp>', one, re.S), key=lambda q: 'Left column' in q))), one  # (a paragraph is one box)
        assert int(red[:2], 16) > 170 and int(red[2:4], 16) < 70, red  # (the title's own colour)
        pathlib.Path(shots or tmp, 'deck.pptx').write_bytes(deck)

    name, word = export('Word'); assert name == '논문.docx'
    with zipfile.ZipFile(io.BytesIO(word)) as z: body = z.read('word/document.xml').decode(); assert z.testzip() is None and 'w:val="Heading1"' in body and 'A Study of Sleeping Cats' in body and body.count('<w:numId w:val="1"/>') == 2, body[:600]
    name, sheets = export('Excel'); assert name == '논문.xlsx'
    with zipfile.ZipFile(io.BytesIO(sheets)) as z: first = z.read('xl/worksheets/sheet1.xml').decode(); assert z.testzip() is None and 'r="B' in first and 'Right column starts' in first, first[:600]

    # ---- a citation shows its reference; from there to the search, or the list
    link = page.locator('[data-preview] [data-link]').first; link.click(); popup = page.locator('[data-reference]')
    expect(popup).to_contain_text('Sleeping all day: a long-term study'); expect(popup).to_contain_text('Cat and Dog · Journal of Naps 2019'); expect(popup).to_contain_text('[1] A. Cat and B. Dog. Sleeping all day: a long-term study. Journal of Naps, 12, 2019.'); assert 'Bird' not in popup.inner_text(); shot('reference')
    page.evaluate('() => { window.open = (...a) => { window.opened = a[0] } }'); popup.get_by_role('button', name='Google Scholar').click(); expect(popup).to_have_count(0)
    assert page.evaluate('opened').startswith('https://scholar.google.com/scholar?q=%22Sleeping%20all%20day'), page.evaluate('opened')
    link.click(); popup.get_by_role('button', name='목록으로 이동').click(); page.wait_for_timeout(900); assert page.locator('aside[aria-label="페이지 보기"] [data-scroller]').evaluate('e => e.scrollTop') > 300

    # ---- Markdown: printed by the browser, nothing in it run
    page.evaluate("""() => { const real = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow').get
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get() { return 'print' in this.dataset ? { focus() {}, print: () => { window.printed = this.contentDocument.body.innerHTML + '|' + this.contentDocument.title } } : real.call(this) } }) }""")
    picker.set_input_files([file('메모.md', '# 제목\n\n- 하나\n- 둘\n\n<script>parent.hacked = 1</script>'.encode(), 'text/markdown')]); page.wait_for_timeout(1000)
    printed = page.evaluate('printed'); assert '<h1>제목</h1>' in printed and '<li>하나</li>' in printed and printed.endswith('|메모') and page.evaluate('window.hacked') is None, printed
    problems[:] = [q for q in problems if 'sandboxed' not in q and 'Content Security Policy' not in q]  # (the browser saying it didn't run that)

    # ---- Word and PowerPoint: drawn with their styles and masters, a page each
    for name, has, pages_ in (('word.docx', ['고양이 보고서', '머리글 Header', '•'], 2), ('slides.pptx', ['고양이 수면 연구', '둥근 사각형', '3행 3열'], 3)):
        page.evaluate('() => { window.printed = null }'); picker.set_input_files(str(ROOT / 'tests/files' / name))
        for _ in range(100):
            if page.evaluate('printed'): break
            page.wait_for_timeout(100)
        html = page.evaluate('printed') or ''; frame = page.locator('iframe[data-print]').element_handle().content_frame(); look = html + frame.evaluate("[...document.querySelectorAll('style')].map(s => s.textContent).join()"); plain = re.sub(r'<[^>]+>', '', look)
        assert all(h in plain for h in has), (name, plain[:300]); assert frame.locator('section, .slide').count() == pages_, name

    # ---- text read in images, in the background: columns in order, words in a figure, and on their side
    scan = bytes(page.evaluate("""async () => { const c = new OffscreenCanvas(1700, 1500), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1700, 1500); x.fillStyle = '#000'; x.font = '34px "Noto Sans CJK KR", sans-serif'
        const say = (lines, left, top) => lines.forEach((l, i) => x.fillText(l, left, top + i * 50))
        say(['The left column begins at the top', 'and it goes on for several lines', 'until it ends with the word apple', '왼쪽 단의 마지막 줄입니다'], 100, 120); say(['The right column begins beside it', 'and is a separate piece of text', 'that ends with the word banana', '오른쪽 단의 마지막 줄입니다'], 950, 120)
        x.lineWidth = 4; x.strokeRect(300, 520, 1100, 800); x.beginPath(); x.moveTo(340, 1200); x.lineTo(700, 800); x.lineTo(1000, 950); x.lineTo(1340, 620); x.stroke(); x.fillText('Baseline', 420, 620); x.fillText('Proposed', 1080, 1150)
        x.save(); x.translate(250, 1080); x.rotate(-Math.PI / 2); x.fillText('Accuracy percent', 0, 0); x.restore()
        return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())] }"""))
    picker.set_input_files([file('스캔.png', scan, 'image/png')]); box = dialog.get_by_role('checkbox'); box.check()
    b, label = box.bounding_box(), dialog.get_by_text('글자를 선택할 수 있게').bounding_box(); assert abs(b['y'] + b['height'] / 2 - label['y'] - label['height'] / 2) <= 1, (b, label)
    dialog.get_by_role('button', name='PDF 만들기').click(); expect(dialog).to_have_count(0); expect(jobs.locator('[data-job=ocr]')).to_contain_text('OCR'); shot('job')
    # (more at once: a list that opens upwards, of five at most)
    for i in range(6): picker.set_input_files([file(f'{i}.png', scan, 'image/png')]); dialog.get_by_role('button', name='PDF 만들기').click(); expect(dialog).to_have_count(0)
    page.locator('[data-page]').first.click()  # (one goes on working)
    jobs.get_by_role('button', name='펼치기').click(); page.wait_for_timeout(500); shown = jobs.locator('ul [data-job]').count(); shot('jobs'); print('jobs listed:', shown)
    def fits(): return jobs.evaluate("e => { const n = e.querySelectorAll('ul [data-job]').length; return [Math.round(e.querySelector('[data-scroller]').getBoundingClientRect().height), n] }")
    for _ in range(20):  # (one may end just then: its line is on its way out)
        tall, shown = fits()
        if abs(tall - 36 * min(5, shown)) <= 2: break
        page.wait_for_timeout(100)
    else: raise AssertionError((tall, shown))
    for c in jobs.locator('ul [data-job=ocr]').filter(has_text=re.compile(r'^OCR\d\.pdf')).get_by_role('button').all()[::-1]: c.click()
    expect(page.locator('[data-tab]', has_text='스캔.pdf')).to_have_count(1, timeout=120000); expect(jobs).to_have_count(0, timeout=120000)
    assert page.locator('[data-section]').first.get_attribute('aria-label') == '논문.pdf'  # (what was looked at still is)
    page.locator('[data-name]', has_text='스캔.pdf').click(); page.wait_for_timeout(800); _, made = download(lambda: button('저장').click()); got = words(made); print(got)
    assert got.index('apple') < got.index('right column') and 'banana' in got and 'Baseline' in got and 'Proposed' in got and 'Accuracy' in got and '왼쪽' in got, got
    a = page.locator('[data-text] span', has_text='Accuracy').first.bounding_box(); sheet = page.locator('[data-preview] [data-sheet]').first.bounding_box(); s = sheet['width'] / 1700
    assert a['height'] > a['width'] and abs((a['x'] - sheet['x']) / s - 220) < 40, (a, sheet)  # (on its side, where it's seen)

    # ---- text on its side, either way, and Korean written downwards: read the right way round, and selected along it
    side = bytes(page.evaluate("""async () => { const c = new OffscreenCanvas(1400, 1300), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1400, 1300); x.fillStyle = '#000'; x.font = '36px "Noto Sans CJK KR", sans-serif'
        const say = (t, px, py, a) => { x.save(); x.translate(px, py); x.rotate(a); x.fillText(t, 0, 0); x.restore() }
        x.fillText('A normal line of text above', 120, 90); x.lineWidth = 4; x.strokeRect(300, 160, 800, 900); say('Accuracy of the model', 250, 900, -Math.PI / 2); say('Number of samples used', 1150, 300, Math.PI / 2); [...'세로쓰기문장입니다'].forEach((ch, i) => x.fillText(ch, 1280, 300 + i * 46))
        return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())] }"""))
    picker.set_input_files([file('세로.png', side, 'image/png')]); dialog.get_by_role('button', name='PDF 만들기').click(); tab = page.locator('[data-name]', has_text='세로.pdf'); expect(tab).to_have_count(1, timeout=120000); tab.click(); page.wait_for_timeout(1200)
    for text, up in (('Accuracy of the model', True), ('Number of samples used', False), ('세로쓰기문장입니다', False)):
        b = page.locator('[data-text] span', has_text=text).first.bounding_box(); assert b['height'] > 3 * b['width'], (text, b); x, top, bottom = b['x'] + b['width'] / 2, b['y'] + 1, b['y'] + b['height'] - 1; start, end = (bottom, top) if up else (top, bottom)
        page.mouse.move(x, start); page.mouse.down(); page.mouse.move(x + 6, (start + end) / 2, steps=5); page.wait_for_timeout(60); half = page.evaluate('getSelection().toString()'); page.mouse.move(x - 4, end, steps=5); page.wait_for_timeout(60); page.mouse.up(); whole = page.evaluate('getSelection().toString()')
        assert text.startswith(half.strip()) and 2 < len(half) < len(text) and whole == text, (half, whole)
    shot('sideways')

    # ---- the same on a PDF's own pages, turned as they are; undone as anything else
    picker.set_input_files([file('맨것.png', scan, 'image/png')]); dialog.get_by_role('checkbox').uncheck(); dialog.get_by_role('button', name='PDF 만들기').click(); expect(page.locator('[data-tab]', has_text='맨것.pdf')).to_have_count(1); page.wait_for_timeout(800)
    page.locator('[data-page]').first.click(); page.keyboard.press(']'); page.keyboard.press('['); page.keyboard.press('Escape'); _, bare = download(lambda: button('저장').click()); assert not words(bare).strip()
    page.keyboard.press('o'); expect(page.get_by_text('글자를 인식했습니다')).to_be_visible(timeout=120000); page.wait_for_timeout(900)
    _, read = download(lambda: button('저장').click()); assert 'banana' in words(read) and 'Accuracy' in words(read), words(read); expect(page.locator('[data-text] span', has_text='banana').first).to_be_visible()
    name, md = export('Markdown'); assert 'apple' in md.decode()
    page.keyboard.press('Control+z'); page.wait_for_timeout(500); _, undone = download(lambda: button('저장').click()); assert not words(undone).strip()
    ctx.close(); assert not problems, problems
print('all passed')
