"""References checked in the built editor, in Chromium: read, looked up, compared, reported. What Crossref and the others answer is
recorded (tests/files/references.json), so no network is needed. Build first (npm run build), then:
uv run python tests/test_references.py [folder of the build, if it isn't apps/web/dist]"""
import functools, http.server, json, pathlib, re, sys, threading, urllib.parse, xml.dom.minidom, zipfile
from playwright.sync_api import expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = ROOT / 'tests/files'
answers = json.loads((FILES / 'references.json').read_text())
asked, problems = [], []


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def answer(route):
    """As recorded; Semantic Scholar says no the first time, as it often does (without leave to read that)"""
    url = route.request.url
    again = url in asked
    asked.append(url)
    assert 'referer' not in route.request.headers and '@' not in url, (url, route.request.headers)
    if 'semanticscholar' in url and not again: return route.fulfill(status=429, body='{}')
    if url not in answers: problems.append(f'not recorded: {url}')
    said = answers.get(url)
    route.fulfill(status=200 if said else 404, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps(said or {}))


with sync_playwright() as p:
    srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=sys.argv[1] if len(sys.argv) > 1 else ROOT / 'apps/web/dist'))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    browser = p.chromium.launch(channel='chromium', headless=True)

    def start(name):
        ctx = browser.new_context(locale='ko-KR', viewport={'width': 1500, 'height': 900})
        ctx.add_init_script("try { localStorage.setItem('pdfcat:extension-asked', '1') } catch {}")
        ctx.add_init_script('delete window.showSaveFilePicker; delete window.showOpenFilePicker')
        ctx.route(re.compile(r'https://.*'), answer)
        page = ctx.new_page()
        page.on('pageerror', lambda e: problems.append(str(e)))
        page.goto(f'http://localhost:{srv.server_port}/')
        page.locator('input[type=file]').first.set_input_files(name)
        expect(page.locator('[data-page]').first).to_be_visible()
        return page

    # the list is read as a whole; nothing is sent until it's started, and then only for those chosen (one that's there, a made-up one)
    page = start(FILES / 'references.pdf'); dialog = page.get_by_role('dialog').first
    page.keyboard.press('r'); items = dialog.locator('[data-ref]'); expect(items).to_have_count(9); expect(items.nth(3)).to_contain_text('Deep residual learning for image recognition')
    dialog.get_by_role('checkbox', name='전체').click()
    # (dragged over, or from one to another with Shift, several at once)
    on = lambda: [i for i, b in enumerate(items.get_by_role('checkbox').all()) if b.get_attribute('aria-checked') == 'true']
    a, b = (items.nth(i).get_by_role('checkbox').bounding_box() for i in (1, 4)); page.mouse.move(a['x'] + 5, a['y'] + 5); page.mouse.down(); page.mouse.move(b['x'] + 5, b['y'] + 5, steps=8); page.wait_for_timeout(100); page.mouse.up(); assert on() == [1, 2, 3, 4], on()
    items.nth(1).get_by_role('checkbox').click(); items.nth(4).get_by_role('checkbox').click(); assert on() == [2, 3], on()
    items.nth(5).get_by_role('checkbox').click(); items.nth(7).get_by_role('checkbox').click(modifiers=['Shift']); assert on() == [2, 3, 5, 6, 7], on(); items.nth(5).get_by_role('checkbox').click(); items.nth(7).get_by_role('checkbox').click(modifiers=['Shift']); assert on() == [2, 3], on()
    assert not asked, asked; dialog.get_by_role('button', name='2개 검증').click(); export = dialog.get_by_role('button', name='보고서 내보내기'); expect(export).to_be_enabled(timeout=30_000)
    results = [r.get_attribute('data-verdict-of') for r in dialog.locator('[data-verdict-of]').all()]; assert results == ['missing', 'confirmed'], results

    # the report, as a Word document
    export.click(); menu = page.get_by_role('dialog', name='보고서 내보내기')
    with page.expect_download() as d: menu.get_by_role('button', name='내보내기', exact=True).click()
    word = zipfile.ZipFile(d.value.path()); [xml.dom.minidom.parseString(word.read(n)) for n in word.namelist()]; body = word.read('word/document.xml').decode()
    assert all(text in body for text in ('w:val="Heading1"', '<w:tblHeader/>', '찾지 못함', 'Deep residual learning')), body[:500]
    # as BibTeX: those checked, as they were found (the one found with its DOI), the other as it's written
    export.click(); menu.get_by_role('radio', name='BibTeX').click(); expect(menu.get_by_text('보고서 언어')).to_be_hidden()
    with page.expect_download() as d: menu.get_by_role('button', name='내보내기', exact=True).click()
    bib = pathlib.Path(d.value.path()).read_text(); assert d.value.suggested_filename.endswith('.bib') and bib.count('\n@') + bib.startswith('@') == 2 and 'doi = {' in bib, bib
    # those of a kind chosen above alone, as BibTeX; and to bibcat, by its address (what's handed after the #)
    chip = dialog.get_by_role('radio').filter(has_text='확인됨'); chip.click()
    with page.expect_download() as d: dialog.get_by_role('button', name='BibTeX', exact=True).click()
    bib = pathlib.Path(d.value.path()).read_text(); assert bib.count('@') == 1 and 'doi = {' in bib, bib
    # (where bibcat's extension says its bibcat is, unless another's given here: told by its script in this page)
    page.evaluate("window.postMessage({ source: 'bibcat-ext', type: 'bibcat', address: 'https://mine.example:10000', version: '0.1.0' }, location.origin)")
    page.context.route('https://mine.example:10000/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<title>mine</title>'))
    with page.expect_popup() as pop: dialog.get_by_role('button', name='bibcat에 추가').click()
    assert pop.value.url.startswith('https://mine.example:10000/#add='), pop.value.url; pop.value.close()
    dialog.get_by_role('button', name='bibcat 주소').first.click(); where = page.get_by_role('dialog', name='bibcat 주소'); expect(where.locator('[data-bibcat-extension]')).to_contain_text('https://mine.example:10000/')
    # (or as the CSW Studio family's extensions answer, through the bridge at a linked address; an answer to what this page didn't ask isn't heard)
    page.evaluate("window.postMessage({ source: 'csw-family', from: 'bibcat', id: 'someone else', answer: { app: 'bibcat', address: 'https://wrong.example', version: '0.1.0' } }, location.origin)")
    page.evaluate("window.postMessage({ source: 'csw-family', from: 'bibcat', id: 'pdfcat bibcat?', answer: { app: 'bibcat', address: 'https://mine.example:10002', version: '0.1.0', protocol: 1, caps: ['hello'] } }, location.origin)")
    expect(where.locator('[data-bibcat-extension]')).to_contain_text('https://mine.example:10002/')
    where.get_by_role('textbox').fill('bibcat.ghyeok.com'); where.get_by_role('button', name='저장').click(); expect(where).to_have_count(0)
    # (as CSL-JSON; once it's added there, bibcat says so to this window, which says so too)
    page.context.route('https://bibcat.ghyeok.com/**', lambda r: r.fulfill(status=200, content_type='text/html', body="<title>bibcat</title><script>setTimeout(() => opener.postMessage({ source: 'bibcat', type: 'added', n: 1 }, '*'), 300)</script>"))
    with page.expect_popup() as pop: dialog.get_by_role('button', name='bibcat에 추가').click()
    there = pop.value.url; assert there.startswith('https://bibcat.ghyeok.com/#add='), there
    handed = json.loads(urllib.parse.unquote(there.split('#add=', 1)[1])); assert handed['DOI'].startswith('10.') and handed['title'], handed
    expect(page.get_by_text('bibcat에 1건 추가됨')).to_be_visible(); pop.value.close(); chip.click()
    # back in the list, those checked have a badge
    dialog.get_by_role('button', name='목록으로').or_(dialog.locator('button:has(svg.lucide-arrow-left)')).first.click(); expect(items.nth(3).locator('[data-verdict=confirmed]')).to_be_visible(); expect(items.nth(0).locator('[data-verdict]')).to_have_count(0); dialog.get_by_role('button', name='요약', exact=True).click(); page.wait_for_timeout(400)
    # as a PDF, it's looked at from the message, though the dialog is open
    export.click(); menu.get_by_role('radio', name='PDF').click()
    with page.expect_download() as d: menu.get_by_role('button', name='내보내기', exact=True).click()
    page.get_by_role('button', name='보기', exact=True).click(); expect(page.locator('[data-tab]')).to_have_count(2); expect(page.get_by_role('dialog')).to_have_count(0)

    # the list itself as BibTeX, unchecked: each as it's written
    page = start(FILES / 'references.pdf'); dialog = page.get_by_role('dialog').first; page.keyboard.press('r'); expect(dialog.locator('[data-ref]')).to_have_count(9)
    with page.expect_download() as d: dialog.get_by_role('button', name='BibTeX').click()
    bib = pathlib.Path(d.value.path()).read_text(); assert bib.count('@') >= 8 and '{Deep residual learning for image recognition}' in bib and 'author = {' in bib, bib[:800]; page.keyboard.press('Escape')

    # the paper itself: what it says of itself at once (nothing sent); looked up by its DOI only when that's asked for
    def with_doi():
        from pypdf import PdfWriter
        from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
        w = PdfWriter(); pg = w.add_blank_page(400, 500); c = DecodedStreamObject(); c.set_data(b'BT /F1 22 Tf 30 440 Td (Learning Things Well) Tj ET BT /F1 9 Tf 30 400 Td (A. Author) Tj ET BT /F1 8 Tf 30 60 Td (https://doi.org/10.1234/learning.2024.07) Tj ET')
        pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})}); pg[NameObject('/Contents')] = w._add_object(c)
        out = pathlib.Path(FILES.parent / 'tmp-paper.pdf'); w.write(out); return out
    made = with_doi(); asked.clear(); page = start(made); made.unlink()
    work = {'DOI': '10.1234/learning.2024.07', 'title': ['Learning Things Well'], 'author': [{'given': 'Ada', 'family': 'Author'}, {'given': 'Bo', 'family': 'Second'}], 'issued': {'date-parts': [[2024]]}, 'container-title': ['Journal of Things'], 'type': 'journal-article'}
    page.route('https://api.crossref.org/works/10.1234%2Flearning.2024.07', lambda r: (asked.append(r.request.url), r.fulfill(status=200, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps({'message': work}))))
    page.keyboard.press('Shift+R'); bib = page.get_by_role('dialog').locator('[data-bib]'); expect(bib).to_have_value(re.compile(r'@misc\{.*title = \{Learning Things Well\}.*doi = \{10\.1234/learning\.2024\.07\}', re.S)); assert not asked, asked
    page.get_by_role('dialog').get_by_role('button', name='온라인에서 찾기').click()
    expect(bib).to_have_value(re.compile(r'@article\{author2024learning,.*author = \{Author, Ada and Second, Bo\}.*year = \{2024\}.*journal = \{Journal of Things\}', re.S)); assert len(asked) == 1, asked
    with page.expect_download() as d: page.get_by_role('dialog').get_by_role('button', name='.bib로 저장').click()
    assert d.value.suggested_filename.endswith('.bib') and '@article{author2024learning' in pathlib.Path(d.value.path()).read_text()

    # a paper without links of its own: "[2]" and "Figure 1" made links, to the reference and the caption; one of its own isn't doubled
    def unlinked():
        from pypdf import PdfWriter
        from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
        w = PdfWriter(); font = DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})
        pages = [b'BT /F1 11 Tf 40 700 Td (As Figure 1 shows, and as [2] found before, it works.) Tj ET',
                 b'BT /F1 10 Tf 40 700 Td (Figure 1: What it does.) Tj ET BT /F1 12 Tf 40 600 Td (References) Tj ET BT /F1 9 Tf 40 580 Td ([1] A. Writer. A first thing. In Proc. of Things, 2019.) Tj ET BT /F1 9 Tf 40 566 Td ([2] B. Other. A second thing we found. Journal of Finding, 2021.) Tj ET']
        for data in pages:
            pg = w.add_blank_page(400, 760); c = DecodedStreamObject(); c.set_data(data); pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): font}); pg[NameObject('/Contents')] = w._add_object(c)
        out = pathlib.Path(FILES.parent / 'tmp-unlinked.pdf'); w.write(out); return out
    made = unlinked(); page = start(made); made.unlink()
    first = page.locator('[data-preview]').first; made_links = first.locator('[data-link]:not([data-url])'); expect(made_links).to_have_count(2, timeout=15_000)
    made_links.nth(0).click(); expect(page.locator('[data-reference]')).to_contain_text('A second thing we found'); page.keyboard.press('Escape'); expect(page.locator('[data-reference]')).to_have_count(0)
    made_links.nth(1).click(); expect(page.locator('[data-preview]').nth(1)).to_be_in_viewport()

    # opened by another site's page (bibcat, with a reference's PDF): the viewer asks it for the file it was opened for, and shows that
    pdf = (FILES / 'references.pdf').read_bytes()
    other = page.context.new_page(); other.route('https://bibcat.test/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<title>other</title>'))
    other.goto('https://bibcat.test/'); other.evaluate('''([url, bytes]) => {
      const id = crypto.randomUUID(), blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), win = open(`${url}#view/${id}`, '_blank')
      addEventListener('message', (e) => { if (e.source !== win || e.data?.type !== 'want' || e.data.id !== id) return; win.postMessage({ type: 'coming', id }, e.origin); setTimeout(() => win.postMessage({ type: 'given', id, file: { blob, name: 'from bibcat.pdf', saved: true } }, e.origin), 2500) })
    }''', [f'http://localhost:{srv.server_port}/', list(pdf)])
    viewer = next(p for p in page.context.pages if '#view/' in p.url) if any('#view/' in p.url for p in page.context.pages) else page.context.wait_for_event('page')
    expect(viewer.locator('[data-preview]').first).to_be_visible(timeout=15_000); expect(viewer).to_have_title('from bibcat.pdf')
    browser.close()

assert not problems, problems
print('all passed')
