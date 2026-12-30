"""Tables and text read out of a scan by askcat (the Ask askcat tool's "Table" and "Read text"), against a corecat server with
pdfcat's plugin and a stand-in for askcat (it keeps what it's asked and the pictures it's given; it answers a table with a fixed
Markdown table, in a code fence as a model may, and anything else with a line of text and maths), through corecat's test hub:
- a scanned page (only a picture: no text of its own) in My files; a box drawn over its table; "Table": askcat is sent the part as a
  PNG, and nothing else, and asked for a Markdown table; it's shown as a table; copied as CSV, downloaded as CSV (UTF-8 with its mark),
  a formula-looking cell as text; kept as a note beside the PDF
- "Read text": the picture only, asked for its text as Markdown; the maths drawn
- a model that can't see pictures: said so, and nothing asked
Made-up files only. Build first (npm run build), then: uv run python tests/test_ask_scans.py"""
import hashlib, io, json, os, pathlib, re, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from editor import editor, scans, ROOT

def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

SERVER, HUB_PORT = free(), free()
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PASSWORD = 'correct horse'
TABLE = '```markdown\n| Item | Qty | Note |\n|---|---:|---|\n| Tuna, canned | 3 | "best" |\n| 우유 | -2 | =SUM(A1) |\n| **Total** | 1 | |\n```'
TEXT = '# Ledger\n\nThe sum is $a^2 + b^2$.'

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
import io
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
from PIL import Image
askcat = App(name='askcat', version='1.0.0', provides=['ask'])
mode, seen = ['ready'], {{'asked': [], 'pictures': []}}
@askcat.route.get('/mode')
async def set_mode(user, to: str = 'ready'):
    mode[0] = to; return {{}}
@askcat.route.get('/seen')
async def see(user): return seen
class StandIn:
    def ready(self, user): return {{'ready': True, 'model': 'stand-in'}} if mode[0] == 'ready' else {{'ready': False, 'why': mode[0]}}
    def picture(self, user, app, data, type):
        w, h = Image.open(io.BytesIO(data)).size
        seen['pictures'].append({{'type': type, 'png': data[:8] == b'\\x89PNG\\r\\n\\x1a\\n', 'width': w, 'height': h}}); return {{'file': f"p{{len(seen['pictures'])}}"}}
    def start(self, asking):
        seen['asked'].append({{'app': asking.app, 'prompt': asking.prompt, 'context': asking.context}})
        if asking.lent is not None: asking.lent.close()
        return {{'run': f"r{{len(seen['asked'])}}", 'chat': 'c1'}}
    def state(self, user, app, run, after, tafter):
        said = {TABLE!r} if 'Write that table out' in seen['asked'][int(run[1:]) - 1]['prompt'] else {TEXT!r}
        return {{'at': after, 'text': said[after:], 'done': True}}
    def stop(self, user, app, run): pass
    def approve(self, user, app, run, card, say, words): pass
@askcat.provide('ask')
def provide(core): return StandIn()
import corecat.core; corecat.core.API_PER_MINUTE = 5000
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, askcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})

def ledger():
    """A scanned-looking page: a sheet of paper, a little grey, a ruled table with words in it, as a JPEG"""
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (1240, 1754), (246, 244, 238)); g = ImageDraw.Draw(im)
    for i, row in enumerate([['Item', 'Qty', 'Note'], ['Tuna, canned', '3', '"best"'], ['Milk', '-2', '=SUM(A1)'], ['Total', '1', '']]):
        for k, cell in enumerate(row): g.rectangle([160 + k * 300, 300 + i * 90, 460 + k * 300, 390 + i * 90], outline=(30, 30, 30), width=3); g.text((180 + k * 300, 330 + i * 90), cell, fill=(20, 20, 20))
    out = io.BytesIO(); im.save(out, 'JPEG', quality=80); return out.getvalue(), 1240, 1754

CSV = 'Item,Qty,Note\r\n"Tuna, canned",3,"""best"""\r\n우유,-2,\'=SUM(A1)\r\nTotal,1,\r\n'

try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    home = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    pdf = scans([ledger()]); h = hashlib.sha256(pdf).hexdigest()
    u = boss.post('/api/pdfcat/store/uploads', json={'parent': home, 'name': 'ledger.pdf', 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
    for b in u['missing']: boss.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{b}", content=pdf).raise_for_status()
    boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
    listing = lambda: {n['name']: n for n in boss.get(f'/api/pdfcat/store?folder={home}').json()['nodes']}
    seen = lambda: boss.get('/api/askcat/seen').json()

    with editor() as ed:
        page, ctx, tabs, shot = ed.use('page ctx tabs shot')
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
        drive.get_by_text('ledger.pdf').dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1000)
        tool = page.get_by_role('button', name='askcat에게 묻기', exact=True); expect(tool).to_be_visible(timeout=15_000); tool.click(); expect(page.locator('[data-ask-bar]')).to_be_visible()
        layer = page.locator('[data-ask-layer]').first; expect(layer).to_be_visible(); page.wait_for_timeout(700); b = layer.bounding_box()
        page.mouse.move(b['x'] + b['width'] * 0.1, b['y'] + b['height'] * 0.15); page.mouse.down(); page.mouse.move(b['x'] + b['width'] * 0.9, b['y'] + b['height'] * 0.4, steps=6); page.mouse.up()
        box = page.locator('[data-ask-popover]'); expect(box).to_be_visible(timeout=15_000)
        # "Table": the part's picture only (a scan has no words of its own), asked for a Markdown table; shown as one
        box.locator('[data-scan=table]').click(); result = box.locator('[data-scan-result=table][data-scan-done]'); expect(result).to_be_visible(timeout=15_000)
        expect(result.locator('table th').first).to_have_text('Item'); expect(result.locator('table tr')).to_have_count(4); expect(result.locator('table td').first).to_have_text('Tuna, canned')
        asked = seen()['asked'][-1]; assert 'Write that table out as one Markdown table' in asked['prompt'] and [p['kind'] for p in asked['context']] == ['picture'], asked
        pic = seen()['pictures']; assert len(pic) == 1 and pic[0]['png'] and pic[0]['width'] > pic[0]['height'], pic
        assert 'rgb(74, 114, 216)' in box.locator('[data-scan=table] svg').evaluate('e => getComputedStyle(e).color'), 'askcat ink'
        shot(page, 'ask-scan-table')
        # as CSV: copied, and downloaded (with UTF-8's mark, for a spreadsheet)
        box.locator('[data-scan-copy-csv]').click(); page.wait_for_timeout(300); assert page.evaluate('navigator.clipboard.readText()') == CSV, repr(page.evaluate('navigator.clipboard.readText()'))
        box.locator('[data-scan-copy]').click(); page.wait_for_timeout(300); copied = page.evaluate('navigator.clipboard.readText()'); assert copied.startswith('| Item | Qty | Note |') and '```' not in copied, copied
        with page.expect_download() as d: box.locator('[data-scan-csv]').click()
        got = pathlib.Path(d.value.path()).read_bytes(); assert d.value.suggested_filename == 'ledger table.csv' and got == b'\xef\xbb\xbf' + CSV.encode(), (d.value.suggested_filename, got)
        # kept as a note beside the PDF
        keep = box.locator('[data-scan-keep]'); keep.click(); expect(keep).to_have_text('남겼습니다', timeout=15_000)
        notes = listing()['ledger.notes.md']; text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
        assert text.startswith('# Notes on ledger.pdf\n\n## 표\n\n*1쪽 선택 영역 · ') and '| 우유 | -2 | =SUM(A1) |' in text and '```' not in text, text
        # "Read text": the picture only, asked for its text; the maths drawn
        box.locator('[data-scan=text]').click(); result = box.locator('[data-scan-result=text][data-scan-done]'); expect(result).to_be_visible(timeout=15_000)
        expect(result.locator('h1')).to_have_text('Ledger'); expect(result.locator('[data-math]')).to_have_count(1)
        asked = seen()['asked'][-1]; assert 'Write out all the text' in asked['prompt'] and [p['kind'] for p in asked['context']] == ['picture'], asked
        expect(box.locator('[data-scan-csv]')).to_have_count(0); expect(box.locator('[data-scan-keep]')).to_have_text('메모로 남기기')
        # a model that can't see pictures: said so, nothing asked
        boss.get('/api/askcat/mode', params={'to': 'no-sight'}); n = len(seen()['asked'])
        box.locator('[data-scan=table]').click(); note = box.locator('[data-scan-note=no-sight]'); expect(note).to_contain_text('그림을 보는 모델'); shot(page, 'ask-scan-no-sight')
        assert len(seen()['asked']) == n; expect(box.locator('[data-scan-copy]')).to_have_count(0)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
