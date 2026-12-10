"""The extension with the built editor, in Chromium: the PDF being looked at opens in the editor, signed in as its page is; a
link to one; a file on this computer; what can't be read is said. To be read, or to be changed. Build first (npm run build, and npm run build:test -w
@pdfcat/extension), then: uv run python tests/test_extension.py"""
import base64, json, functools, http.server, io, pathlib, shutil, sys, tempfile, threading
from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'apps/extension/.output/chrome-mv3-test'
PORT = 8766  # (as built in: see build:test)


def make_pdf(pages, padding=0):
    w = PdfWriter()
    for _ in range(pages): w.add_blank_page(300, 400)
    if padding: w.add_attachment('big', bytes(range(256)) * (padding // 256))
    out = io.BytesIO(); w.write(out); return out.getvalue()


# a web page: styled from elsewhere, with a picture, more text than a sheet holds, some of it put there by a script
ARTICLE = '<title>글: 하나/둘</title><link rel=stylesheet href=/style.css><div class=bar>메뉴 막대</div><h1>제목입니다</h1><p>Hello web page <a href="/page">link</a></p><img src=/picture.svg><div class=wide></div><div id=x></div>' + '<p>본문 문단입니다.</p>' * 60 + '<p>마지막 줄</p><script>document.querySelector("#x").textContent = "by script"; addEventListener("load", () => { window.ran = 1 })</script>'
PAPER, BIG = make_pdf(3), make_pdf(5, 8_000_000)  # (the second in several pieces)


class Site(http.server.SimpleHTTPRequestHandler):
    """The editor under /pdfcat/, and a site whose papers are for those signed in"""
    once = 0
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
        if self.path == '/article': return self.give('text/html; charset=utf-8', ARTICLE.encode(), Set_Cookie='sid=1; HttpOnly')
        if self.path == '/style.css': return self.give('text/css', b'h1 { color: #c00 } .bar { position: fixed; top: 0; background: #ff0 } .wide { width: 700px; height: 40px; background: url(/picture.svg) }')
        if self.path == '/picture.svg': return self.give('image/svg+xml', b'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#0a0"/></svg>')
        if self.path == '/fake.pdf': return self.give('text/html', b'<h1>sign in first</h1>')
        # (a PDF shown in a frame that's all the page, as IEEE has them; and one shown small in a page about it)
        if self.path == '/stamp': return self.give('text/html', b'<title>An Embedded Paper</title><body style="margin:0"><iframe src="/inside.pdf" style="border:0;width:100vw;height:100vh"></iframe>')
        if self.path == '/small': return self.give('text/html', b'<h1>about it</h1><iframe src="/inside.pdf" width="300" height="200"></iframe>')
        if self.path == '/inside.pdf': return self.give('application/pdf', PAPER)
        # (a link that works once, as a bank's or a mail's attachment may: the second time, it's gone)
        if self.path == '/once.pdf': Site.once += 1; return self.give('application/pdf', PAPER, Cache_Control='no-store') if Site.once == 1 else self.give('text/plain', b'gone', 410)
        if not signed_in: return self.give('text/plain', b'no', 403)
        self.give('application/pdf', BIG if 'big' in self.path else PAPER, **({'Content_Security_Policy': "default-src 'none'; frame-src 'none'"} if 'strict' in self.path else {}))


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    shutil.copytree(ROOT / 'apps/web/dist', f'{tmp}/site/pdfcat')
    w = PdfWriter(clone_from=io.BytesIO(make_pdf(2))); w.add_metadata({'/Title': 'A Paper With Its Own Title'}); w.write(pathlib.Path(tmp, '내 문서.pdf'))
    srv = http.server.ThreadingHTTPServer(('localhost', PORT), functools.partial(Site, directory=f'{tmp}/site'))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    ctx = p.chromium.launch_persistent_context(f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', viewport={'width': 1400, 'height': 800},
                                               args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}'])
    # what pdfcat's site asks to be read by its address is read only once it's confirmed in the extension's own window, each time: here, yes
    confirmed = []
    def confirm(pg):
        try: pg.wait_for_load_state(timeout=10_000)
        except Exception: return
        if '/web.html' in pg.url: confirmed.append(pg.url); pg.locator('#go').click()
    ctx.on('page', confirm)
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
    asked = json.loads((EXT / 'manifest.json').read_text()); assert asked['host_permissions'] == ['file:///*', 'http://localhost/*', 'https://mine.example/*'], asked['host_permissions']
    # switched on: a PDF's page, typed into the address bar too, is shown in the viewer, at its own address; loaded again it's there again. A page that's no PDF stays what it is.
    sw.evaluate('() => always()')
    for where, name in ((f'{site}/typed.pdf', 'typed.pdf'), (pathlib.Path(tmp, '내 문서.pdf').as_uri(), '내 문서.pdf')):
        typed = ctx.new_page(); typed.goto(where); seen = typed.frame_locator('iframe'); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); expect(typed).to_have_title(name); assert typed.url == where, typed.url
        typed.reload(); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000)
    # (loaded again, it's called what its file is all along, and what's there isn't opened a second time)
    titles = "() => { globalThis.titles = []; chrome.tabs.onUpdated.addListener((id, to) => { if (to.title) titles.push(to.title) }) }"; sw.evaluate(titles); seen.locator('body').evaluate("() => { window.opened = 0 }"); typed.reload(); frame = next(f for f in typed.frames if '/pdfcat/' in f.url); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); frame.evaluate("() => { window.made = 0; new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n.matches?.('[data-preview]') || n.querySelector?.('[data-preview]')) window.made++ }).observe(document.body, { childList: true, subtree: true }) }"); typed.wait_for_timeout(2500); told = [t for t in sw.evaluate('titles') if t]; assert not [t for t in told if 'Own Title' in t], told; assert frame.evaluate('window.made') == 0, frame.evaluate('window.made')
    # (and again before it has come up: what was begun for the page before is let go of, and never takes the tab somewhere else)
    typed.evaluate('setTimeout(() => location.reload())'); typed.wait_for_timeout(150); typed.evaluate('setTimeout(() => location.reload())'); typed.wait_for_timeout(500); expect(seen.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); typed.wait_for_timeout(21_000); assert typed.url == where and len(typed.frames) == 2, (typed.url, [f.url for f in typed.frames])
    # also where the site lets its pages show nothing from elsewhere; and the browser's own viewer isn't there any more
    strict = ctx.new_page(); strict.goto(f'{site}/strict.pdf'); expect(strict.frame_locator('iframe').locator('[data-preview] canvas').first).to_be_visible(timeout=15_000); strict.wait_for_timeout(500); assert [f.url.split('#')[0] for f in strict.frames] == [f'{site}/strict.pdf', f'{site}/pdfcat/'], [f.url for f in strict.frames]; typed.bring_to_front()
    # from there to the editor: only then it's among its documents
    count = len(names(editor))
    with ctx.expect_page() as made: seen.get_by_role('button', name='편집기에서 열기').click()
    expect(made.value.locator('[data-tab]')).to_have_count(count + 1, timeout=15_000); expect(editor.locator('[data-tab]')).to_have_count(count + 1); assert names(editor)[-1] == '내 문서.pdf', names(editor)
    # one more file there, dropped on it: the tab goes on at pdfcat's own address with both, each where it was read; loaded again they're still there
    many = ctx.new_page(); many.goto(pathlib.Path(tmp, '내 문서.pdf').as_uri()); inner = many.frame_locator('iframe'); number = inner.get_by_role('textbox', name='쪽'); expect(number).to_be_visible(timeout=15_000); many.wait_for_timeout(900); pages_there = inner.locator('[data-preview]').count()
    many.add_init_script("if (window.top === window) { window.shown = []; const look = () => { const n = document.querySelector('[data-reading-name]')?.textContent; if (n && n !== shown.at(-1)) shown.push(n); requestAnimationFrame(look) }; requestAnimationFrame(look) }") # (all are opened once, and only the one added is shown)
    inner.locator('body').evaluate("(b, data) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], '더한 것.pdf', { type: 'application/pdf' })); for (const type of ['dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true })) }", base64.b64encode(make_pdf(5)).decode())
    strip = many.get_by_role('tab'); expect(strip).to_have_count(2, timeout=20_000); shown = many.evaluate('window.shown'); assert shown == ['더한 것.pdf'], shown; assert many.url.startswith(f'{site}/pdfcat/#view/') and [x.get_attribute('title') for x in strip.all()] == ['내 문서.pdf', '더한 것.pdf'], (many.url, [x.get_attribute('title') for x in strip.all()]); expect(many).to_have_title('더한 것.pdf'); many.wait_for_timeout(900); many.reload(); expect(strip).to_have_count(2, timeout=15_000)
    # and one by its address, there and in a PDF's own page; what's no PDF is told
    def by_address(where, url): where.get_by_role('button', name='파일을 탭으로 열기').click(); where.get_by_role('menuitem', name='주소로 열기').click(); where.get_by_role('textbox', name='주소').fill(url); where.get_by_role('button', name='열기', exact=True).click()
    # one that can't be read again: the browser's own viewer (its dark page) stays with it, as it was, rather than nothing, and the page isn't loaded again
    gone = ctx.new_page(); gone.goto(f'{site}/once.pdf'); expect(gone.locator('iframe')).to_have_count(0, timeout=20_000); gone.wait_for_timeout(1500); assert Site.once == 2 and gone.evaluate('document.contentType') == 'application/pdf' and 'rgb(40, 40, 40)' in gone.evaluate('getComputedStyle(document.body).backgroundColor'), (Site.once, gone.evaluate('document.body && document.body.outerHTML.slice(0, 200)')); gone.close()
    asked = len(confirmed); by_address(many, f'{site}/typed.pdf'); expect(strip).to_have_count(3, timeout=15_000); expect(many).to_have_title('typed.pdf'); by_address(many, f'{site}/page'); expect(many.get_by_text('PDF가 아닙니다')).to_be_visible(); expect(strip).to_have_count(3); many.close()
    own = ctx.new_page(); own.goto(f'{site}/typed.pdf'); inner = own.frame_locator('iframe'); expect(inner.get_by_role('textbox', name='쪽')).to_be_visible(timeout=15_000); own.wait_for_timeout(900); by_address(inner, f'{site}/strict.pdf'); expect(own.get_by_role('tab')).to_have_count(2, timeout=20_000); assert '#view/' in own.url, own.url; own.close()
    # an extension that says nothing to it (an older one): that's told, and the file has a window of its own
    own = ctx.new_page(); own.goto(f'{site}/typed.pdf'); inner = own.frame_locator('iframe'); expect(inner.get_by_role('textbox', name='쪽')).to_be_visible(timeout=15_000); own.wait_for_timeout(900); inner.locator('body').evaluate("() => { const send = window.postMessage.bind(window); window.postMessage = (m, ...how) => { if (m?.type !== 'move') send(m, ...how) } }")
    with own.expect_file_chooser() as fc: inner.get_by_role('button', name='파일을 탭으로 열기').click(); inner.get_by_role('menuitem', name='파일 열기').click()
    fc.value.set_files([{'name': '따로.pdf', 'mimeType': 'application/pdf', 'buffer': make_pdf(2)}]); expect(inner.get_by_text('확장이 응답하지 않습니다')).to_be_visible(); expect(inner.get_by_text('탭으로 여는 중')).to_have_count(0); own.close(); [q.close() for q in ctx.pages if q.url.startswith(f'{site}/pdfcat/#view/') and q.title() == '따로.pdf']
    plain.goto(f'{site}/page'); plain.wait_for_timeout(600); assert plain.url.endswith('/page') and plain.locator('iframe').count() == 0
    # a PDF in a frame that's most of the page: the viewer there, called as the page is; one small in a page is left as it is
    framed = ctx.new_page(); framed.goto(f'{site}/stamp'); there = framed.frame_locator('iframe').frame_locator('iframe'); expect(there.locator('[data-preview] canvas').first).to_be_visible(timeout=15_000)
    assert framed.url.endswith('/stamp'); framed.close()
    small = ctx.new_page(); small.goto(f'{site}/small'); small.wait_for_timeout(2500); assert not [f.url for f in small.frames if '/pdfcat/' in f.url], [f.url for f in small.frames]; small.close()
    # a web page as a PDF, by its address: read in a tab that's gone then, as it was shown, without what stays in the window. Its text is text.
    assert len(confirmed) > asked, confirmed  # (allowed already, and asked all the same)
    count = len(names(editor)); tabs = len(ctx.pages); editor.bring_to_front(); editor.evaluate('document.activeElement.blur()'); editor.evaluate('delete window.showSaveFilePicker'); editor.keyboard.press('u'); asks = editor.get_by_role('dialog'); asks.get_by_role('textbox', name='주소').fill(f'{site}/article'); asks.get_by_role('button', name='PDF 만들기').click()
    expect(editor.locator('[data-tab]')).to_have_count(count + 1, timeout=40_000); assert names(editor)[-1] == '글_ 하나_둘.pdf' and len(ctx.pages) == tabs, (names(editor), [q.url for q in ctx.pages]); editor.wait_for_timeout(800)
    with editor.expect_download() as d: editor.keyboard.press('Control+s')
    r = PdfReader(d.value.path()); text = ' '.join(q.extract_text() for q in r.pages); links = [a.get_object()['/A']['/URI'] for q in r.pages for a in q.get('/Annots') or []]; assert len(r.pages) > 1 and all(w in text for w in ('제목입니다', 'Hello web page', 'by script', '마지막 줄')) and '메뉴 막대' not in text and links == [f'{site}/page'] and r.pages[0].images, (len(r.pages), text[:300], links)
    if len(sys.argv) > 1: d.value.save_as(sys.argv[1] + '/web.pdf')
    # the family's apps (see apps/extension/family.ts): at *.ghyeok.com they may ask it what it is and what it does, and have a PDF opened in pdfcat where reading it is allowed; anywhere, only that it's there
    ext_id = sw.url.split('/')[2]; ask = "([id, m]) => new Promise((done) => chrome.runtime.sendMessage(id, m, done))"
    for host in ('https://bibcat.ghyeok.com', 'https://other.example'): ctx.route(f'{host}/**', lambda r: r.fulfill(content_type='text/html', body='<h1>cat</h1>'))
    fam = ctx.new_page(); fam.goto('https://bibcat.ghyeok.com/'); said = fam.evaluate(ask, [ext_id, {'type': 'hello'}])
    assert said['app'] == 'pdfcat' and said['version'] == version and said['protocol'] == 1 and said['caps'] == ['hello', 'open'] and said['editor'], said
    said = fam.evaluate(ask, [ext_id, {'type': 'meow'}]); assert said == {'ok': False, 'reason': 'unknown'}, said
    said = fam.evaluate(ask, [ext_id, {'type': 'open', 'url': 'https://example.org/x.pdf'}]); assert said == {'ok': False, 'reason': 'permission'}, said
    count = len(names(editor)); fam.goto(f'{site}/page'); said = fam.evaluate(ask, [ext_id, {'type': 'open', 'url': f'{site}/paper?id=7', 'mode': 'edit'}]); assert said == {'ok': True}, said
    expect(editor.locator('[data-tab]')).to_have_count(count + 1, timeout=15_000); assert names(editor)[-1] == 'paper.pdf', names(editor)
    fam.goto('https://other.example/'); assert fam.evaluate('() => typeof globalThis.chrome?.runtime?.sendMessage') == 'undefined'
    said = fam.evaluate("id => fetch(`chrome-extension://${id}/hello.json`).then((r) => r.json())", ext_id); assert said == {'app': 'pdfcat', 'version': version, 'protocol': 1, 'caps': ['hello', 'open']}, said; fam.close()
    # an app of the family on a server of one's own: linked once in the extension's page, then asked through the bridge; another port of it isn't linked
    via = """m => new Promise((done) => { const id = Math.random(); addEventListener('message', (e) => { if (e.data?.source === 'csw-family' && e.data.from === 'pdfcat' && e.data.id === id) done(e.data.answer) }); postMessage({ source: 'csw-family', to: 'pdfcat', id, message: m }, location.origin); setTimeout(() => done(null), 3000) })"""
    ctx.route('https://mine.example*/**', lambda r: r.fulfill(content_type='text/html', body='<h1>my cat</h1>'))
    mine = ctx.new_page(); mine.goto('https://mine.example/'); assert mine.evaluate(via, {'type': 'hello'}) is None  # (not linked yet: no bridge)
    linker = ctx.new_page(); linker.goto(f'chrome-extension://{ext_id}/link.html?origin=https://mine.example'); expect(linker.locator('#where')).to_have_text('https://mine.example')
    with linker.expect_event('close'): linker.locator('#go').click()
    mine.add_init_script("window.heard = []; addEventListener('message', (e) => e.data?.source === 'csw-family' && heard.push(e.data.type ?? 'answer'))")
    mine.reload(); mine.wait_for_function('heard.includes("here")'); said = mine.evaluate(via, {'type': 'hello'}); assert said and said['app'] == 'pdfcat' and said['caps'] == ['hello', 'open'] and said['editor'], said
    count = len(names(editor)); said = mine.evaluate(via, {'type': 'open', 'url': f'{site}/paper?id=7', 'mode': 'edit'}); assert said == {'ok': True}, said; expect(editor.locator('[data-tab]')).to_have_count(count + 1)
    mine.goto('https://mine.example:8443/'); said = mine.evaluate(via, {'type': 'hello'}); assert said == {'ok': False, 'reason': 'origin'}, said
    # undone in the settings: no bridge there any more
    setup = ctx.new_page(); setup.goto(f'chrome-extension://{ext_id}/setup.html'); row = setup.locator('#linked li'); expect(row).to_have_count(1); expect(row).to_contain_text('https://mine.example'); row.get_by_role('button').click(); expect(setup.locator('#linked .box')).to_be_hidden()
    mine.goto('https://mine.example/'); assert mine.evaluate(via, {'type': 'hello'}) is None
    # linked in the settings too, by its address; what's no address is told
    box = setup.locator('#linked input'); box.fill('ghyeok'); setup.locator('#linked form button:not(#find)').click(); expect(setup.locator('#linked .wrong')).to_be_visible()
    box.fill('https://mine.example/some/page'); setup.locator('#linked form button:not(#find)').click(); expect(row).to_have_count(1); expect(row).to_contain_text('https://mine.example'); expect(setup.locator('#linked .wrong')).to_be_hidden(); assert box.input_value() == ''
    # found through it: the apps its computer says it has (/.well-known/csw-studio.json), first in the list, to be linked or ignored; what's ignored isn't found again
    ctx.route('https://mine.example/.well-known/csw-studio.json', lambda r: r.fulfill(content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps({'apps': [{'app': 'bibcat', 'port': 10001}, {'app': 'tabcat', 'address': 'https://other.example'}, {'app': 'pdfcat-web', 'address': 'https://pdfcat.ghyeok.com'}]})))
    setup.locator('#find').click(); first = row.first; expect(row).to_have_count(3); expect(first).to_contain_text('bibcat'); expect(row.nth(1)).to_contain_text('tabcat'); expect(row.nth(2)).to_contain_text('https://mine.example')
    row.nth(1).get_by_role('button', name='Ignore').click(); expect(row).to_have_count(2); setup.locator('#find').click(); expect(setup.locator('#find')).to_be_enabled(); expect(row).to_have_count(2)
    first.get_by_role('button', name='Link').click(); expect(setup.locator('#linked li[data-found]')).to_have_count(0); expect(row).to_have_count(2); expect(row.first).to_contain_text('https://mine.example')
    # more than five: the list stops growing and scrolls, with its own bar
    for port in range(2, 7): box.fill(f'https://mine.example:{port}'); setup.locator('#linked form button:not(#find)').click(); setup.wait_for_timeout(150)
    expect(row).to_have_count(7); listed = setup.locator('#linked ul'); setup.wait_for_timeout(400); assert listed.evaluate('e => e.clientHeight') == 5 * 44 and listed.evaluate('e => e.scrollHeight > e.clientHeight')
    listed.evaluate('e => e.scrollTop = 100'); expect(setup.locator('#linked .thumb')).to_have_attribute('data-shown', 'true')
    for port in range(2, 7): setup.locator(f'#linked li[data-key="linked https://mine.example:{port}"]').get_by_role('button').click(); setup.wait_for_timeout(100)
    expect(row).to_have_count(2); setup.close()
    mine.reload(); said = mine.evaluate(via, {'type': 'hello'}); assert said and said['app'] == 'pdfcat', said; mine.close()
    # (and what isn't to be linked: *.ghyeok.com, which needs it not, and what's no web page)
    for wrong in ('https://bibcat.ghyeok.com', 'javascript:alert(1)'):
        linker = ctx.new_page(); linker.goto(f'chrome-extension://{ext_id}/link.html?origin={wrong}'); expect(linker.locator('#go')).to_be_hidden(); linker.close()
    ctx.close()
print('all passed')
