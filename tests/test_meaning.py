"""The bookshelf searched by what it's about, in pdfcat (MeaningSearch, in the dbcat window), against a corecat server with pdfcat's plugin
through corecat's test hub: a PDF of pdfcat's (in its AppData), asked about; its passage found, with its page; pressed, the PDF opens at
that page. Nothing found: said so. Made-up files only. Build first (npm run build), then: uv run python tests/test_meaning.py"""
import hashlib, io, json, os, pathlib, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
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
from corecat import config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
import corecat.core; corecat.core.API_PER_MINUTE = 5000
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
env = {k: v for k, v in os.environ.items() if not k.startswith('PDFCAT_EMBED_')}
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**env, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})


def text_pdf(pages: list[str]) -> bytes:
    w = PdfWriter()
    for words in pages:
        page = w.add_blank_page(400, 520)
        content = DecodedStreamObject(); content.set_data(f'BT /F1 14 Tf 30 470 Td ({words}) Tj ET'.encode())
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        page[NameObject('/Contents')] = w._add_object(content)
    b = io.BytesIO(); w.write(b); return b.getvalue()


try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    # (a PDF of pdfcat's: put in by it, in its AppData)
    pdf = text_pdf(['Rivers run to the sea.', 'Owls hunt mice at night.', 'Lighthouse keepers watch the rocks.', 'The end.']); h = hashlib.sha256(pdf).hexdigest()
    u = boss.post('/api/pdfcat/store/uploads', json={'name': 'coast.pdf', 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
    for b in u['missing']: boss.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{b}", content=pdf).raise_for_status()
    boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
    got = boss.get('/api/pdfcat/passages', params={'q': 'lighthouse'}).json(); assert got['passages'][0]['page'] == 3, got

    with editor() as ed:
        page, ctx, shot = ed.use('page ctx shot')
        start = page.url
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
        field = drive.locator('#meaning-find'); expect(field).to_have_attribute('placeholder', 'PDF에서 내용으로 찾기…')
        # nothing about it: said so; Back: the files again
        field.fill('elephants'); field.press('Enter'); expect(drive.locator('[data-meaning-none]')).to_be_visible(timeout=15_000)
        drive.locator('[data-meaning-back]').click(); expect(drive.locator('[data-meaning-found]')).to_have_count(0); expect(field).to_have_value('')
        # found: its name, page and words; by words (no model for meaning here), said so
        field.fill('lighthouse keepers'); field.press('Enter')
        hit = drive.locator('[data-passage]').first; expect(hit).to_be_visible(timeout=15_000)
        expect(hit).to_contain_text('coast.pdf'); expect(hit).to_contain_text('3쪽'); expect(hit).to_contain_text('Lighthouse keepers watch the rocks.')
        expect(drive.locator('[data-meaning-words]')).to_be_visible(); shot(page, 'meaning-found')
        # pressed: the PDF open, at that page
        hit.click(); expect(drive).to_have_count(0)
        pages = page.locator('[data-preview]'); expect(pages.first).to_be_visible(timeout=15_000); expect(pages).to_have_count(4)
        for _ in range(40):  # (the preview at page 3, the pages before it above)
            p3, p1 = pages.nth(2).bounding_box(), pages.nth(0).bounding_box()
            if p3 and p1 and 0 <= p3['y'] < 200 and p1['y'] < 0: break
            page.wait_for_timeout(150)
        else: raise AssertionError(f'not at page 3: {p1}, {p3}')
        shot(page, 'meaning-opened')
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
