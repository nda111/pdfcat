"""askcat's window (corecat 1.13's CommandWindow; the askcat panel of task 109 before it): pinned in the viewer, floating in the editor, against a corecat server with pdfcat's plugin and a stand-in for askcat (the 'ask' service:
it keeps what it's asked, goes on in a chat it's given, and answers in Markdown naming pages), through corecat's test hub:
- a PDF in My files opened in the viewer; the panel taken from the tools: askcat's, beside the pages; asked: the file as context (its
  node, the first page only) and how to read it by pages through pdfcat's tools, never its text pasted
- pages the answer names ("p. 2", "pages 2–3") go there: buttons in the answer's words (corecat's Markdown refs, task 110)
- quick asks: a summary (on in the same chat), by section (the outline's sections and their pages in what's asked)
- opened again (the viewer loaded again): open as it was, the same chat goes on, "Continue in askcat"; closed, it stays so
- my highlights and notes gathered (the file's own: a highlight's words and a note), summarized, kept as a note beside the PDF
- the editor: the cat, holding a PDF sheet, its window floating, about the PDF
- askcat not for this account: no cat, no window at all
Made-up files only. Build first (npm run build), then: uv run python tests/test_ask_panel.py"""
import hashlib, json, os, pathlib, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
from editor import editor, ROOT, file, make_pdf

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
        # (the editor: askcat's cat floating, about what's there; the pinned window is the viewer's)
        expect(page.get_by_role('button', name='askcat에게 묻기', exact=True)).to_be_visible(timeout=15_000); expect(page.get_by_role('button', name='askcat 패널')).to_have_count(0)
        cat = page.locator('[data-command-cat]'); expect(cat).to_be_visible(); assert cat.locator('[data-cat-item=paws]').count() == 1, 'the PDF sheet in its paws'
        ed.shot(page, 'editor-cat'); cat.click(); box = page.locator('[data-command-box]'); expect(box).to_be_visible(); expect(box).not_to_have_attribute('data-pinned', '')
        expect(box.locator('[data-command-scope=doc]')).to_contain_text('tale.pdf'); page.keyboard.press('Escape'); expect(box).to_have_count(0)
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='뷰어로 열기').click()
        v = pop.value; v.wait_for_load_state('load'); expect(v.locator('[data-page]').first).to_be_visible(timeout=20_000)
        problems = []; v.on('pageerror', lambda e: problems.append(str(e)))
        # the window, pinned beside the pages: askcat's
        v.get_by_role('button', name='askcat 패널').click()
        panel = v.locator(f'[data-ask-panel="{node}"]'); box = v.locator('[data-command-box]'); expect(box).to_be_visible(timeout=15_000)
        expect(box).to_have_attribute('data-pinned', ''); expect(v.locator('[data-command-scrim]')).to_have_count(0)
        quick = lambda i: box.locator(f'[data-command-suggestion="{i}"]')  # (summary, method, limits, contributions, sections, my marks)
        v.wait_for_timeout(500); pages = v.locator('[data-page]').first.bounding_box(); assert box.bounding_box()['x'] >= pages['x'] + pages['width'] - 2, (box.bounding_box(), pages)
        send = box.locator('[data-command-send]').evaluate('e => { const s = getComputedStyle(e); return s.backgroundColor + s.backgroundImage }')
        assert 'rgb(100, 149, 237)' in send, ('askcat cornflower (its send button running to it since corecat 1.13.0)', send)
        expect(box.locator('[data-command-scope=doc]')).to_contain_text('tale.pdf')
        # asked: the file (its node, the first page only) and how to read it by pages; none of its text pasted
        box.locator('[data-command-field]').fill('What is it about?'); v.keyboard.press('Enter')
        expect(box.locator('[data-command-answer] strong').last).to_have_text('whiskers grow at night', timeout=15_000)
        asked = seen()['asked'][-1]; parts = {p['kind']: p for p in asked['context']}
        assert asked['prompt'] == 'What is it about?' and asked['chat'] in (None, '') and parts['file']['node'] == node and parts['file'].get('pages') == [1], asked
        texts = ' '.join(p['text'] for p in asked['context'] if p['kind'] == 'text')
        assert f'its file is {node}' in texts and 'never by the id' in texts and 'read_page' in texts and 'Whiskers grow' not in json.dumps(asked['context']) and 'looking at p. 1 ' in texts, asked
        expect(panel).to_have_attribute('data-ask-chat', 'c1')
        shot(v, 'ask-panel')
        # (the window open, the pages narrower: the size's slider doesn't run over the page number and its buttons)
        wide = v.viewport_size
        for width in (1280, 1100, 1000):
            v.set_viewport_size({'width': width, 'height': wide['height']}); v.wait_for_timeout(400)
            middle = v.locator('[data-foot-middle]').bounding_box(); group = v.get_by_role('group', name='페이지 보기의 크기')
            for part in (group.locator('[data-slider]').first, group.get_by_role('textbox').first):
                b = part.bounding_box()
                assert b['width'] < 1 or b['x'] >= middle['x'] + middle['width'] - 1, (width, middle, b)  # (a slider shrunk to nothing is no matter)
            if width > 1000: assert box.bounding_box()['x'] >= middle['x'] + middle['width'], (width, 'the pages fit beside the window')
        v.set_viewport_size(wide); v.wait_for_timeout(400)
        # pages named: buttons in the answer's words
        refs = box.locator('[data-command-answer] button[data-ref]'); expect(refs).to_have_count(3, timeout=10_000)
        expect(refs.nth(0)).to_have_text('p. 2'); expect(refs.nth(1)).to_have_text('pages 2–3'); expect(refs.nth(2)).to_have_text('p. 3')
        number = v.get_by_role('textbox', name='쪽'); expect(number).to_have_value('1')
        refs.nth(0).click(); expect(number).to_have_value('2', timeout=10_000)
        refs.nth(2).click(); expect(number).to_have_value('3', timeout=10_000)
        def told(n):
            for _ in range(50):
                if len(seen()['asked']) >= n: break
                v.wait_for_timeout(200)
            return seen()['asked'][-1]
        answers = box.locator('[data-command-answer] strong')
        # quick asks, under the answer: on in the same chat, the words shown as asked; by section, the outline's sections and their pages
        expect(quick(0)).to_be_visible(timeout=15_000); quick(0).click()
        expect(box.locator('[data-ask-asked]').last).to_have_text('요약', timeout=15_000)
        asked = told(2); assert asked['chat'] == 'c1' and 'Summarize the whole document' in asked['prompt'] and 'read_page' in json.dumps(asked['context']), asked
        expect(box.locator('[data-ask-turn]')).to_have_count(1)  # (the one before, above)
        expect(quick(4)).to_be_visible(timeout=15_000); quick(4).click(); expect(box.locator('[data-ask-asked]').last).to_have_text('절별 요약', timeout=15_000)
        asked = told(3)['prompt']; assert '1. Opening (pp. 1–2)' in asked and '2. Whiskers (pp. 2–3)' in asked and '3. Closing (p. 3)' in asked, asked
        expect(answers.last).to_be_visible(timeout=15_000); v.wait_for_timeout(300)
        # opened again (the viewer loaded again): open as it was, the room made for it, the same chat going on with what was said in it
        v.reload(); expect(box).to_be_visible(timeout=20_000); expect(panel).to_have_attribute('data-ask-chat', 'c1')
        expect(box.locator('[data-ask-turn]')).to_have_count(3, timeout=10_000); expect(box.locator('[data-command-continue]')).to_be_visible()
        v.wait_for_timeout(600); room = v.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-command]').closest('.h-dvh')).paddingRight)")
        assert room >= box.bounding_box()['width'], ('room made for it again', room)
        # (in a chat going on, a question typed has what's looked at first, and the page in sight with it, that page alone)
        box.locator('[data-command-field]').fill('And then?'); v.keyboard.press('Enter'); expect(box.locator('[data-ask-asked]').last).to_have_text('And then?', timeout=15_000)
        here = int(number.input_value()) if number.count() else None
        asked = told(4); files = [p for p in asked['context'] if p['kind'] == 'file']
        assert asked['chat'] == 'c1' and asked['prompt'] == 'And then?' and len(files) == 1 and files[0]['node'] == node and files[0]['pages'] == [here], (here, asked)
        first = asked['context'][0]; assert first['kind'] == 'text' and first['text'].startswith(f'Looking at: "tale.pdf", page {here} of 3'), asked  # (first, read as it's sent)
        expect(answers.last).to_be_visible(timeout=15_000)
        # (words selected in the pages while the window is open: they become what it's about, as a chip, and go with the next question)
        expect(box.locator('[data-command-scope=selection]')).to_have_count(0)
        words = v.locator('[data-text] span', has_text='Whiskers grow at night').first; expect(words).to_be_attached(timeout=20_000)
        words.evaluate('e => { const r = document.createRange(); r.selectNodeContents(e); getSelection().removeAllRanges(); getSelection().addRange(r) }')
        expect(box.locator('[data-command-scope=selection]')).to_contain_text('선택한 글', timeout=5_000)
        box.locator('[data-command-field]').fill('Why?'); v.keyboard.press('Enter'); expect(box.locator('[data-ask-asked]').last).to_have_text('Why?', timeout=15_000)
        asked = told(5); said = [p for p in asked['context'] if p['kind'] == 'text' and p.get('label', '').startswith('Selected on p. 2 of "tale.pdf"')]
        assert said and 'Whiskers grow at night' in said[0]['text'], asked
        expect(answers.last).to_be_visible(timeout=15_000); v.evaluate('getSelection().removeAllRanges()')
        # my highlights and notes: the file's own gathered, summarized, kept as a note
        quick(5).click(); expect(box.locator('[data-ask-asked]').last).to_have_text('내 형광펜과 메모', timeout=15_000)
        for _ in range(50):
            if 'highlights' in seen()['asked'][-1]['prompt']: break
            v.wait_for_timeout(200)
        asked = seen()['asked'][-1]; marks = next(p for p in asked['context'] if p.get('label', '').startswith('내 형광펜과 메모'))
        assert '- p. 2, highlight: "Whiskers grow at night"' in marks['text'] and '- p. 2, note: Remember the whiskers' in marks['text'] and marks['label'] == '내 형광펜과 메모 (2)', marks
        keep = v.locator('[data-panel-keep]'); expect(keep).to_have_attribute('aria-label', '메모로 남기기', timeout=15_000); keep.click(); expect(keep).to_have_attribute('aria-label', '남겼습니다', timeout=15_000)
        notes = listing()['tale.notes.md']; text = boss.get(f"/api/pdfcat/store/{notes['id']}/content").text
        assert text.startswith('# Notes on tale.pdf\n\n## 내 형광펜과 메모\n\n*내 형광펜과 메모 · ') and 'whiskers grow at night' in text, text
        shot(v, 'ask-panel-marks')
        # a new chat: what was kept with it goes
        box.locator('[data-command-new]').click(); expect(panel).not_to_have_attribute('data-ask-chat', 'c1'); expect(quick(0)).to_be_visible()
        # closed (the toolbar's button too, as it opens it): so on the next visit
        v.get_by_role('button', name='askcat 패널').click(); expect(box).to_have_count(0); v.get_by_role('button', name='askcat 패널').click(); expect(box).to_be_visible()
        box.locator('[data-command-close]').click(); expect(box).to_have_count(0); v.wait_for_timeout(300)
        v.reload(); expect(v.locator('[data-command-cat]')).to_be_visible(timeout=20_000); v.wait_for_timeout(800); expect(v.locator('[data-command-box]')).to_have_count(0)
        assert not problems, problems
        # a PDF that isn't in dbcat: the window says it has to be, with Save to dbcat there (as the Save menu's)
        page.bring_to_front(); page.locator('input[type=file]').first.set_input_files([file('여기만.pdf', make_pdf(2))]); expect(page.get_by_role('tab', name='여기만.pdf').or_(page.get_by_text('여기만.pdf').first)).to_be_visible(timeout=10_000); page.wait_for_timeout(600)
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='뷰어로 열기 (새 탭)').click()
        w = pop.value; w.wait_for_load_state('load'); expect(w.locator('[data-page]').first).to_be_visible(timeout=20_000)
        if not w.locator('[data-command-box]').count(): w.get_by_role('button', name='askcat 패널').click()
        note = w.locator('[data-panel-note]'); expect(note).to_contain_text('dbcat에 저장해 주세요', timeout=15_000); expect(w.locator('[data-command-field]')).to_have_count(0)
        note.get_by_role('button', name='dbcat에 저장…').click(); expect(w.get_by_role('dialog').filter(has_text='dbcat에 저장')).to_be_visible(timeout=10_000)
        shot(w, 'ask-panel-save-first'); w.close(); v.bring_to_front()
        # askcat not for this account: no cat, no window at all
        boss.get('/api/askcat/mode', params={'to': 'account'}); v.reload(); expect(v.locator('[data-page]').first).to_be_visible(timeout=20_000); v.wait_for_timeout(1500)
        expect(v.get_by_role('button', name='인쇄')).to_be_visible(); expect(v.get_by_role('button', name='askcat 패널')).to_have_count(0); expect(v.locator('[data-command]')).to_have_count(0)
        v.close()
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
