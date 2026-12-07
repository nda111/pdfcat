"""The extension with the built editor, in Chromium: the PDF being looked at opens in the editor, signed in as its page is; a
link to one; a file on this computer; what can't be read is said. Build first (npm run build, and npm run build:test -w
@pdfcat/extension), then: uv run python tests/test_extension.py"""
import functools, http.server, io, pathlib, shutil, tempfile, threading
from playwright.sync_api import expect, sync_playwright
from pypdf import PdfWriter

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'apps/extension/.output/chrome-mv3-test'
PORT = 8766  # (as built in: see build:test)


def make_pdf(pages, padding=0):
    w = PdfWriter()
    for _ in range(pages): w.add_blank_page(300, 400)
    if padding: w.add_attachment('big', bytes(range(256)) * (padding // 256))
    out = io.BytesIO(); w.write(out); return out.getvalue()


PAPER, BIG = make_pdf(3), make_pdf(5, 8_000_000)  # (the second in several pieces)


class Site(http.server.SimpleHTTPRequestHandler):
    """The editor under /pdfcat/, and a site whose papers are for those signed in"""
    def log_message(self, *a): pass
    def give(self, kind, data, status=200, **headers):
        self.send_response(status); self.send_header('Content-Type', kind)
        for k, v in headers.items(): self.send_header(k.replace('_', '-'), v)
        self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        signed_in = 'sid=1' in (self.headers.get('Cookie') or '')
        if self.path.startswith('/pdfcat'): return super().do_GET()
        if self.path == '/login': return self.give('text/html', b'<a id=paper href="/paper?id=7">paper</a>', Set_Cookie='sid=1; HttpOnly')
        if self.path == '/page': return self.give('text/html', b'<h1>no PDF</h1>')
        if self.path == '/fake.pdf': return self.give('text/html', b'<h1>sign in first</h1>')
        if not signed_in: return self.give('text/plain', b'no', 403)
        self.give('application/pdf', BIG if 'big' in self.path else PAPER)


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    shutil.copytree(ROOT / 'apps/web/dist', f'{tmp}/site/pdfcat')
    pathlib.Path(tmp, '내 문서.pdf').write_bytes(make_pdf(2))
    srv = http.server.ThreadingHTTPServer(('localhost', PORT), functools.partial(Site, directory=f'{tmp}/site'))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    ctx = p.chromium.launch_persistent_context(f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', viewport={'width': 1400, 'height': 800},
                                               args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    site = f'http://localhost:{PORT}'

    def click_button():  # (as the button does, on the tab in front)
        sw.evaluate("async () => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openTab(tab) }")
    def editors(): return [pg for pg in ctx.pages if '/pdfcat/' in pg.url]
    def names(pg): return pg.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent)")

    login = ctx.new_page(); login.goto(f'{site}/login')
    paper = ctx.new_page(); paper.goto(f'{site}/paper?id=7'); paper.wait_for_timeout(500); paper.bring_to_front()
    click_button()
    editor, = editors(); expect(editor.locator('[data-page]')).to_have_count(3); assert names(editor) == ['paper.pdf'], names(editor)

    # the editor there is, is used again
    big = ctx.new_page(); big.goto(f'{site}/big.pdf'); big.wait_for_timeout(500); big.bring_to_front(); click_button()
    expect(editor.locator('[data-page]')).to_have_count(5); assert len(editors()) == 1 and names(editor) == ['paper.pdf', 'big.pdf'], names(editor)

    # a link, from the page it's on
    login.bring_to_front()
    sw.evaluate("async url => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openLink(url, tab) }", f'{site}/linked.pdf')
    expect(editor.locator('[data-tab]')).to_have_count(3); assert names(editor)[-1] == 'linked.pdf'

    # a file on this computer
    mine = ctx.new_page(); mine.goto(pathlib.Path(tmp, '내 문서.pdf').as_uri()); mine.wait_for_timeout(500); mine.bring_to_front(); click_button()
    expect(editor.locator('[data-tab]')).to_have_count(4); assert names(editor)[-1] == '내 문서.pdf', names(editor)

    # what isn't a PDF, though it's called one; what can't be read; and a page that's no PDF: just the editor
    login.bring_to_front()
    for path, says in (('/fake.pdf', 'PDF가 아닙니다'), ('/pdfcat/none.pdf', '읽지 못했습니다')):
        sw.evaluate("async url => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openLink(url, tab) }", site + path); expect(editor.get_by_text(says)).to_be_visible(); login.bring_to_front()
    plain = ctx.new_page(); plain.goto(f'{site}/page'); plain.bring_to_front(); click_button(); assert len(editors()) == 1 and len(names(editor)) == 4

    # the editor closed: a new one, with all that was open
    editor.wait_for_timeout(500); editor.close(); paper.bring_to_front(); click_button()
    editor, = editors(); expect(editor.locator('[data-tab]')).to_have_count(5)
    ctx.close()
print('all passed')
