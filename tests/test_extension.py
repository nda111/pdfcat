"""The extension with the built editor, in Chromium: the PDF being looked at opens in the editor, signed in as its page is; a
link to one; a file on this computer; what can't be read is said. To be read, or to be changed. Build first (npm run build, and npm run build:test -w
@pdfcat/extension), then: uv run python tests/test_extension.py"""
import json, functools, http.server, io, pathlib, shutil, tempfile, threading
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
        self.give('application/pdf', BIG if 'big' in self.path else PAPER, **({'Content_Security_Policy': "default-src 'none'; frame-src 'none'"} if 'strict' in self.path else {}))


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    shutil.copytree(ROOT / 'apps/web/dist', f'{tmp}/site/pdfcat')
    pathlib.Path(tmp, '내 문서.pdf').write_bytes(make_pdf(2))
    srv = http.server.ThreadingHTTPServer(('localhost', PORT), functools.partial(Site, directory=f'{tmp}/site'))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    ctx = p.chromium.launch_persistent_context(f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', viewport={'width': 1400, 'height': 800},
                                               args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    site = f'http://localhost:{PORT}'

    def click_button(mode='edit'):  # (as the menu does, on the tab in front)
        sw.evaluate("async mode => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openTab(tab, mode) }", mode)
    def editors(): return [pg for pg in ctx.pages if '/pdfcat/' in pg.url]
    def names(pg): return pg.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent)")

    login = ctx.new_page(); login.goto(f'{site}/login')
    paper = ctx.new_page(); paper.goto(f'{site}/paper?id=7'); paper.wait_for_timeout(500); paper.bring_to_front()
    click_button()
    editor, = editors(); expect(editor.locator('[data-page]')).to_have_count(3); assert names(editor) == ['paper.pdf'], names(editor)

    # which the extension is, About tells
    editor.get_by_role('button', name='정보').click(); version = json.loads((pathlib.Path(EXT) / 'manifest.json').read_text())['version']; expect(editor.get_by_role('dialog').locator('dl')).to_contain_text(f'확장 프로그램{version}'); editor.keyboard.press('Escape')

    # the editor there is, is used again
    big = ctx.new_page(); big.goto(f'{site}/big.pdf'); big.wait_for_timeout(500); big.bring_to_front(); click_button()
    expect(editor.locator('[data-page]')).to_have_count(5); assert len(editors()) == 1 and names(editor) == ['paper.pdf', 'big.pdf'], names(editor)

    # a link, from the page it's on
    login.bring_to_front()
    sw.evaluate("async url => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openLink(url, tab, 'edit') }", f'{site}/linked.pdf')
    expect(editor.locator('[data-tab]')).to_have_count(3); assert names(editor)[-1] == 'linked.pdf'

    # a file on this computer
    mine = ctx.new_page(); mine.goto(pathlib.Path(tmp, '내 문서.pdf').as_uri()); mine.wait_for_timeout(500); mine.bring_to_front(); click_button()
    expect(editor.locator('[data-tab]')).to_have_count(4); assert names(editor)[-1] == '내 문서.pdf', names(editor)

    # what isn't a PDF, though it's called one; what can't be read; and a page that's no PDF: just the editor
    login.bring_to_front()
    for path, says in (('/fake.pdf', 'PDF가 아닙니다'), ('/pdfcat/none.pdf', '읽지 못했습니다')):
        sw.evaluate("async url => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await openLink(url, tab, 'edit') }", site + path); expect(editor.get_by_text(says)).to_be_visible(); login.bring_to_front()
    plain = ctx.new_page(); plain.goto(f'{site}/page'); plain.bring_to_front(); click_button(); assert len(editors()) == 1 and len(names(editor)) == 4

    # the editor closed: a new one, with all that was open
    editor.wait_for_timeout(500); editor.close(); paper.bring_to_front(); click_button()
    editor, = editors(); expect(editor.locator('[data-tab]')).to_have_count(5)

    # to be read: each in a window of its own, and not among the editor's
    before = names(editor); viewers = []
    for tab, pages in ((paper, 3), (big, 5)):
        tab.bring_to_front()
        with ctx.expect_page() as made: click_button('view')
        viewer = made.value; expect(viewer.get_by_role('textbox', name='쪽')).to_be_visible(); expect(viewer.get_by_text(f'/ {pages}', exact=True)).to_be_visible(); assert '#view/' in viewer.url, viewer.url; viewers.append(viewer)
    assert names(editor) == before and viewers[0].title() == 'paper.pdf' and viewers[1].title() == 'big.pdf', names(editor)
    # it's offered there to have all of them come here, which the extension has a page for
    viewer.bring_to_front(); ask = viewer.get_by_text('항상 pdfcat으로 열까요?'); expect(ask).to_be_visible()
    with ctx.expect_page() as made: viewer.get_by_role('button', name='설정', exact=True).click()
    made.value.wait_for_load_state(); expect(made.value.locator('#sites[data-on=false]')).to_be_visible(); made.value.close()
    # (installed, it may look at no site; all of them are asked for when this is switched on. The tests' own is allowed this computer's.)
    asked = json.loads((EXT / 'manifest.json').read_text()); assert asked['host_permissions'] == ['file:///*', 'http://localhost/*'], asked['host_permissions']
    # switched on: a PDF's page, typed into the address bar too, is shown in the viewer, at its own address; loaded again it's there again. A page that's no PDF stays what it is.
    sw.evaluate('() => always()')
    for where, name in ((f'{site}/typed.pdf', 'typed.pdf'), (pathlib.Path(tmp, '내 문서.pdf').as_uri(), '내 문서.pdf')):
        typed = ctx.new_page(); typed.goto(where); seen = typed.frame_locator('iframe'); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); expect(typed).to_have_title(name); assert typed.url == where, typed.url
        typed.reload(); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000)
    # also where the site lets its pages show nothing from elsewhere; and the browser's own viewer isn't there any more
    strict = ctx.new_page(); strict.goto(f'{site}/strict.pdf'); expect(strict.frame_locator('iframe').locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); strict.wait_for_timeout(500); assert [f.url.split('#')[0] for f in strict.frames] == [f'{site}/strict.pdf', f'{site}/pdfcat/'], [f.url for f in strict.frames]; typed.bring_to_front()
    # from there to the editor: only then it's among its documents
    count = len(names(editor))
    with ctx.expect_page() as made: seen.get_by_role('button', name='편집기에서 열기').click()
    expect(made.value.locator('[data-tab]')).to_have_count(count + 1, timeout=15_000); expect(editor.locator('[data-tab]')).to_have_count(count + 1); assert names(editor)[-1] == '내 문서.pdf', names(editor)
    plain.goto(f'{site}/page'); plain.wait_for_timeout(600); assert plain.url.endswith('/page') and plain.locator('iframe').count() == 0
    ctx.close()
print('all passed')
