"""A reference cited in a PDF, looked up in the person's bibcat library (task 109, 5), against a corecat server with pdfcat's plugin and
a stand-in for bibcat's plugin (its tools find and add, as bibcat has them, and add's card; it keeps what it was asked), through
corecat's test hub:
- a citation with a link of its own ("[1]") clicked: its entry, found in bibcat by its DOI: "In your library", and bibcat opened at that reference (#item=)
- one by name and year without a link ("Quill (2021)"), made a link to its entry: not in the library; "Add to bibcat" shows bibcat's
  card first, nothing added till "Add"; then added, and in the library
- bibcat without its tools: nothing of it, the usual button as before
Made-up files only. Build first (npm run build), then: uv run python tests/test_citing.py"""
import hashlib, io, json, os, pathlib, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from pypdf import PdfWriter
from pypdf.annotations import Link
from pypdf.generic import DecodedStreamObject, DictionaryObject, Fit, NameObject
from editor import editor, ROOT


def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]


SERVER, HUB_PORT = free(), free()
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PASSWORD = 'correct horse'

hub_out = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-hub-'))
subprocess.run(['node', 'node_modules/@corecat/client/test-hub/build.mjs', '--app', 'pdfcat', '--out', str(hub_out)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
               env={**os.environ, 'PATH': f"{ROOT / '.venv/bin'}:{os.environ['PATH']}"})
(hub_out / '_corecat').mkdir(); (hub_out / '_corecat/site.json').write_text('{}')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
hub_srv = http.server.ThreadingHTTPServer(('127.0.0.1', HUB_PORT), functools.partial(Quiet, directory=str(hub_out)))
threading.Thread(target=hub_srv.serve_forever, daemon=True).start()

data = tempfile.mkdtemp(prefix='pdfcat-srv-')
SERVE = f"""
import re
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
bibcat = App(name='bibcat', version='2.4.0', caps=['add', 'add-once', 'collections'])
library = [{{'id': 'r1', 'title': 'Whisker-guided navigation in house cats', 'authors': 'Ilse Marrow, Tom Fennel', 'year': 2019, 'doi': '10.5555/whisk.2019.7'}}]
calls, kept = [], {{}}
@bibcat.route.get('/calls')
async def see(user): return calls
@bibcat.route.get('/off')
async def off(user):
    kept.update(bibcat.tools); bibcat.tools.clear(); return {{}}
@bibcat.tool('find', 'Find references.', params={{'words': {{'type': 'string'}}}}, kind='read')
def find(call):
    calls.append(['find', call.args['words']]); words = call.args['words'].lower().split()
    return {{'references': [r for r in library if all(w in ' '.join(map(str, r.values())).lower() for w in words)]}}
def card(user, args, lang): return ('bibcat 서재에 추가: ' if lang == 'ko' else 'Add: ') + ', '.join(args['ids'])
@bibcat.tool('add', 'Add references by DOIs.', params={{'ids': {{'type': 'array', 'items': {{'type': 'string'}}}}}}, kind='change', card=card)
def add(call):
    calls.append(['add', call.args['ids']])
    new = [{{'id': 'r2', 'title': 'On the purring of large cats', 'authors': 'Ada Quill', 'year': 2021, 'doi': d}} for d in call.args['ids']]
    library.extend(new); return {{'added': [{{'id': n['id'], 'title': n['title'], 'year': n['year']}} for n in new]}}
import corecat.core; corecat.core.API_PER_MINUTE = 5000
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, bibcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})


def paper() -> bytes:
    """Three pages: "[1]" with a link to its entry; "Quill (2021)" without one; the references"""
    w = PdfWriter(); font = DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})
    pages = [b'BT /F1 12 Tf 40 600 Td (Cats steer by their whiskers [1], as is well known.) Tj ET',
             b'BT /F1 12 Tf 40 600 Td (Purring was measured by Quill \\(2021\\) in quiet rooms.) Tj ET',
             b'BT /F1 12 Tf 40 600 Td (References) Tj ET'
             b' BT /F1 8 Tf 40 580 Td ([1] I. Marrow and T. Fennel. Whisker-guided navigation in house cats. Journal of Feline Studies, 2019. doi:10.5555/whisk.2019.7) Tj ET'
             b' BT /F1 8 Tf 40 566 Td ([2] A. Quill. On the purring of large cats. Proceedings of Cat Science, 2021. doi:10.5555/purr.21) Tj ET'
             b' BT /F1 8 Tf 40 552 Td ([3] O. Vale and S. Park. Tails as rudders. Cat Letters, 2018.) Tj ET']
    for data in pages:
        pg = w.add_blank_page(640, 760); c = DecodedStreamObject(); c.set_data(data); pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): font}); pg[NameObject('/Contents')] = w._add_object(c)
    # ("[1]": about where it's written, 12 pt Helvetica from x 40)
    w.add_annotation(0, Link(rect=(205, 596, 222, 612), target_page_index=2, fit=Fit.xyz(40, 590, 0)))
    b = io.BytesIO(); w.write(b); return b.getvalue()


try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    home = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    pdf = paper(); h = hashlib.sha256(pdf).hexdigest()
    u = boss.post('/api/pdfcat/store/uploads', json={'parent': home, 'name': 'whiskers.pdf', 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
    for b in u['missing']: boss.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{b}", content=pdf).raise_for_status()
    boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
    calls = lambda: boss.get('/api/bibcat/calls').json()

    with editor() as ed:
        page, ctx, tabs, shot = ed.use('page ctx tabs shot')
        start = page.url
        # (nothing goes anywhere else: the reference check isn't said yes to, and bibcat's page is stood in for)
        outside = []; ctx.route('https://**', lambda r: (outside.append(r.request.url), r.fulfill(status=200, content_type='text/html', body='<title>bibcat</title>')))
        ctx.add_init_script(f"localStorage.setItem('pdfcat:hub', {json.dumps(HUB)})"); page.reload()
        account = page.locator('#btn-account'); expect(account).to_have_text('계정', timeout=15_000)
        account.click(); page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
        page.fill('#server', SRV); page.click('button')
        page.wait_for_url(lambda u: u.startswith(f'{SRV}/login')); page.wait_for_selector('#username', state='visible')
        page.fill('#username', 'boss'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
        page.wait_for_url(lambda u: u.startswith(f'{SRV}/connect?')); page.wait_for_selector('#go', state='visible'); page.click('#go')
        page.wait_for_url(lambda u: u.startswith(start.split('#')[0]), timeout=15_000)
        expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        page.click('#shelf-empty'); drive = page.locator('#drive'); expect(drive).to_be_visible()
        drive.get_by_text('whiskers.pdf').dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000)
        previews = page.locator('[data-preview]')

        # "[1]", the paper's own link: its entry, in the library by its DOI
        own = previews.nth(0).locator('[data-link]'); expect(own).to_have_count(1, timeout=15_000); own.click()
        popup = page.locator('[data-reference]'); expect(popup).to_contain_text('Whisker-guided navigation in house cats')
        there = popup.locator('[data-in-bibcat=there]'); expect(there).to_contain_text('내 서재에 있음', timeout=15_000)
        assert ['find', '10.5555/whisk.2019.7'] in calls(), calls()
        expect(popup.get_by_role('button', name='bibcat에 추가')).to_have_count(0); shot(page, 'cite-there')
        with page.expect_popup() as pop: there.get_by_role('button', name='bibcat에서 열기').click()
        assert pop.value.url.endswith('/#item=r1') or '#item=r1' in pop.value.url, pop.value.url  # (that reference itself, bibcat 2.4)
        pop.value.close(); page.bring_to_front(); page.keyboard.press('Escape'); expect(popup).to_have_count(0)

        # "Quill (2021)", written without a link: made one, to its entry; not in the library
        previews.nth(1).scroll_into_view_if_needed(); made = previews.nth(1).locator('[data-link]:not([data-url])'); expect(made).to_have_count(1, timeout=15_000); made.click()
        expect(popup).to_contain_text('On the purring of large cats'); not_there = popup.locator('[data-in-bibcat=not]'); expect(not_there).to_contain_text('내 서재에 없음', timeout=15_000)
        # (bibcat's card first: nothing added till it's said yes to)
        not_there.get_by_role('button', name='bibcat에 추가').click(); card = popup.locator('[data-cite-card]'); expect(card).to_contain_text('bibcat 서재에 추가: 10.5555/purr.21')
        assert not [c for c in calls() if c[0] == 'add'], calls(); shot(page, 'cite-card')
        card.get_by_role('button', name='취소').click(); expect(card).to_have_count(0); assert not [c for c in calls() if c[0] == 'add'], calls()
        not_there.get_by_role('button', name='bibcat에 추가').click(); card.get_by_role('button', name='추가', exact=True).click()
        expect(page.get_by_text('bibcat에 1건 추가됨')).to_be_visible(timeout=15_000); expect(popup.locator('[data-in-bibcat=there]')).to_be_visible()
        assert [c for c in calls() if c[0] == 'add'] == [['add', ['10.5555/purr.21']]], calls()
        page.keyboard.press('Escape'); expect(popup).to_have_count(0)

        # bibcat without its tools: nothing of this; the usual button
        boss.get('/api/bibcat/off').raise_for_status(); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        page.wait_for_timeout(1000)
        if not page.locator('[data-page]').count():
            page.click('#shelf-empty'); expect(drive).to_be_visible(); drive.get_by_text('whiskers.pdf').dblclick(); expect(drive).to_have_count(0)
        own = previews.nth(0).locator('[data-link]'); expect(own).to_have_count(1, timeout=15_000); page.wait_for_timeout(500); own.click()
        expect(popup).to_contain_text('Whisker-guided navigation in house cats'); expect(popup.get_by_role('button', name='bibcat에 추가')).to_be_visible(timeout=15_000)
        page.wait_for_timeout(800); expect(popup.locator('[data-in-bibcat]')).to_have_count(0)
        assert all(u.startswith('https://bibcat.') for u in outside), outside
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
