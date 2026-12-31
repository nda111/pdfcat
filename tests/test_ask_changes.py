"""Changes by askcat (task 109: 7, 9), against a corecat server with pdfcat's plugin and a stand-in for askcat that, once its card is
allowed, calls pdfcat's own change tools through core.tools.call, as askcat does, on the file named in what it was asked:
- what's asked names the PDF (a file part: its node and the page); askcat's change, allowed in its card, saves a new version in My
  files, and the document open here takes it in by itself, nothing here being unsaved: page 1 turned, nothing to save
- something here unsaved: asked; kept, the document stays as it is here; taken, askcat's version is in, and Undo has the other back
- suggested highlights: askcat's answer (JSON, not quite right) read, each passage found on its page and shown in askcat's colour,
  one left out, the rest kept as pdfcat's own highlights in one step (Undo takes them all away)
- the command window: about the PDF in front, its card's pages marked in the page, allowed: followed here
- a PDF that isn't in My files: the box says askcat can't change it
Made-up files only. Build first (npm run build), then: uv run python tests/test_ask_changes.py"""
import hashlib, json, os, re, pathlib, socket, subprocess, tempfile, time, http.server, threading, functools
import httpx
from playwright.sync_api import expect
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
# (the stand-in: each question takes the next plan said; a change waits on its card, then is done by pdfcat's tool, on the file in the
# question's context, as askcat would)
SERVE = f"""
import json, threading
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
askcat = App(name='askcat', version='1.0.0', provides=['ask'])
plans, seen, runs, chats = [], {{'asked': []}}, {{}}, {{}}
@askcat.route.get('/plan')
async def plan(user, tool: str = '', args: str = '{{}}', say: str = ''):
    plans.append({{'tool': tool, 'args': json.loads(args), 'say': say}}); return {{}}
@askcat.route.get('/seen')
async def see(user): return seen
class StandIn:
    def __init__(self, core): self.core = core
    def ready(self, user): return {{'ready': True, 'model': 'stand-in'}}
    def picture(self, user, app, data, type): return {{'file': 'p1'}}
    def start(self, asking):
        seen['asked'].append({{'app': asking.app, 'prompt': asking.prompt, 'context': asking.context}})
        if asking.lent is not None: asking.lent.close()
        p = plans.pop(0) if plans else {{'tool': '', 'args': {{}}, 'say': 'Fine.'}}
        file = next((c['node'] for c in asking.context if c['kind'] == 'file'), None) or chats.get(asking.chat)  # (on in the same chat: the file it was asked about)
        chat = asking.chat or f"c{{len(seen['asked'])}}"; chats[chat] = file
        p['args'] = {{k: (file if v == '$file' else v) for k, v in p['args'].items()}}
        run = f"r{{len(seen['asked'])}}"
        runs[run] = {{'plan': p, 'now': 'card' if p['tool'] else 'done', 'user': asking.user}}
        return {{'run': run, 'chat': chat}}
    def state(self, user, app, run, after, tafter):
        r = runs[run]
        if r['now'] == 'card':
            cv = self.core.tools.card_view(user, 'pdfcat', r['plan']['tool'], r['plan']['args'])
            return {{'at': after, 'text': '', 'done': False, 'card': {{'id': 'k' + run, 'app': 'pdfcat', 'tool': r['plan']['tool'], 'args': r['plan']['args'], 'text': cv['text'], 'marks': cv['marks']}}}}
        if r['now'] == 'working': return {{'at': after, 'text': '', 'done': False, 'doing': {{'tool': r['plan']['tool']}}}}
        return {{'at': after, 'text': r['plan']['say'][after:], 'done': True}}
    def stop(self, user, app, run): runs[run]['now'] = 'done'
    def approve(self, user, app, run, card, say, words):
        r = runs[run]
        if say != 'once': r['plan']['say'] = 'Left as it is.'; r['now'] = 'done'; return
        r['now'] = 'working'
        def work():
            try:
                with self.core.tools.call(r['user'], 'pdfcat', r['plan']['tool'], r['plan']['args'], by='askcat') as res: r['plan']['say'] = res.text
            except Exception as e: r['plan']['say'] = f'Failed: {{e}}'
            r['now'] = 'done'
        threading.Thread(target=work).start()
@askcat.provide('ask')
def provide(core): return StandIn(core)
import corecat.core; corecat.core.API_PER_MINUTE = 5000
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, askcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})

LINES = [['Whiskers grow at night.', 'We show that cats nap twice as long in winter.'], ['Our results: naps grew by 40 percent.'], ['A limit: only five cats were watched.']]
def tale():
    objs, kids = {1: b'<</Type/Catalog/Pages 2 0 R>>', 3: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'}, []
    for i, lines in enumerate(LINES):
        text = b' '.join(f'BT /F1 18 Tf 72 {700 - 40 * k} Td ({line}) Tj ET'.encode() for k, line in enumerate(lines))
        objs[4 + 2 * i] = b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ' + f'{5 + 2 * i} 0 R>>'.encode()
        objs[5 + 2 * i] = f'<</Length {len(text)}>>stream\n'.encode() + text + b'\nendstream'; kids.append(f'{4 + 2 * i} 0 R')
    objs[2] = f'<</Type/Pages/Count {len(LINES)}/Kids[{" ".join(kids)}]>>'.encode()
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k in sorted(objs): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + objs[k] + b'\nendobj\n'
    start = len(out); out += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() for k in sorted(at)) + f'trailer<</Size {len(objs) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n'.encode()
    return bytes(out)

SUGGESTED = '''Here they are:
```json
[{"page": 1, "kind": "claim", "text": "We show that cats nap twice as long in winter", "why": "the main claim"},
 {"page": "p. 2", "type": "Result", "quote": "naps grew by 40 percent.", "reason": "the key result",},
 {"page": 3, "kind": "limit", "text": "only five  cats were WATCHED", "why": "a limit it states"},
 {"page": 2, "kind": "claim", "text": "Dogs fly at dawn over the hills", "why": "not there"}
]
```'''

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
    node = boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).json()['id']
    seen = lambda: boss.get('/api/askcat/seen').json()
    versions = lambda: boss.get(f'/api/pdfcat/store/{node}').json()['versions']
    def plan(tool='', say='', **args): boss.get('/api/askcat/plan', params={'tool': tool, 'say': say, 'args': json.dumps(args)}).raise_for_status()
    def until(check, what='', wait=15):
        for _ in range(int(wait * 5)):
            if (got := check()): return got
            time.sleep(0.2)
        raise AssertionError(what)

    with editor() as ed:
        page, ctx, shot, picker = ed.use('page ctx shot picker')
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
        drive.get_by_text('tale.pdf').dblclick(); expect(drive).to_have_count(0); pages = page.locator('[data-page]'); expect(pages).to_have_count(3, timeout=15_000); page.wait_for_timeout(1000)
        tool, unsaved = page.get_by_role('button', name='askcat에게 묻기', exact=True), page.get_by_role('img', name='저장 안 됨')
        done = page.get_by_role('button', name='완료')
        box = page.locator('[data-ask-popover]')
        def asked_by_box(n, words):
            """A box drawn on page n (from 1) with the tool on, and that asked in askcat's box"""
            if not page.locator('[data-ask-bar]').count(): tool.click(); expect(page.locator('[data-ask-bar]')).to_be_visible(); page.wait_for_timeout(700)
            layer = page.locator('[data-ask-layer]').nth(n - 1); layer.scroll_into_view_if_needed(); page.wait_for_timeout(300); b = layer.bounding_box()
            page.mouse.move(b['x'] + b['width'] * 0.1, b['y'] + b['height'] * 0.1); page.mouse.down(); page.mouse.move(b['x'] + b['width'] * 0.7, b['y'] + b['height'] * 0.25, steps=6); page.mouse.up()
            expect(box).to_be_visible(timeout=15_000)
            box.locator('[data-ask-field]').fill(words); page.keyboard.press('Enter')
        def shown_wide():
            b = page.locator('[data-preview] [data-whole]').first.bounding_box(); return b['width'] > b['height']
        # 9: what's asked names the file; askcat's change allowed in its card: made in the document open here, as the person's own would be
        # (unsaved, a step back with Undo; nothing saved in dbcat: the user, 2026-12-31)
        assert not shown_wide()
        plan('rotate', file='$file', pages='1', degrees='90'); asked_by_box(1, 'Turn page 1')
        expect(box.locator('[data-ask-chip=file]')).to_contain_text('tale.pdf')
        card = box.locator('[data-ask-card]'); expect(card).to_be_visible(timeout=15_000); expect(card).to_contain_text('"tale.pdf"')
        asked = seen()['asked'][-1]; files = [c for c in asked['context'] if c['kind'] == 'file']
        assert len(files) == 1 and files[0]['node'] == node and files[0]['pages'] == [1] and files[0]['name'] == 'tale.pdf', asked['context']
        assert versions() == 0; shot(page, 'ask-change-card')
        expect(card).to_contain_text('in the document open in pdfcat (saved when you save it there)')
        box.locator('[data-ask-allow]').click()
        until(shown_wide, 'page 1 not turned here'); expect(unsaved).to_have_count(1); expect(pages).to_have_count(3)
        expect(box).to_contain_text('in the document open in pdfcat', timeout=15_000); assert versions() == 0
        # (with the person's own unsaved change too: askcat's is made with it, never asked about, nothing saved)
        box.locator('button[aria-label="닫기"]').last.click(); expect(box).to_have_count(0); done.click(); expect(page.locator('[data-ask-bar]')).to_have_count(0)
        pages.nth(2).click(); page.keyboard.press(']'); expect(unsaved).to_have_count(1)
        changed = page.locator('#ask-changed')
        plan('delete_pages', file='$file', pages='3'); asked_by_box(1, 'Delete page 3'); card = box.locator('[data-ask-card]'); expect(card).to_be_visible(timeout=15_000); box.locator('[data-ask-allow]').click()
        expect(pages).to_have_count(2, timeout=15_000); page.wait_for_timeout(1500); expect(changed).to_have_count(0); assert versions() == 0; shot(page, 'ask-changed-here')
        plan('delete_pages', file='$file', pages='2'); box.locator('[data-ask-field]').fill('And page 2 too'); box.locator('[data-ask-send]').click()
        expect(box.locator('[data-ask-card]')).to_be_visible(timeout=15_000); box.locator('[data-ask-allow]').click()
        expect(pages).to_have_count(1, timeout=15_000); expect(changed).to_have_count(0); expect(unsaved).to_have_count(1); assert versions() == 0
        box.locator('button[aria-label="닫기"]').last.click(); expect(box).to_have_count(0); done.click(); expect(page.locator('[data-ask-bar]')).to_have_count(0)
        # (each a step back with Undo, as the person's own)
        pages.first.click(); page.keyboard.press('Control+z'); expect(pages).to_have_count(2); page.keyboard.press('Control+z'); expect(pages).to_have_count(3); expect(unsaved).to_have_count(1)
        page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); until(lambda: not shown_wide(), 'askcat\'s turn not undone'); expect(unsaved).to_have_count(0)
        pages.first.click(); pages.last.click(modifiers=['Shift']); expect(page.get_by_text('3개 선택됨', exact=True).first).to_be_visible()  # (all shown in the preview, as when it was taken in)
        # 7: suggested highlights, from askcat's answer (not quite JSON): each found on its page, in askcat's colour; one left out, the rest kept
        plan(say=SUGGESTED); tool.click(); expect(page.locator('[data-ask-bar]')).to_be_visible()
        page.get_by_role('button', name='형광펜 제안').click()
        bar = page.locator('[data-suggest-bar=choosing]'); expect(bar).to_be_visible(timeout=15_000)
        asked = seen()['asked'][-1]; text = next(c for c in asked['context'] if c['kind'] == 'text')['text']
        assert '[Page 1]' in text and 'only five cats were watched' in text and 'fenced JSON' in asked['prompt'] and any(c['kind'] == 'file' and c['node'] == node for c in asked['context']), asked
        ideas = page.locator('[data-suggested]'); expect(ideas).to_have_count(3); expect(bar.locator('[data-suggest-count]')).to_have_text('3개 중 3개 선택 · 1개는 찾지 못함')
        cornflower = page.evaluate("() => { const e = document.createElement('i'); e.style.background = 'color-mix(in oklab, #6495ed 35%, transparent)'; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c }")
        assert ideas.first.locator('span').first.evaluate('e => getComputedStyle(e).backgroundColor') == cornflower, 'askcat cornflower'
        assert ideas.nth(1).get_attribute('title') == '결과: the key result', ideas.nth(1).get_attribute('title')
        highlights = page.locator('[data-preview] [data-markup=highlight]'); expect(highlights).to_have_count(0); shot(page, 'ask-suggested')
        ideas.first.locator('span').first.click(); expect(ideas.first).to_have_attribute('aria-checked', 'false'); expect(bar.locator('[data-suggest-count]')).to_contain_text('3개 중 2개 선택')
        # (the same list in corecat's view card, each with its page: unticked there, left out on the page too, and ticked again)
        card = page.locator('[data-suggest-card]'); rows = card.locator('[data-ask-row]'); expect(rows).to_have_count(3)
        expect(card.locator('[data-ask-kept]')).to_have_text('3개 중 2개'); expect(rows.first.locator('input')).not_to_be_checked(); expect(rows.nth(1)).to_contain_text(re.compile(r'\d쪽'))
        rows.nth(1).locator('input').uncheck(); expect(ideas.nth(1)).to_have_attribute('aria-checked', 'false'); expect(bar.locator('[data-suggest-count]')).to_contain_text('3개 중 1개 선택')
        rows.nth(1).locator('input').check(); expect(ideas.nth(1)).to_have_attribute('aria-checked', 'true')
        bar.locator('[data-suggest-keep]').click(); expect(bar).to_have_count(0); expect(card).to_have_count(0); expect(page.get_by_text('형광펜 2개를 더했습니다')).to_be_visible()
        expect(highlights).to_have_count(2); expect(ideas).to_have_count(0)
        done.click(); pages.first.click(); page.keyboard.press('Control+z'); expect(highlights).to_have_count(0)
        # the command window (corecat 1.13): askcat's cat, about the PDF in front (a scope part: its id, not its contents); a change's
        # card grows out of its bubble, the pages it would change marked where they are meanwhile; allowed, the PDF here follows
        g = pages.last.bounding_box(); page.mouse.click(g['x'] + g['width'] / 2, g['y'] + g['height'] + 120); expect(page.get_by_text('선택됨')).to_have_count(0)  # (nothing picked: the scope is the PDF)
        plan('rotate', file=node, pages='1', degrees='90')
        page.locator('[data-command-cat]').click(); cw = page.locator('[data-command-box]'); expect(cw).to_be_visible()
        expect(cw.locator('[data-command-scope=doc]')).to_contain_text('tale.pdf'); cw.locator('[data-command-field]').fill('Turn the first page over'); page.keyboard.press('Enter')
        cc = page.locator('[data-command-card]'); expect(cc).to_be_visible(timeout=15_000); expect(cc).to_contain_text('"tale.pdf"'); expect(cw).to_have_count(0)
        scope = [c for c in seen()['asked'][-1]['context'] if c['kind'] == 'scope']
        assert len(scope) == 1 and scope[0]['of'] == 'place' and scope[0]['items'] == [{'id': node, 'label': 'tale.pdf'}] and node in scope[0].get('ref', ''), scope
        outline = lambda i: pages.nth(i).evaluate('e => getComputedStyle(e).outlineStyle')
        assert outline(0) == 'solid' and outline(1) != 'solid', (outline(0), outline(1)); shot(page, 'ask-command-card')
        # (the mark reads on the page's ground in light and dark alike: at least 3:1, as a mark that holds no text)
        for scheme in ('light', 'dark'):
            page.emulate_media(color_scheme=scheme)
            got = pages.nth(0).evaluate('''e => { const lum = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }
              const a = lum(getComputedStyle(e).outlineColor), b = lum(getComputedStyle(document.documentElement).backgroundColor); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }''')
            assert got >= 3, (scheme, got)
        page.emulate_media(color_scheme='light')
        cc.locator('[data-ask-allow]').click(); expect(cc).to_have_count(0)
        until(shown_wide, 'page 1 not turned here'); expect(pages).to_have_count(3); expect(changed).to_have_count(0); assert versions() == 0
        assert outline(0) != 'solid', 'the marks gone with the card'
        # (the stand-in says what was done in words, without its step: the window opens with them, as for any answer; closed)
        expect(cw.locator('[data-command-answer]')).to_contain_text('Turned pages 1', timeout=15_000); page.keyboard.press('Escape'); expect(cw).to_have_count(0)
        # a PDF that isn't in My files: changed here all the same, by its handle (never asked to be saved first: the user, 2026-12-31)
        f = pathlib.Path(tempfile.mkdtemp()) / 'local.pdf'; f.write_bytes(tale()); picker.set_input_files(str(f)); page.wait_for_timeout(1500)
        plan(say='Fine.'); asked_by_box(1, 'What is it?'); expect(box.locator('[data-ask-no-changes]')).to_have_count(0); page.wait_for_timeout(1500)
        told = json.dumps(seen()['asked'][-1]['context']); handle = re.search(r'open:[\w-]+', told).group(0)
        assert 'never ask the person to save it first' in told and not any(c['kind'] == 'file' for c in seen()['asked'][-1]['context']), told
        plan('delete_pages', file=handle, pages='2'); box.locator('[data-ask-field]').fill('Delete page 2'); box.locator('[data-ask-send]').click()
        card = box.locator('[data-ask-card]'); expect(card).to_be_visible(timeout=15_000); expect(card).to_contain_text('"local.pdf"'); expect(card).to_contain_text('in the document open in pdfcat')
        box.locator('[data-ask-allow]').click(); expect(pages).to_have_count(2, timeout=15_000); expect(page.get_by_text('local.pdf에 askcat')).to_have_count(0)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
    print('all passed')
finally:
    server.terminate(); server.wait(10)
