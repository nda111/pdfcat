"""The askcat panel in the viewer (task 109), against a corecat server with pdfcat's plugin and a stand-in for askcat (the 'ask' service:
it keeps what it's asked, goes on in a chat it's given, and answers in Markdown naming pages), through corecat's test hub:
- a PDF in My files opened in the viewer; the panel taken from the tools: askcat's, beside the pages; asked: the file as context (its
  node, the first page only) and how to read it by pages through pdfcat's tools, never its text pasted
- pages the answer names ("p. 2", "pages 2–3") go there: clicked in the answer's words, and as buttons under it
- quick asks: a summary (on in the same chat), by section (the outline's sections and their pages in what's asked)
- opened again (the viewer loaded again): the same chat goes on, what was said there, "Continue in askcat"
- my highlights and notes gathered (the file's own: a highlight's words and a note), summarized, kept as a note beside the PDF
- askcat not for this account: no panel at all
Made-up files only. Build first (npm run build), then: uv run python tests/test_ask_panel.py"""
import hashlib, json, os, pathlib, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from editor import editor, ROOT

def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

SERVER, HUB_PORT = free(), free()
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PASSWORD = 'correct horse'
ANSWER = 'It says **whiskers grow at night** (p. 2), and more on pages 2–3; it ends on p. 3.'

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
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
askcat = App(name='askcat', version='1.0.0', provides=['ask'])
mode, seen = ['ready'], {{'asked': []}}
@askcat.route.get('/mode')
async def set_mode(user, to: str = 'ready'):
    mode[0] = to; return {{}}
@askcat.route.get('/seen')
async def see(user): return seen
class StandIn:
    def ready(self, user): return {{'ready': True, 'model': 'stand-in'}} if mode[0] == 'ready' else {{'ready': False, 'why': mode[0]}}
    def picture(self, user, app, data, type): return {{'file': 'p'}}
    def start(self, asking):
        seen['asked'].append({{'app': asking.app, 'prompt': asking.prompt, 'context': asking.context, 'chat': asking.chat}})
        if asking.lent is not None: asking.lent.close()
        return {{'run': f"r{{len(seen['asked'])}}", 'chat': asking.chat or 'c1'}}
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
    """Three pages, an outline of three sections; on the second, a highlight over its words and a note"""
    said = [b'(The beginning) Tj', b'(Whiskers grow at night) Tj', b'(The end of it) Tj']
    texts = [b'BT /F1 24 Tf 72 700 Td ' + s + b' ET' for s in said]
    objs = {1: b'<</Type/Catalog/Pages 2 0 R/Outlines 10 0 R>>', 2: b'<</Type/Pages/Count 3/Kids[3 0 R 4 0 R 5 0 R]>>'}
    for i in range(3):
        objs[3 + i] = f'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 9 0 R>>>>/Contents {6 + i} 0 R{"/Annots[14 0 R 15 0 R]" if i == 1 else ""}>>'.encode()
        objs[6 + i] = f'<</Length {len(texts[i])}>>stream\n'.encode() + texts[i] + b'\nendstream'
    objs[9] = b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'
    objs[10] = b'<</Type/Outlines/First 11 0 R/Last 13 0 R/Count 3>>'
    objs[11] = b'<</Title(Opening)/Parent 10 0 R/Next 12 0 R/Dest[3 0 R/Fit]>>'
    objs[12] = b'<</Title(Whiskers)/Parent 10 0 R/Prev 11 0 R/Next 13 0 R/Dest[4 0 R/Fit]>>'
    objs[13] = b'<</Title(Closing)/Parent 10 0 R/Prev 12 0 R/Dest[5 0 R/Fit]>>'
    objs[14] = b'<</Type/Annot/Subtype/Highlight/Rect[70 692 345 726]/QuadPoints[72 724 340 724 72 694 340 694]/C[1 1 0]/P 4 0 R>>'
    objs[15] = b'<</Type/Annot/Subtype/Text/Rect[420 700 440 720]/C[1 1 0]/Contents(Remember the whiskers)/P 4 0 R>>'
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k, body in objs.items(): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + body + b'\nendobj\n'
    start = len(out); out += f'xref\n0 {max(objs) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() if k in at else b'0000000000 65535 f \n' for k in range(1, max(objs) + 1)) + f'trailer<</Size {max(objs) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n'.encode()
    return bytes(out)

try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    home = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    pdf = tale(); h = hashlib.sha256(pdf).hexdigest()
    u = boss.post('/api/pdfcat/store/uploads', json={'parent': home, 'name': 'tale.pdf', 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
    for b in u['missing']: boss.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{b}", content=pdf).raise_for_status()
    boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
    listing = lambda: {n['name']: n for n in boss.get(f'/api/pdfcat/store?folder={home}').json()['nodes']}
    node = listing()['tale.pdf']['id']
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
        drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1000)
        # (the editor has no panel: it's the viewer's)
        expect(page.get_by_role('button', name='askcat에게 묻기')).to_be_visible(timeout=15_000); expect(page.get_by_role('button', name='askcat 패널')).to_have_count(0)
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='뷰어로 열기').click()
        v = pop.value; v.wait_for_load_state('load'); expect(v.locator('[data-page]').first).to_be_visible(timeout=20_000)
        problems = []; v.on('pageerror', lambda e: problems.append(str(e)))
        # the panel, beside the pages: askcat's
        v.get_by_role('button', name='askcat 패널').click()
        panel = v.locator(f'[data-ask-panel="{node}"]'); expect(panel).to_be_visible(timeout=15_000)
        pages = v.locator('[data-page]').first.bounding_box(); assert panel.bounding_box()['x'] >= pages['x'] + pages['width'] - 2, (panel.bounding_box(), pages)
        assert 'rgb(100, 149, 237)' in panel.locator('[data-ask-send]').evaluate('e => getComputedStyle(e).backgroundColor'), 'askcat cornflower'
        expect(panel.locator('[data-ask-chip=file]')).to_contain_text('tale.pdf')
        # asked: the file (its node, the first page only) and how to read it by pages; none of its text pasted
        panel.locator('[data-ask-field]').fill('What is it about?'); v.keyboard.press('Enter')
        expect(panel.locator('[data-ask-answer] strong')).to_have_text('whiskers grow at night', timeout=15_000)
        asked = seen()['asked'][-1]; parts = {p['kind']: p for p in asked['context']}
        assert asked['prompt'] == 'What is it about?' and asked['chat'] in (None, '') and parts['file']['node'] == node and parts['file'].get('pages') == [1], asked
        assert f'file id is {node}' in parts['text']['text'] and 'read_page' in parts['text']['text'] and 'Whiskers grow' not in json.dumps(asked['context']), asked
        shot(v, 'ask-panel')
        # pages named: as buttons under it, and in the answer's words
        expect(panel.locator('[data-panel-page]')).to_have_count(2); expect(panel.locator('[data-panel-page="2"]')).to_have_text('2쪽')
        number = v.get_by_role('textbox', name='쪽'); expect(number).to_have_value('1')
        # (measured and clicked again if the answer was still being drawn, its words moving, as it was measured)
        for attempt in range(5):
            rect = v.wait_for_function("() => { const h = CSS.highlights.get('pdfcat-page'); if (!h || h.size < 2) return null; const r = [...h][0].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: [...h][0].toString() } }", timeout=10_000).json_value()
            assert rect['text'] == 'p. 2', rect
            v.mouse.click(rect['x'], rect['y'])
            try: expect(number).to_have_value('2', timeout=2_000); break
            except AssertionError:
                if attempt == 4: raise
        panel.locator('[data-panel-page="3"]').click(); expect(number).to_have_value('3', timeout=10_000)
        # quick asks: on in the same chat; by section, the outline's sections and their pages
        panel.locator('[data-ask-quick=summary]').click()
        expect(panel.locator('[data-ask-asked]')).to_have_text('요약', timeout=15_000)
        for _ in range(50):
            if len(seen()['asked']) >= 2: break
            v.wait_for_timeout(200)
        asked = seen()['asked'][-1]; assert asked['chat'] == 'c1' and 'Summarize the whole document' in asked['prompt'] and 'read_page' in json.dumps(asked['context']), asked
        expect(panel.locator('[data-panel-said]')).to_have_count(1)  # (the one before, above the box)
        expect(panel.locator('[data-ask-quick=sections]')).to_be_enabled(timeout=15_000); panel.locator('[data-ask-quick=sections]').click()
        expect(panel.locator('[data-ask-asked]')).to_have_text('절별 요약', timeout=15_000)
        for _ in range(50):
            if len(seen()['asked']) >= 3: break
            v.wait_for_timeout(200)
        asked = seen()['asked'][-1]['prompt']; assert '1. Opening (pp. 1–2)' in asked and '2. Whiskers (pp. 2–3)' in asked and '3. Closing (p. 3)' in asked, asked
        # opened again: the same chat goes on, with what was said in it
        expect(panel.locator('[data-ask-answer] strong')).to_be_visible(timeout=15_000); v.wait_for_timeout(300)
        v.reload(); panel = v.locator(f'[data-ask-panel="{node}"]'); expect(panel).to_be_visible(timeout=20_000)
        expect(panel).to_have_attribute('data-ask-chat', 'c1'); expect(panel.locator('[data-panel-said]')).to_have_count(3); expect(panel.locator('[data-panel-continue]')).to_be_visible()
        expect(panel.locator('[data-ask-chip]')).to_have_count(0)
        panel.locator('[data-ask-field]').fill('And then?'); v.keyboard.press('Enter'); expect(panel.locator('[data-ask-answer] strong')).to_be_visible(timeout=15_000)
        asked = seen()['asked'][-1]; assert asked['chat'] == 'c1' and asked['prompt'] == 'And then?' and not any(p['kind'] == 'file' for p in asked['context']), asked
        # my highlights and notes: the file's own gathered, summarized, kept as a note
        panel.locator('[data-ask-quick=marks]').click(); expect(panel.locator('[data-ask-asked]')).to_have_text('내 형광펜과 메모', timeout=15_000)
        for _ in range(50):
            if 'highlights' in seen()['asked'][-1]['prompt']: break
            v.wait_for_timeout(200)
        asked = seen()['asked'][-1]; marks = next(p for p in asked['context'] if p.get('label', '').startswith('내 형광펜과 메모'))
        assert '- p. 2, highlight: "Whiskers grow at night"' in marks['text'] and '- p. 2, note: Remember the whiskers' in marks['text'] and marks['label'] == '내 형광펜과 메모 (2)', marks
        keep = panel.locator('[data-panel-keep]').last; expect(keep).to_have_text('메모로 남기기', timeout=15_000); keep.click(); expect(keep).to_have_text('남겼습니다', timeout=15_000)
        notes = listing()['tale.notes.md']; text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
        assert text.startswith('# Notes on tale.pdf\n\n## 내 형광펜과 메모\n\n*내 형광펜과 메모 · ') and 'whiskers grow at night' in text, text
        shot(v, 'ask-panel-marks')
        # a new chat: what was kept with it goes
        panel.locator('[data-panel-new]').click(); expect(panel.locator('[data-panel-said]')).to_have_count(0); expect(panel.locator('[data-ask-chip=file]')).to_be_visible()
        assert not problems, problems
        # askcat not for this account: no panel at all
        boss.get('/api/askcat/mode', params={'to': 'account'}); v.reload(); expect(v.locator('[data-page]').first).to_be_visible(timeout=20_000); v.wait_for_timeout(1500)
        expect(v.get_by_role('button', name='인쇄')).to_be_visible(); expect(v.get_by_role('button', name='askcat 패널')).to_have_count(0); expect(v.locator('[data-ask-panel]')).to_have_count(0)
        v.close()
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
