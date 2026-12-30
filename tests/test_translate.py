"""Translation by askcat (task 109, 3), against a corecat server with pdfcat's plugin and a stand-in for askcat (the 'ask' service: it
keeps what it's asked, and its answer is a fixed "translation"), through corecat's test hub:
- in the Ask askcat tool's bar, Translate: the page in sight, its text sent, into Korean (pdfcat's language; the text is English);
  shown in a panel at the right, in askcat's cornflower; nothing kept in askcat's chats
- in the viewer, text selected, the menu's "Translate with askcat": by the selection, the original above the translation; English
  picked instead: asked again, into English; kept as a note beside the PDF, with the original quoted
- a page with no text: its picture sent; the model can't see pictures: said so, nothing sent
- askcat not for this account: no row in the menu
Made-up files only. Build first (npm run build), then: uv run python tests/test_translate.py"""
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
ANSWER = '수염은 **밤에 자랍니다**.\n\n- 하나\n- 둘'

hub_out = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-tr-hub-'))
subprocess.run(['node', 'node_modules/@corecat/client/test-hub/build.mjs', '--app', 'pdfcat', '--out', str(hub_out)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
               env={**os.environ, 'PATH': f"{ROOT / '.venv/bin'}:{os.environ['PATH']}"})
(hub_out / '_corecat').mkdir(); (hub_out / '_corecat/site.json').write_text('{}')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
hub_srv = http.server.ThreadingHTTPServer(('127.0.0.1', HUB_PORT), functools.partial(Quiet, directory=str(hub_out)))
threading.Thread(target=hub_srv.serve_forever, daemon=True).start()

data = tempfile.mkdtemp(prefix='pdfcat-tr-srv-')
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
        seen['asked'].append({{'app': asking.app, 'prompt': asking.prompt, 'context': asking.context, 'keep': asking.keep, 'lang': asking.lang}})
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
    # (page 1: words; page 2: only a drawn box, as a scan with no text would be)
    text = b'BT /F1 24 Tf 72 700 Td (Whiskers grow at night) Tj ET'
    drawn = b'0.2 g 100 300 300 300 re f'
    objs = {1: b'<</Type/Catalog/Pages 2 0 R>>', 2: b'<</Type/Pages/Count 2/Kids[3 0 R 6 0 R]>>',
            3: b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>',
            4: f'<</Length {len(text)}>>stream\n'.encode() + text + b'\nendstream', 5: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
            6: b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 7 0 R>>', 7: f'<</Length {len(drawn)}>>stream\n'.encode() + drawn + b'\nendstream'}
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
        page.click('#shelf-empty'); drive = page.locator('#drive'); expect(drive).to_be_visible()
        drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1000)
        # the Ask tool's bar: Translate, the page in sight (page 1), into Korean, in a panel at the right
        tool = page.get_by_role('button', name='askcat에게 묻기', exact=True); expect(tool).to_be_visible(timeout=15_000); tool.click()
        bar = page.locator('[data-ask-bar]'); expect(bar).to_be_visible(); bar.locator('[data-translate-button]').click()
        panel = page.locator('[data-translation=page]'); expect(panel).to_be_visible(timeout=15_000)
        expect(panel.locator('[data-translation-text] strong')).to_have_text('밤에 자랍니다', timeout=15_000); expect(panel.locator('[data-translation-text] li')).to_have_count(2)
        expect(panel).to_have_attribute('data-translation-to', 'ko'); expect(panel).to_contain_text('1쪽'); expect(panel).to_contain_text('PDF에는 쓰지 않습니다')
        asked = seen()['asked'][-1]
        assert asked['app'] == 'pdfcat' and 'into Korean' in asked['prompt'] and 'Markdown' in asked['prompt'] and asked['keep'] is False and asked['lang'] == 'ko', asked
        assert [p['kind'] for p in asked['context']] == ['text'] and asked['context'][0]['text'].strip() == 'Whiskers grow at night', asked
        assert panel.evaluate('e => e.classList.contains("corecat-ask")') and 'rgb(74, 114, 216)' in panel.locator('svg').first.evaluate('e => getComputedStyle(e).color'), 'askcat ink and mark'
        b, pb = panel.bounding_box(), page.locator('[data-preview]').first.bounding_box(); assert b['x'] + b['width'] <= pb['x'] or b['x'] >= pb['x'] + pb['width'], (b, pb)  # (beside the page, not over it)
        shot(page, 'translate-page')
        panel.get_by_role('button', name='닫기').click(); expect(panel).to_have_count(0)
        page.get_by_role('button', name='완료').click(); expect(bar).to_have_count(0)
        # the viewer: text selected, the menu's row: by the selection, the original above the translation
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='뷰어로 열기').click()
        v = pop.value; v.wait_for_load_state('load')
        words = v.locator('[data-text] span', has_text='Whiskers grow at night').first; expect(words).to_be_attached(timeout=20_000)
        words.evaluate('e => { const r = document.createRange(); r.selectNodeContents(e); getSelection().removeAllRanges(); getSelection().addRange(r) }')
        n = len(seen()['asked'])
        words.click(button='right'); menu = v.get_by_role('menu'); expect(menu).to_be_visible(); menu.get_by_role('menuitem', name='askcat으로 번역').click()
        pop_ = v.locator('[data-translation=selection]'); expect(pop_).to_be_visible(timeout=15_000)
        expect(pop_.locator('[data-translation-original]')).to_have_text('Whiskers grow at night'); expect(pop_.locator('[data-translation-text] strong')).to_have_text('밤에 자랍니다', timeout=15_000)
        v.wait_for_timeout(500); wb = words.bounding_box(); assert pop_.bounding_box()['y'] >= wb['y'] + wb['height'], (pop_.bounding_box(), wb)  # (below the selection)
        o, tr = pop_.locator('[data-translation-original]').bounding_box(), pop_.locator('[data-translation-text]').bounding_box(); assert o['y'] < tr['y'], (o, tr)
        asked = seen()['asked']; assert len(asked) == n + 1 and 'into Korean' in asked[-1]['prompt'] and asked[-1]['context'][0]['text'] == 'Whiskers grow at night', asked[-1]
        shot(v, 'translate-selection')
        # English picked: asked again, into English
        pop_.locator('[data-translate-to=en]').click(); expect(pop_).to_have_attribute('data-translation-to', 'en')
        expect(pop_).to_have_attribute('data-translated', '', timeout=15_000)
        for _ in range(50):
            if len(seen()['asked']) == n + 2: break
            v.wait_for_timeout(100)
        asked = seen()['asked']; assert len(asked) == n + 2 and 'into English' in asked[-1]['prompt'], asked[-1]
        # kept as a note beside the PDF, the original quoted above it
        keep = pop_.locator('[data-translation-keep]'); expect(keep).to_have_text('메모로 남기기'); keep.click(); expect(keep).to_have_text('남겼습니다', timeout=15_000)
        notes = listing()['tale.notes.md']; text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
        assert text.startswith('# Notes on tale.pdf\n\n## 영어 번역\n\n*1쪽 선택한 텍스트 · ') and '> Whiskers grow at night\n\n수염은 **밤에 자랍니다**.' in text, text
        v.keyboard.press('Escape'); expect(pop_).to_have_count(0)
        # page 2 has no text: its picture is sent
        v.evaluate('getSelection().removeAllRanges()'); p2 = v.locator('[data-preview]').nth(1); p2.scroll_into_view_if_needed(); v.wait_for_timeout(500); pics = len(seen()['pictures'])
        p2.click(button='right'); menu.get_by_role('menuitem', name='askcat으로 이 페이지 번역').click()
        panel = v.locator('[data-translation=page]'); expect(panel.locator('[data-translation-text] strong')).to_be_visible(timeout=15_000); expect(panel).to_contain_text('2쪽')
        asked = seen()['asked'][-1]; assert [p['kind'] for p in asked['context']] == ['picture'] and 'text in the picture' in asked['prompt'] and 'into Korean' in asked['prompt'], asked
        assert len(seen()['pictures']) == pics + 1 and seen()['pictures'][-1]['png'], seen()['pictures']
        panel.get_by_role('button', name='닫기').click(); expect(panel).to_have_count(0)
        # a model that can't see: said so, nothing sent; text still goes
        boss.get('/api/askcat/mode', params={'to': 'no-sight'}); n = len(seen()['asked'])
        p2.click(button='right'); menu.get_by_role('menuitem', name='askcat으로 이 페이지 번역').click()
        expect(panel.locator('[data-translation-cannot]')).to_contain_text('그림을 볼 수 없습니다', timeout=15_000); v.wait_for_timeout(500); assert len(seen()['asked']) == n, seen()['asked'][-1]
        shot(v, 'translate-no-sight')
        boss.get('/api/askcat/mode', params={'to': 'ready'}); v.close()
        # askcat not for this account: no row
        boss.get('/api/askcat/mode', params={'to': 'account'}); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        page.wait_for_timeout(1000)
        if not page.locator('[data-page]').count():
            page.click('#shelf-empty'); expect(drive).to_be_visible(); drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0)
        expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1500)
        first = page.locator('[data-preview]').first; first.click(button='right'); menu = page.get_by_role('menu'); expect(menu).to_be_visible(); expect(menu.get_by_role('menuitem', name=re.compile('문서 속성'))).to_be_visible()
        assert menu.get_by_role('menuitem', name='askcat으로 이 페이지 번역').count() == 0; page.keyboard.press('Escape')
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
