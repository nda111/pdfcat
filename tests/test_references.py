"""References checked in the built editor, in Chromium: read, looked up, compared, reported. What Crossref and the others answer is
recorded (tests/files/references.json), so no network is needed. Build first (npm run build), then:
uv run python tests/test_references.py [folder of the build, if it isn't apps/web/dist]"""
import functools, http.server, json, pathlib, re, sys, threading, xml.dom.minidom, zipfile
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
    # back in the list, those checked have a badge
    dialog.get_by_role('button', name='목록으로').or_(dialog.locator('button:has(svg.lucide-arrow-left)')).first.click(); expect(items.nth(3).locator('[data-verdict=confirmed]')).to_be_visible(); expect(items.nth(0).locator('[data-verdict]')).to_have_count(0); dialog.get_by_role('button', name='요약', exact=True).click(); page.wait_for_timeout(400)
    # as a PDF, it's looked at from the message, though the dialog is open
    export.click(); menu.get_by_role('radio', name='PDF').click()
    with page.expect_download() as d: menu.get_by_role('button', name='내보내기', exact=True).click()
    page.get_by_role('button', name='보기', exact=True).click(); expect(page.locator('[data-tab]')).to_have_count(2); expect(page.get_by_role('dialog')).to_have_count(0)
    browser.close()

assert not problems, problems
print('all passed')
