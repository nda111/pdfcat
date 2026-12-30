"""Ask askcat (the tool, corecat 1.11's AskBox), against a corecat server with pdfcat's plugin and a stand-in for askcat (the 'ask'
service: it keeps what it's asked and the pictures it's given, and answers in Markdown), through corecat's test hub:
- a PDF in My files opened; the tool taken; a box drawn on its page: askcat's box opens by it, with the part as a PNG (the page's
  words in it as text too), in askcat's cornflower
- asked, answered: kept as a note, "tale.notes.md" beside the PDF in My files; kept again, added at its end, one file still; the notes
  shown in pdfcat (the tool's Notes)
- text selected first, then the tool: asked about that text (and the PDF itself named, its page)
- askcat not for this account: no tool at all
Made-up files only. Build first (npm run build), then: uv run python tests/test_asking.py"""
import hashlib, json, os, pathlib, re, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from editor import editor, ROOT

def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

SERVER, HUB_PORT = free(), free()
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PASSWORD = 'correct horse'
ANSWER = 'It says **whiskers grow at night**.\n\n- one\n- two'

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
    def state(self, user, app, run, after, tafter): return {{'at': after, 'text': {ANSWER!r}[after:], 'done': True}}
    def stop(self, user, app, run): pass
    def approve(self, user, app, run, card, say, words): pass
@askcat.provide('ask')
def provide(core): return StandIn()
import corecat.core; corecat.core.API_PER_MINUTE = 5000
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, askcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})

def tale():
    text = b'BT /F1 24 Tf 72 700 Td (Whiskers grow at night) Tj ET BT /F1 24 Tf 72 300 Td (Far below, nothing) Tj ET'
    objs = {1: b'<</Type/Catalog/Pages 2 0 R>>', 2: b'<</Type/Pages/Count 1/Kids[3 0 R]>>',
            3: b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>',
            4: f'<</Length {len(text)}>>stream\n'.encode() + text + b'\nendstream', 5: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'}
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k, body in objs.items(): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + body + b'\nendobj\n'
    start = len(out); out += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() for k in sorted(at)) + f'trailer<</Size {len(objs) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n'.encode()
    return bytes(out)

try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    # (the PDF in My files, as dbcat would have put it there)
    home = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    pdf = tale(); h = hashlib.sha256(pdf).hexdigest()
    u = boss.post('/api/pdfcat/store/uploads', json={'parent': home, 'name': 'tale.pdf', 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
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
        # the PDF opened from My files
        page.click('#shelf-empty'); drive = page.locator('#drive'); expect(drive).to_be_visible()
        drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1000)
        tool = page.get_by_role('button', name='askcat에게 묻기', exact=True)
        expect(tool).to_be_visible(timeout=15_000)
        assert tool.get_attribute('title') == 'askcat에게 묻기' and not page.locator('[title*="undefined"]').count(), 'no shortcut: no brackets'
        assert 'rgb(74, 114, 216)' in tool.locator('svg').first.evaluate('e => getComputedStyle(e).color'), 'the mark in askcat ink'
        # a box drawn over the first line: askcat's box by it, a picture of that part and its words
        tool.click(); expect(page.locator('[data-ask-bar]')).to_be_visible()
        layer = page.locator('[data-ask-layer]').first; expect(layer).to_be_visible(); page.wait_for_timeout(700); b = layer.bounding_box()  # (once the tool's bar is in and the pages have moved down for it)
        x0, y0 = b['x'] + b['width'] * 0.08, b['y'] + b['height'] * 0.12; page.mouse.move(x0, y0); page.mouse.down()
        page.mouse.move(b['x'] + b['width'] * 0.75, b['y'] + b['height'] * 0.22, steps=6); expect(page.locator('[data-ask-drawn]')).to_be_visible(); page.mouse.up()
        box = page.locator('[data-ask-popover]'); expect(box).to_be_visible(timeout=15_000)
        expect(box.locator('[data-ask-chip=picture]')).to_contain_text('1쪽 선택 영역'); expect(box.locator('[data-ask-chip=text]')).to_contain_text('1쪽 선택 영역의 텍스트')
        assert box.locator('.corecat-ask').count() >= 1 and 'rgb(100, 149, 237)' in box.locator('[data-ask-send]').evaluate('e => getComputedStyle(e).backgroundColor'), 'askcat cornflower'
        pic = seen()['pictures']; assert len(pic) == 1 and pic[0]['png'] and pic[0]['type'] == 'image/png' and pic[0]['width'] > pic[0]['height'] > 100, pic
        top = box.bounding_box()['y']; assert top >= b['y'] + b['height'] * 0.22 + 4, (top, b)  # (below what was drawn)
        shot(page, 'ask-box')
        # asked: what was drawn, with the words in it
        box.locator('[data-ask-field]').fill('What does it say?'); page.keyboard.press('Enter')
        expect(box.locator('[data-ask-answer] strong')).to_have_text('whiskers grow at night', timeout=15_000)
        asked = seen()['asked'][-1]; assert asked['app'] == 'pdfcat' and asked['prompt'] == 'What does it say?', asked
        parts = {p['kind']: p for p in asked['context']}; assert parts['picture']['file'] == 'p1' and 'Whiskers grow at night' in parts['text']['text'] and 'Far below' not in parts['text']['text'], asked
        # kept as a note beside the PDF
        keep = box.locator('[data-ask-keep]'); expect(keep).to_have_text('메모로 남기기'); keep.click(); expect(keep).to_have_text('남겼습니다', timeout=15_000)
        expect(page.get_by_text('PDF 옆 tale.notes.md에 남겼습니다.')).to_be_visible()
        notes = listing()['tale.notes.md']; text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
        assert text.startswith('# Notes on tale.pdf\n\n## What does it say?\n\n*1쪽 선택 영역 · ') and '· askcat*' in text and text.rstrip().endswith('- two'), text
        # asked again in it, kept again: at the end of the same file
        box.locator('[data-ask-field]').fill('And then?'); page.keyboard.press('Enter'); expect(keep).to_have_text('메모로 남기기', timeout=15_000); keep.click(); expect(keep).to_have_text('남겼습니다', timeout=15_000)
        for _ in range(50):
            text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
            if '## And then?' in text: break
            page.wait_for_timeout(200)
        assert text.count('## ') == 2 and text.index('## What does it say?') < text.index('## And then?'), text
        assert [n for n in listing() if n.endswith('.md')] == ['tale.notes.md'], listing()
        # (Esc closes the box; the Notes show what's kept)
        box.locator('[data-ask-field]').focus(); page.keyboard.press('Escape'); expect(box).to_have_count(0)
        page.locator('[data-ask-notes]').click(); dlg = page.locator('[data-notes-dialog]'); expect(dlg).to_contain_text('PDF 옆 tale.notes.md')
        expect(dlg.locator('h2', has_text='And then?')).to_be_visible(); expect(dlg.locator('strong').first).to_have_text('whiskers grow at night'); shot(page, 'ask-notes')
        page.keyboard.press('Escape'); expect(dlg).to_have_count(0)
        page.get_by_role('button', name='완료').click(); expect(page.locator('[data-ask-bar]')).to_have_count(0); expect(page.locator('[data-ask-layer]')).to_have_count(0)
        # in the viewer (its pages' text laid over them): text selected first, then the tool: asked about that text, no picture
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='뷰어로 열기').click()
        v = pop.value; v.wait_for_load_state('load')
        words = v.locator('[data-text] span', has_text='Whiskers grow at night').first; expect(words).to_be_attached(timeout=20_000)
        words.evaluate('e => { const r = document.createRange(); r.selectNodeContents(e); getSelection().removeAllRanges(); getSelection().addRange(r) }')
        v.get_by_role('button', name='askcat에게 묻기', exact=True).click(); vbox = v.locator('[data-ask-popover]'); expect(vbox).to_be_visible(timeout=15_000)
        expect(vbox.locator('[data-ask-chip=text]')).to_contain_text('1쪽 선택한 텍스트'); v.wait_for_timeout(600); assert vbox.bounding_box()['y'] >= words.bounding_box()['y'] + words.bounding_box()['height'], (vbox.bounding_box(), words.bounding_box()); expect(vbox.locator('[data-ask-chip=picture]')).to_have_count(0)
        vbox.locator('[data-ask-field]').fill('Why?'); v.keyboard.press('Enter'); expect(vbox.locator('[data-ask-answer] strong')).to_be_visible(timeout=15_000)
        asked = seen()['asked'][-1]; assert [p['kind'] for p in asked['context']] == ['text', 'file'] and asked['context'][0]['text'].strip() == 'Whiskers grow at night' and asked['context'][1]['pages'] == [1], asked  # (the PDF itself named too: task 109)
        shot(v, 'ask-selection'); v.close()
        # askcat not for this account: no tool at all (no button that does nothing)
        boss.get('/api/askcat/mode', params={'to': 'account'}); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        page.wait_for_timeout(1000)
        if not page.locator('[data-page]').count():
            page.click('#shelf-empty'); expect(drive).to_be_visible(); drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0)
        expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1500)
        expect(page.get_by_role('button', name='정보')).to_be_visible(); expect(page.get_by_role('button', name='이미지 추출')).to_be_visible(); expect(tool).to_have_count(0)
        # (the hub's and the server's sign-in pages have no favicon.ico: nothing of pdfcat's)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
