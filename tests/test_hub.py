"""pdfcat connected to a CSW Studio server, the real way, as tabcat's tests do it (tabcat/tests/web/server.py): a corecat server (this
repo's .venv: corecat-server's release and pdfcat's plugin) with a stand-in for bibcat's plugin, and the hub (corecat's own hub code,
built by corecat's test-hub/build.mjs for http://hub.csw.localhost:<port>; it takes http://localhost:<any port> for pdfcat). The editor is told the
hub's address in localStorage 'pdfcat:hub' (src/hub.ts: only on localhost).
- no hub: no Account button ("web only")
- the Account button, its dialog, connecting (the hub's /connect → the server's sign-in → yes → back), who's connected and where
- a paper to bibcat through the server (its plugin answers `add-once`), where it goes asked first (`collections`), no tab of bibcat's opened; works
  to collections, one made in place, sent once with a key; no answer in time, or a refusal: the same key again; an older bibcat, or one gone
  meanwhile: its page
- the account's data: this browser's pipelines taken to an account that has none; a signature kept on it locked with the vault (made then,
  its password asked twice): the server has it only locked
- the bookshelf: a document put on it (its row marked, its file on the server), renamed and locked there (the server's file then
  locked: corecat's block lock, in the storage), taken out of the list (the server's file stays), opened from it again, saved back, deleted from the server
- switching account (the server's page asks which), and disconnecting (asked once more, in place)
- the reference check asking OpenReview through the server (stood in for here): not there at first asked, at its older one it is
- the first connect to an account that has data, this browser having its own: asked what to do with it (import: in the account)
Build first (npm run build), then: uv run python tests/test_hub.py"""
import re, sqlite3
import json, os, pathlib, socket, subprocess, sys, tempfile, time, http.server, threading, functools, shutil
import httpx
from playwright.sync_api import expect
from editor import editor, ROOT

def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

SERVER, HUB_PORT = free(), free()
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PASSWORD = 'correct horse'

# the hub, corecat's own for an app's tests (as installed: @corecat/client/test-hub)
hub_out = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-hub-'))
subprocess.run(['node', 'node_modules/@corecat/client/test-hub/build.mjs', '--app', 'pdfcat', '--out', str(hub_out)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
               env={**os.environ, 'PATH': f"{ROOT / '.venv/bin'}:{os.environ['PATH']}"})
(hub_out / '_corecat').mkdir(); (hub_out / '_corecat/site.json').write_text('{}')  # (no server's own site here: the hub asks)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
hub_srv = http.server.ThreadingHTTPServer(('127.0.0.1', HUB_PORT), functools.partial(Quiet, directory=str(hub_out)))
threading.Thread(target=hub_srv.serve_forever, daemon=True).start()

# OpenReview, stood in for: its newer one (asked first of a title) has nothing, its older one the paper
or_asked = []
class OpenReview(Quiet):
    def do_GET(self):
        term = __import__('urllib.parse').parse.parse_qs(self.path.split('?')[1])['term'][0]; older = term in or_asked; or_asked.append(term)
        said = json.dumps({'notes': [{'id': 'n1', 'forum': 'whiskers', 'content': {'title': 'k-whiskers++: the advantages of careful counting', 'authors': ['Ilse Marrow', 'Dev Kol'], 'venue': 'ICLR 2019 Poster', 'venueid': 'ICLR.cc/2019/Conference'}}] if older else []}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(said))); self.end_headers(); self.wfile.write(said)
or_srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), OpenReview); threading.Thread(target=or_srv.serve_forever, daemon=True).start()

# the server: pdfcat's plugin, and bibcat's stood in for (it answers `add`, and keeps what it was given, for the test to see)
data = tempfile.mkdtemp(prefix='pdfcat-srv-')
SERVE = f"""
import json, pathlib
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
bibcat = App(name='bibcat', version='2.3.0', caps=['add', 'add-once', 'collections'])
mode, asks = [''], []
@bibcat.route.get('/mode')
async def set_mode(user, to: str = ''):
    mode[0] = to; asks.clear(); bibcat.caps = ['add', 'collections'] if to == 'older' else ['add', 'add-once', 'collections']
    return {{}}
@bibcat.route.get('/asks')
async def see_asks(user): return asks
@bibcat.answer('collections')
def collections(user, body):
    if mode[0] == 'gone': raise ValueError('none open')
    return {{'collections': [{{'id': 'c-cats', 'name': 'Cats', 'parent': None, 'shared': 3}}, {{'id': 'c-purr', 'name': 'Purring', 'parent': 'c-cats'}}, {{'id': 'c-dogs', 'name': 'Dogs', 'parent': None}}]}}
@bibcat.answer('add')  # (what a page from before an update answers too: never to be asked)
def old_add(user, body):
    asks.append({{'old': True}})
    return {{'ok': True, 'added': 0}}
@bibcat.answer('add-once')
def add(user, body):
    asks.append(body)
    if mode[0] == 'broken': raise ValueError('not now')
    works = (body or {{}}).get('works') or []
    # (those it has already, by title, aren't added again: it says how many were new)
    there = pathlib.Path({data!r}, 'added.json'); had = json.loads(there.read_text()) if there.exists() else []
    new = [w for w in works if w.get('title') not in [h.get('title') for h in had]]
    there.write_text(json.dumps(had + new))
    return {{'ok': True, 'added': len(new)}}
import corecat.core; corecat.core.API_PER_MINUTE = 5000  # (the test asks far more often than a person does)
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, bibcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'PDFCAT_OPENREVIEW_URL': f'http://127.0.0.1:{or_srv.server_port}/notes/search', 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})
try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    admin.post('/api/core/admin/users', json={'username': 'cat', 'password': PASSWORD}).raise_for_status()

    with editor() as ed:
        page, ctx, picker, tabs, shot = ed.use('page ctx picker tabs shot')
        # (a server without the storage, to begin with: the bookshelf as 2.0 has it; with it, further down)
        NO_STORE = re.compile(r'/api/pdfcat/store'); ctx.route(NO_STORE, lambda r: r.fulfill(status=404, content_type='application/json', body='{"detail": "Not Found"}', headers={'access-control-allow-origin': HUB, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': '*'}))
        # (what the old bookshelf's files are called, with all their pictures: asked for only where the bookshelf is what there is)
        listed = []; ctx.on('request', lambda q: listed.append(q.url) if q.method == 'GET' and q.url.split('?')[0].endswith('/api/pdfcat/files') else None)
        def db(sql, *args):
            c = sqlite3.connect(next(pathlib.Path(data).glob('*.db')), timeout=20); c.execute(sql, args); c.commit(); c.close()
        # no hub here (localhost itself): web only, no Account button
        expect(page.get_by_role('button', name='정보')).to_be_visible(); expect(page.locator('#btn-account')).to_have_count(0)
        # told where the tests' hub is: the button, "Account", until connected
        home = page.url
        ctx.add_init_script(f"localStorage.setItem('pdfcat:hub', {json.dumps(HUB)})"); page.reload()
        account = page.locator('#btn-account'); expect(account).to_have_text('계정', timeout=15_000)
        account.click(); dialog = page.locator('#account'); expect(dialog).to_contain_text('CSW Studio 서버에 연결하면')

        def sign_in(name):
            page.wait_for_url(lambda u: u.startswith(f'{SRV}/login')); page.wait_for_selector('#username', state='visible')
            page.fill('#username', name); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
            page.wait_for_url(lambda u: u.startswith(f'{SRV}/connect?')); page.wait_for_selector('#go', state='visible'); page.click('#go')
            page.wait_for_url(lambda u: u.startswith(home.split('#')[0]), timeout=15_000)

        # (a pipeline of this browser's own, before it's ever connected)
        page.evaluate("localStorage.setItem('pdfcat:workflows', JSON.stringify([{ id: 'p-own', name: '내 파이프라인', steps: [] }]))")
        # connected the real way, and back here
        page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
        page.fill('#server', SRV); page.click('button'); sign_in('boss')
        expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000); account.click()
        expect(page.locator('#account-name')).to_have_text('boss'); expect(page.locator('#account-server')).to_have_text(f'127.0.0.1:{SERVER}')
        expect(dialog).to_contain_text('책장에 올린 것 말고는 문서가 이 브라우저에 그대로 있습니다'); expect(dialog).to_contain_text('서버에 PDF를 두는 책장'); expect(dialog).not_to_contain_text('dbcat'); page.keyboard.press('Escape'); expect(dialog).to_have_count(0)

        # a paper to bibcat: through the server (its plugin answers), no bibcat page opened
        picker.set_input_files(str(ROOT / 'tests/files/references.pdf')); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000)
        opened = []; ctx.on('page', lambda p: opened.append(p.url))
        place = page.locator('[data-add-to]'); asks = lambda: boss.get('/api/bibcat/asks').json()
        def to_bibcat(): ed.tab('references.pdf').click(button='right'); page.get_by_role('menuitem', name='논문', exact=True).click(); page.get_by_role('menuitem', name='bibcat에 추가').click()
        to_bibcat(); expect(place.locator('[data-to-row]')).to_have_count(4); expect(place.locator('[data-to-row=""]')).to_have_attribute('aria-checked', 'true'); assert not (pathlib.Path(data) / 'added.json').exists()
        page.keyboard.press('Escape'); expect(place).to_have_count(0); assert not (pathlib.Path(data) / 'added.json').exists()  # (let go of: nothing's sent)
        to_bibcat(); expect(place.locator('[data-to-row=""]')).to_be_focused(); page.keyboard.press('Enter')
        expect(page.get_by_text('bibcat에 1건 추가됨')).to_be_visible(timeout=15_000)
        added = json.loads((pathlib.Path(data) / 'added.json').read_text()); assert len(added) == 1 and added[0].get('title'), added
        # (again: bibcat has it already, which isn't a failure)
        to_bibcat(); place.locator('[data-to-ok]').click(); expect(place).to_have_count(0)
        expect(page.get_by_text('이미 bibcat에 있습니다')).to_be_visible(timeout=15_000)
        assert not opened, opened
        boss = httpx.Client(base_url=SRV); boss.post('/api/core/login', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
        state = lambda: json.dumps(boss.get('/api/pdfcat/sync/state').json(), ensure_ascii=False)
        for _ in range(50):
            if '내 파이프라인' in state(): break
            page.wait_for_timeout(200)
        assert '내 파이프라인' in state(), state()

        # a signature kept on the account, locked: the vault made then (its password twice); on the server only locked
        page.locator('[data-page]').first.click(); page.keyboard.press('g'); asks = page.get_by_role('dialog'); asks.get_by_role('radio', name='글자').click(); asks.get_by_role('textbox', name='이름').fill('홍길동')
        # (the password in the signing dialog itself, fading in as locking's chosen: twice, as the vault's made now; any password at all)
        asks.get_by_role('checkbox', name='다시 쓸 수 있게 계정에 보관').check(); expect(page.locator('#sign-lock')).to_be_checked(); expect(page.locator('#sign-vault-password')).to_be_visible()
        page.fill('#sign-vault-password', 'v1'); page.fill('#sign-vault-again', 'v2'); asks.get_by_role('button', name='페이지에 넣기').click(); expect(page.locator('#sign-vault-said')).to_have_text('두 암호가 같지 않습니다.')
        page.fill('#sign-vault-again', 'v1'); asks.get_by_role('button', name='페이지에 넣기').click(); expect(asks).to_have_count(0, timeout=15_000)
        for _ in range(50):
            if '"sealed"' in state(): break
            page.wait_for_timeout(200)
        said = state(); assert '"sealed"' in said and '"v1"' not in said and said.count('data:image') == said.count('"mosaic"'), said[:500]  # (only its mosaic in the clear)
        # (the vault's setup is the account's, on the server's core, for every app: not in pdfcat's own data)
        assert boss.get('/api/core/vault').json()['vault']['salt'] and '"salt"' not in said, said[:300]
        page.keyboard.press('Escape'); page.wait_for_timeout(300); page.locator('[data-page]').first.click(); page.keyboard.press('g'); page.wait_for_timeout(800); expect(page.locator('[data-kept] li[data-locked]')).to_have_count(1)
        # (used again: the vault's password asked (a wrong one told), then it's on the page)
        page.locator('[data-kept] li[data-locked] button').first.click(); page.fill('#vault-password', 'nope'); page.click('#vault-go'); expect(page.locator('#vault-wrong')).to_be_visible()
        page.fill('#vault-password', 'v1'); page.click('#vault-go'); expect(page.locator('#vault')).to_have_count(0); expect(page.get_by_role('dialog')).to_have_count(0, timeout=10_000)  # (it's to be put on the page now: the signing dialog gone, as with one not locked)

        # the bookshelf, as a server without the storage has it still (pdfcat's plugin before 2.1: here its storage answers 404, as there):
        # a document put on it, from its menu
        files = lambda: boss.get('/api/pdfcat/files').json()['files']
        LOCK = b'CCVAULT1'  # (locked whole, as 2.0 does; in My files it's locked block by block: below)
        row = ed.tab('references.pdf'); row.click(button='right'); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); page.get_by_role('menuitem', name='책장에 올리기', exact=True).click()
        expect(page.get_by_text('references.pdf을(를) 책장에 올렸습니다')).to_be_visible(timeout=15_000); expect(tabs.locator('[data-on-shelf]')).to_have_count(1); assert len(files()) == 1, files()
        fid = files()[0]['id']; plain = boss.get(f'/api/pdfcat/files/{fid}').content; assert plain.startswith(b'%PDF'), plain[:8]
        # in the bookshelf: renamed, then locked (the vault's open in this tab: no password asked again); the server's file locked
        page.click('#shelf-open'); shelf = page.locator('#shelf'); card = shelf.locator(f'[data-shelf-item="{fid}"]'); expect(card).to_contain_text('references.pdf')
        # (F2: its name, without .pdf, all picked in the field, focused; Esc calls the renaming off, not the bookshelf)
        card.click(); page.keyboard.press('F2'); field = shelf.get_by_role('textbox', name='이름 바꾸기'); expect(field).to_be_focused(); expect(field).to_have_value('references')
        assert field.evaluate('e => [e.selectionStart, e.selectionEnd]') == [0, 10]; page.keyboard.press('Escape'); expect(field).to_have_count(0); expect(shelf).to_be_visible()
        card.click(); page.keyboard.press('F2'); expect(field).to_be_focused(); page.keyboard.type('논문'); page.keyboard.press('Enter'); expect(card).to_contain_text('논문.pdf')
        # (PDFs dropped on it: shown at once, then up; the empty words never over where they'd go)
        drop = page.evaluate_handle("bytes => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(bytes)], '놓은.pdf', { type: 'application/pdf' })); return d }", list((ROOT / 'tests/files/codes.pdf').read_bytes()))
        shelf.dispatch_event('dragover', {'dataTransfer': drop}); expect(page.locator('[data-shelf-drop]')).to_be_visible(); shelf.dispatch_event('drop', {'dataTransfer': drop})
        dropped = shelf.locator('[data-shelf-item]').filter(has_text='놓은.pdf'); expect(dropped).to_have_count(1, timeout=15_000)
        for _ in range(50):
            if len(files()) == 2: break
            page.wait_for_timeout(200)
        assert len(files()) == 2, files()
        # (in order by hand: the dropped one (newest, first) carried after the other; the order is the account's)
        order = lambda: [c.get_attribute('data-shelf-item') for c in shelf.locator('[data-shelf-item]').all()]
        first_at = order(); a, b = shelf.locator('[data-shelf-item]').nth(0).bounding_box(), shelf.locator('[data-shelf-item]').nth(1).bounding_box()
        page.mouse.move(a['x'] + 40, a['y'] + 40); page.mouse.down(); page.mouse.move(a['x'] + 50, a['y'] + 40, steps=4); page.mouse.move(b['x'] + b['width'] - 10, b['y'] + 40, steps=12); page.wait_for_timeout(200); page.mouse.up(); page.wait_for_timeout(500)
        assert order() == first_at[::-1], (first_at, order())
        # (deleted from its menu's key, asked first: the focus on Delete)
        dropped.click(); page.keyboard.press('Delete'); expect(page.locator('#shelf-delete-sure')).to_be_focused(); page.keyboard.press('Enter'); expect(dropped).to_have_count(0, timeout=15_000)
        card.click(); shelf.get_by_role('button', name='보관함으로 잠그기').click(); page.fill('#vault-password', 'v1'); page.click('#vault-go')  # (the password asked each time)
        for _ in range(50):
            if boss.get(f'/api/pdfcat/files/{fid}').content.startswith(LOCK): break
            page.wait_for_timeout(200)
        locked = boss.get(f'/api/pdfcat/files/{fid}').content; assert locked.startswith(LOCK) and b'%PDF' not in locked, locked[:16]
        # (and in My files (the plugin puts in what comes the 2.0 way): the same file, locked now, told what it's locked as)
        node = files()[0]['node']; n = boss.get(f'/api/pdfcat/store/{node}').json(); assert n['locked'] and n['space'] == 'files' and n['about'] == f'file {fid}', n
        expect(card.get_by_label('잠김')).to_be_visible(); shelf.get_by_role('button', name='닫기').last.click(); expect(shelf).to_have_count(0)
        # taken out of the list only: the server's file stays; opened from the bookshelf again, marked
        ed.tab('references.pdf').click(button='right'); page.get_by_role('menuitem', name='목록에서 빼기').click(); expect(tabs.locator('[data-on-shelf]')).to_have_count(0); assert len(files()) == 1
        # (no document open: the bookshelf from the empty page; the password asked to open a locked one)
        page.click('#shelf-empty'); card.dblclick(); page.fill('#vault-password', 'v1'); page.click('#vault-go'); expect(shelf).to_have_count(0); expect(tabs.locator('[data-on-shelf]')).to_have_count(1, timeout=15_000); expect(ed.tab('논문.pdf')).to_be_visible()
        # saved back: the server's file in its place, locked as it was
        page.locator('[data-page]').first.click(); page.keyboard.press(']'); page.wait_for_timeout(300); page.keyboard.press('Control+s')
        for _ in range(50):
            if boss.get(f'/api/pdfcat/files/{fid}').content != locked: break
            page.wait_for_timeout(200)
        again = boss.get(f'/api/pdfcat/files/{fid}').content; assert again != locked and again.startswith(LOCK), again[:16]
        # deleted from the server, from the document's menu: no password needed; the copy here stays, this browser's own
        ed.tab('논문.pdf').click(button='right'); page.get_by_role('menuitem', name='서버에서 삭제').click(); expect(page.locator('#shelf-sure')).to_contain_text('되돌릴 수 없습니다'); page.click('#shelf-delete-sure')
        for _ in range(50):
            if not files(): break
            page.wait_for_timeout(200)
        assert not files(), files(); expect(tabs.locator('[data-on-shelf]')).to_have_count(0); expect(ed.tab('논문.pdf')).to_be_visible()
        assert boss.get(f'/api/pdfcat/store/{node}').json()['trashed'] is None  # (only off the bookshelf: the file itself is the person's, in My files)

        # ---- My files (dbcat's), a server with the storage: what pdfcat has in the bookshelf's place (the user's 85)
        assert listed, 'the bookshelf never asked for its files'
        page.context.unroute(NO_STORE); listed.clear(); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000); page.wait_for_timeout(1000)
        account.click(); expect(dialog).to_contain_text('dbcat에 저장한 것 말고는 문서가 이 브라우저에 그대로 있습니다'); page.click('#account-close'); expect(dialog).to_have_count(0); page.wait_for_timeout(400)
        home_id = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
        def there(*folders):
            at = home_id
            for f in folders: at = next(n['id'] for n in boss.get(f'/api/pdfcat/store?folder={at}').json()['nodes'] if n['name'] == f)
            return {n['name']: n for n in boss.get(f'/api/pdfcat/store?folder={at}').json()['nodes']}
        def until(what, why='', secs=15):
            for _ in range(secs * 5):
                got = what()
                if got: return got
                page.wait_for_timeout(200)
            raise AssertionError(why or got)
        def turned():  # (the first page turned, picked if it isn't already (a click on one that is lets go of it), and saved)
            first = page.locator('[data-page]').first
            if first.get_attribute('aria-selected') != 'true': first.click()
            page.keyboard.press(']'); page.wait_for_timeout(300); page.keyboard.press('Control+s')
        content = lambda nid: boss.get(f'/api/pdfcat/store/{nid}/content').content
        vers = lambda nid: len(boss.get(f'/api/pdfcat/store/{nid}/versions').json()['versions'])
        # (the one locked the 2.0 way, whole (CCVAULT1), opened from My files: what it's locked as is the file's own)
        # (what's open is there again after a reload: closed, for the empty page)
        ed.tab('논문.pdf').click(button='right'); page.get_by_role('menuitem', name='닫기 D').click(); page.wait_for_timeout(500)
        if page.get_by_role('dialog').count(): page.get_by_role('dialog').get_by_role('button', name=re.compile('저장 안|저장하지')).click()
        page.click('#shelf-empty'); drive = page.locator('#drive'); expect(drive).to_be_visible(); rows = drive.locator('[data-drive-place=here] [data-list] [data-key]:not([data-leaving])')
        drive.get_by_text('AppData', exact=True).dblclick(); drive.get_by_text('pdfcat', exact=True).last.dblclick(); expect(rows).to_have_count(2, timeout=10_000); shot(page, 'drive')
        drive.get_by_text('references.pdf').dblclick(); page.fill('#vault-password', 'v1'); page.click('#vault-go'); expect(drive).to_have_count(0); expect(tabs.locator('[data-on-shelf]')).to_have_count(1, timeout=15_000)
        # saved back: a new version of the same file, locked as it was (block by block now, its name with it)
        turned(); until(lambda: content(node).startswith(b'CCBLK001'))
        n = boss.get(f'/api/pdfcat/store/{node}').json(); assert n['locked'] and n['name_locked'] and n['about'] == 'drive' and vers(node) >= 1, n
        # (renamed in the window, its name locked still, with the key it's open with; saved, it keeps the new name, and the tab has it)
        def rename(old, new):
            page.keyboard.press('Control+Shift+o'); row = drive.locator('[data-drive-place=here] [data-list] [data-key]:not([data-leaving])').filter(has_text=old); expect(row).to_be_visible(timeout=15_000); page.wait_for_timeout(500); row.click(); page.keyboard.press('F2'); page.wait_for_timeout(300); page.keyboard.press('Control+a'); page.keyboard.type(new); page.keyboard.press('Enter')
            expect(drive.locator('[data-drive-place=here] [data-list] [data-key]:not([data-leaving])').filter(has_text=new)).to_be_visible(timeout=15_000); page.wait_for_timeout(500); page.keyboard.press('Escape'); expect(drive).to_have_count(0); expect(ed.tab(new)).to_be_visible()
        rename('references.pdf', '바꾼 이름.pdf'); n = boss.get(f'/api/pdfcat/store/{node}').json(); assert n['name_locked'] and '바꾼' not in n['name'], n
        was = content(node); page.wait_for_timeout(500); turned(); until(lambda: content(node) != was); page.wait_for_timeout(800); rename('바꾼 이름.pdf', 'references.pdf')
        # (the page loaded again: it's the same file's still; its key isn't kept, so the vault's password is asked as it's saved)
        was = content(node); page.wait_for_timeout(800); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000); page.wait_for_timeout(1200); turned()
        page.fill('#vault-password', 'v1'); page.click('#vault-go'); until(lambda: content(node) != was); assert content(node).startswith(b'CCBLK001')
        # (a copy of a locked one is locked too, its key asked for if it isn't here)
        page.wait_for_timeout(500); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000); page.wait_for_timeout(1200); tabs.locator('[data-tab]').first.click(button='right'); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); page.get_by_role('menuitem', name='dbcat에 사본 저장…').click(); page.click('#drive-pick-ok'); page.fill('#vault-password', 'v1'); page.click('#vault-go')
        twin = until(lambda: [x for x in there('AppData', 'pdfcat').values() if x['locked'] and x['id'] != node])[0]; assert twin['name_locked'] and content(twin['id']).startswith(b'CCBLK001'); copied = twin['id']
        # a document put in, from its menu: where, and what it's called, asked in the popup every app has
        picker.set_input_files(str(ROOT / 'tests/files/codes.pdf')); ed.tab('codes.pdf').click(button='right'); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); page.get_by_role('menuitem', name='dbcat에 저장…', exact=True).click()
        ask = page.locator('#drive-pick'); expect(page.locator('#drive-pick-name')).to_have_value('codes.pdf'); page.fill('#drive-pick-name', '코드.pdf'); page.click('#drive-pick-ok'); expect(ask).to_have_count(0)
        mine = until(lambda: there('AppData', 'pdfcat').get('코드.pdf')); expect(tabs.locator('[data-tab]').filter(has_text='코드.pdf').locator('[data-on-shelf]')).to_have_count(1); assert content(mine['id']).startswith(b'%PDF')
        # (changed elsewhere meanwhile (bibcat, another browser): asked, not saved over in silence; saved over, that one stays among its versions)
        def elsewhere(data):
            h = __import__('hashlib').sha256(data).hexdigest(); u = boss.post('/api/pdfcat/store/uploads', json={'replace': mine['id'], 'name': '', 'size': len(data), 'type': 'application/pdf', 'blocks': [[h, len(data)]], 'sha256': h}).json()
            for b in u['missing']: boss.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{b}", content=data).raise_for_status()
            boss.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
        turn = lambda: (ed.tab('코드.pdf').click(), page.wait_for_timeout(500), turned())
        elsewhere(b'%PDF-1.7 theirs'); turn(); clash = page.locator('#drive-clash'); expect(clash).to_contain_text('코드.pdf이(가) 다른 곳에서 바뀌었습니다', timeout=15_000); assert content(mine['id']) == b'%PDF-1.7 theirs'; shot(page, 'drive-clash')
        before = vers(mine['id']); page.click('#drive-over'); until(lambda: content(mine['id']) != b'%PDF-1.7 theirs'); assert vers(mine['id']) == before + 1
        # (or saved as a copy: the file as it was elsewhere stays)
        page.wait_for_timeout(500); elsewhere(b'%PDF-1.7 theirs again'); turn(); expect(clash).to_be_visible(timeout=15_000); page.click('#drive-copy'); expect(page.locator('#drive-pick-name')).to_have_value('코드 (사본).pdf'); page.click('#drive-pick-ok')
        until(lambda: there('AppData', 'pdfcat').get('코드 (사본).pdf')); assert content(mine['id']) == b'%PDF-1.7 theirs again'
        # (in the trash in dbcat: told, and a copy offered; nothing of pdfcat's brings it back or loses the changes)
        db('update store_nodes set trashed = 1 where id = ?', mine['id']); turn(); expect(clash).to_contain_text('dbcat에 없습니다', timeout=15_000); clash.get_by_role('button', name='취소').click(); db('update store_nodes set trashed = null where id = ?', mine['id'])
        # one of the person's files handed over by another app's page (bibcat, a reference's PDF, with the file's node): read in a viewer, and
        # from there to the editor, where a save is a new version of that same file. An older copy handed: asked, not saved over in silence
        other = there('AppData', 'pdfcat')['놓은.pdf']['id']; was = content(other); n = vers(other)
        ctx.route('http://paper.csw.localhost/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<title>paper</title>'))
        HANDS = '''([url, node, bytes]) => { const id = crypto.randomUUID ? crypto.randomUUID() : 'a1-' + Date.now(), blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), win = open(url + '#view/' + id, '_blank')
          addEventListener('message', (e) => { if (e.source === win && e.data?.type === 'want' && e.data.id === id) { win.postMessage({ type: 'coming', id }, '*'); win.postMessage({ type: 'given', id, file: { blob, name: '논문.pdf', saved: true, node } }, '*') } }) }'''
        paper = ctx.new_page(); paper.goto('http://paper.csw.localhost/')
        def hand(data_):
            with ctx.expect_page() as made: paper.evaluate(HANDS, [home.split('#')[0], other, list(data_)])
            v = made.value; expect(v.get_by_role('textbox', name='쪽')).to_be_visible(timeout=15_000)
            until(lambda: v.evaluate('''() => new Promise((r) => { const q = indexedDB.databases(); q.then(async (all) => { for (const d of all) { const db = await new Promise((y) => { const o = indexedDB.open(d.name); o.onsuccess = () => y(o.result) }); if (db.objectStoreNames.contains('session')) { const got = await new Promise((y) => { const g = db.transaction('session').objectStore('session').get('drive'); g.onsuccess = () => y(g.result) }); if (JSON.stringify(got ?? '').includes(%s)) { db.close(); return r(true) } } db.close() } r(false) }) })''' % json.dumps(other)), 'the viewer not linked')
            return v
        v = hand(was); v.get_by_role('button', name='편집기에서 열기').click(); mine2 = tabs.locator('[data-tab]').filter(has_text='논문.pdf'); expect(mine2.locator('[data-on-shelf]')).to_have_count(1, timeout=15_000); v.close()
        page.bring_to_front(); mine2.locator('[data-name]').click(); page.wait_for_timeout(500); turned(); until(lambda: content(other) != was, 'not saved to the file handed'); assert vers(other) == n + 1 and '논문.pdf' not in there('AppData', 'pdfcat')
        ed.close('논문.pdf') if hasattr(ed, 'close') else None
        v = hand(was); now = content(other); v.get_by_role('button', name='편집기에서 열기').click(); page.bring_to_front(); expect(mine2).to_have_count(2, timeout=15_000); page.wait_for_timeout(1500); mine2.last.locator('[data-name]').click(); page.wait_for_timeout(500); turned()
        expect(clash).to_contain_text('다른 곳에서 바뀌었습니다', timeout=15_000); assert content(other) == now; clash.get_by_role('button', name='취소').click(); v.close(); paper.close()

        # put in locked: its content and its name, with the vault
        picker.set_input_files(str(ROOT / 'tests/files/codes.pdf')); ed.tab('codes.pdf').click(button='right'); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); page.get_by_role('menuitem', name='dbcat에 저장…', exact=True).click(); ask.get_by_text('보관함으로 잠그기').click(); shot(page, 'drive-save'); page.click('#drive-pick-ok'); page.fill('#vault-password', 'v1'); page.click('#vault-go')
        sealed = until(lambda: [x for n, x in there('AppData', 'pdfcat').items() if x['locked'] and x['id'] not in (node, copied)]); assert sealed[0]['name_locked'] and content(sealed[0]['id']).startswith(b'CCBLK001')
        # (no way here to delete one: that's dbcat's)
        ed.tab('코드.pdf').click(button='right'); expect(page.get_by_role('menuitem', name='서버에서 삭제')).to_have_count(0); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); expect(page.get_by_role('menuitem', name='dbcat에 사본 저장…')).to_be_visible(); [(page.keyboard.press('Escape'), page.wait_for_timeout(300)) for _ in range(3) if page.get_by_role('menu').count()]; page.wait_for_timeout(400)
        # (changes not saved, as the account's signed out further down: a locked one's (its key here: saved once with it), and 코드.pdf's, which
        # was changed elsewhere meanwhile)
        tabs.locator('[data-tab]').filter(has_text='references.pdf').locator('[data-name]').click(); page.wait_for_timeout(500); was = content(node); turned(); page.fill('#vault-password', 'v1'); page.click('#vault-go'); until(lambda: content(node) != was)
        page.wait_for_timeout(800); page.keyboard.press(']'); page.wait_for_timeout(800); was = content(node); ed.problems[:] = [m for m in ed.problems if 'status of 409' not in m]  # (the server's no to saving over what changed, as it should)

        # the vault's password forgotten (from the signatures, where one's locked): started anew with the account's password, what was
        # locked deleted too; the next lock makes a new vault
        page.locator('[data-page]').first.click(); page.keyboard.press('g'); page.click('[data-vault-forgot]'); expect(page.locator('#vault-forgot-delete')).to_be_checked()
        page.fill('#vault-forgot-password', 'nope'); page.click('#vault-forgot-go'); expect(page.locator('#vault-forgot-wrong')).to_be_visible()
        ed.problems[:] = [m for m in ed.problems if 'status of 403' not in m]  # (the server's no to a wrong password, as it should)
        page.fill('#vault-forgot-password', PASSWORD); page.click('#vault-forgot-go'); expect(page.locator('#vault-forgot')).to_have_count(0, timeout=15_000)
        expect(page.locator('[data-kept] li[data-locked]')).to_have_count(0, timeout=15_000); assert boss.get('/api/core/vault').json()['vault'] is None
        page.get_by_role('dialog').get_by_role('button', name='취소').click(); expect(page.get_by_role('dialog')).to_have_count(0)

        # another account: the server's page asks which (another one, signed in there), and back here as it
        page.wait_for_timeout(600); account.click(); page.wait_for_selector('#account-switch', state='visible'); page.wait_for_timeout(400); page.click('#account-switch')
        page.wait_for_url(lambda u: u.startswith(SRV), timeout=15_000); page.get_by_text('다른 계정으로 로그인').click()
        page.wait_for_selector('#username', state='visible'); page.fill('#username', 'cat'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
        page.wait_for_url(lambda u: u.startswith(home.split('#')[0]) or u.startswith(f'{SRV}/connect?'), timeout=15_000)
        if page.url.startswith(SRV): page.wait_for_selector('#go', state='visible'); page.click('#go'); page.wait_for_url(lambda u: u.startswith(home.split('#')[0]), timeout=15_000)
        expect(account).to_have_attribute('aria-label', 'cat', timeout=15_000)

        # disconnected: asked once more (corecat's ConfirmHost); then "Account" again, for every app
        account.click(); page.wait_for_selector('#account-disconnect', state='visible'); page.click('#account-disconnect'); expect(page.locator('#confirm')).to_contain_text('연결을 끊을까요')
        page.click('#confirm-ok'); expect(page.locator('#account-connect')).to_be_visible(timeout=15_000)
        page.click('#account-close'); expect(page.locator('#account')).to_have_count(0); expect(account).to_have_text('계정')

        # connected again to boss (who has data), with a pipeline made here meanwhile: asked; imported, it's in boss's account
        page.evaluate("localStorage.setItem('pdfcat:workflows', JSON.stringify([{ id: 'p-own', name: '내 파이프라인', steps: [] }, { id: 'p-two', name: '두 번째', steps: [] }]))")
        # (the account's dialog closed first: a press while it's closing is swallowed)
        expect(page.locator('#account')).to_have_count(0); account.click(); page.wait_for_selector('#account-connect', state='visible'); page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
        page.fill('#server', SRV); page.click('button'); page.wait_for_url(lambda u: u.startswith(SRV), timeout=15_000)
        expect(page.get_by_text('다른 계정으로 로그인').or_(page.locator('#username')).first).to_be_visible(timeout=15_000)
        if page.get_by_text('다른 계정으로 로그인').count(): page.get_by_text('boss').first.click()
        else: page.wait_for_selector('#username', state='visible'); page.fill('#username', 'boss'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
        page.wait_for_url(lambda u: u.startswith(home.split('#')[0]) or u.startswith(f'{SRV}/connect?'), timeout=15_000)
        if page.url.startswith(SRV): page.wait_for_selector('#go', state='visible'); page.click('#go'); page.wait_for_url(lambda u: u.startswith(home.split('#')[0]), timeout=15_000)
        first = page.locator('#first-connect'); expect(first).to_contain_text('파이프라인 2개', timeout=15_000)
        expect(first.locator('input[value="import"]')).to_be_checked(); page.click('#first-connect label:has(input[value="import"])'); page.click('#choice-ok'); expect(first).to_have_count(0)  # (import, picked at first: recommended)
        # (what wasn't saved in My files as boss was signed out, saved now: the locked one a new version of it, locked all the same; the one
        # changed elsewhere, a file of its own beside it, that one left as it is)
        until(lambda: content(node) != was, 'the locked one not saved'); assert content(node)[:8] in (b'CCVAULT1', b'CCBLK001') and boss.get(f'/api/pdfcat/store/{node}').json()['name_locked']
        until(lambda: [n for n in there('AppData', 'pdfcat') if n.startswith('코드 (2)')], 'the changed one not saved beside'); assert content(mine['id']) == b'%PDF-1.7 theirs again'
        # (and the older copy handed over, its question answered with no: beside too. Both there before what comes next is counted)
        until(lambda: [n for n in there('AppData', 'pdfcat') if n.startswith('논문')], 'the older copy not saved beside')
        ed.problems[:] = [m for m in ed.problems if 'status of 409' not in m]  # (its no to saving over what changed, as it should)
        for _ in range(50):
            if '두 번째' in state(): break
            page.wait_for_timeout(200)
        assert '두 번째' in state(), state()[:400]

        # the account switched in another app's tab while this one's open, with changes not saved to a locked file and to one that isn't (the
        # person isn't asked anything here, and this page still has the key): put aside for boss, nothing of them cat's, and saved when boss is back
        app2 = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT / 'apps/web/dist'))); threading.Thread(target=app2.serve_forever, daemon=True).start()
        ids = {x['id'] for x in there('AppData', 'pdfcat').values()}
        for name, locked in (('잠글 것.pdf', True), ('그냥 것.pdf', False)):
            picker.set_input_files([{'name': name, 'mimeType': 'application/pdf', 'buffer': (ROOT / 'tests/files/codes.pdf').read_bytes()}]); expect(ed.tab(name)).to_be_visible(timeout=15_000); page.wait_for_timeout(500)
            ed.tab(name).click(button='right'); page.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); page.get_by_role('menuitem', name='dbcat에 저장…', exact=True).click()
            if locked: ask.get_by_text('보관함으로 잠그기').click()
            page.click('#drive-pick-ok')
            if locked:
                # (a new vault's, the one before started anew above: typed twice)
                page.fill('#vault-password', 'v9'); page.fill('#vault-again', 'v9')
                page.click('#vault-go')
            expect(tabs.locator('[data-tab]').filter(has_text=name).locator('[data-on-shelf]')).to_have_count(1, timeout=15_000)
        new = [x for x in there('AppData', 'pdfcat').values() if x['id'] not in ids]; plain_id, = [x['id'] for x in new if not x['locked']]; locked_id, = [x['id'] for x in new if x['locked']]
        for name in ('잠글 것.pdf', '그냥 것.pdf'):
            tabs.locator('[data-tab]').filter(has_text=name).locator('[data-name]').click(); page.wait_for_timeout(500); first_page = page.locator('[data-page]').first
            if first_page.get_attribute('aria-selected') != 'true': first_page.click()
            page.keyboard.press(']'); page.wait_for_timeout(500)
        old = {i: (content(i), vers(i)) for i in (locked_id, plain_id)}
        tab2 = ctx.new_page(); at2 = f'http://localhost:{app2.server_port}/'; tab2.goto(at2); account2 = tab2.locator('#btn-account'); expect(account2).to_have_attribute('aria-label', 'boss', timeout=15_000)
        def switch(name):
            tab2.wait_for_timeout(800)
            if tab2.locator('#first-connect').count(): tab2.keyboard.press('Escape')
            account2.click(); tab2.wait_for_selector('#account-switch', state='visible'); tab2.wait_for_timeout(400); tab2.click('#account-switch'); tab2.wait_for_url(lambda u: u.startswith(SRV), timeout=15_000)
            other_ = tab2.get_by_text('다른 계정으로 로그인'); expect(other_).to_be_visible(timeout=15_000); had = tab2.get_by_text(name, exact=True)
            if had.count(): had.first.click()
            else: other_.click(); tab2.wait_for_selector('#username', state='visible'); tab2.fill('#username', name); tab2.fill('#password', PASSWORD); tab2.keyboard.press('Enter')
            tab2.wait_for_url(lambda u: u.startswith(at2) or u.startswith(f'{SRV}/connect?'), timeout=15_000)
            if tab2.url.startswith(SRV): tab2.wait_for_selector('#go', state='visible'); tab2.click('#go'); tab2.wait_for_url(lambda u: u.startswith(at2), timeout=15_000)
            expect(account2).to_have_attribute('aria-label', name, timeout=15_000)
        switch('cat'); expect(account).to_have_attribute('aria-label', 'cat', timeout=15_000); expect(tabs.locator('[data-tab]').filter(has_text='것.pdf')).to_have_count(0, timeout=15_000); page.wait_for_timeout(1500)
        expect(page.get_by_text('보관하지 못했습니다')).to_have_count(0); assert {i: (content(i), vers(i)) for i in old} == old
        catc = httpx.Client(base_url=SRV); catc.post('/api/core/login', json={'username': 'cat', 'password': PASSWORD}).raise_for_status(); assert '것.pdf' not in catc.get('/api/pdfcat/store/search', params={'q': '것'}).text
        switch('boss'); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        for i in old: until(lambda: content(i) != old[i][0], 'changes lost by a switch in another tab')
        assert content(locked_id)[:8] in (b'CCVAULT1', b'CCBLK001') and boss.get(f'/api/pdfcat/store/{locked_id}').json()['name_locked']
        tab2.close(); app2.shutdown()

        # the reference check, connected: what the catalogs don't have is asked of OpenReview through the server (told to wait its turn, it
        # waits), its title alone; found there, it's confirmed
        from pypdf import PdfWriter
        from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
        w = PdfWriter(); pg = w.add_blank_page(600, 760); c = DecodedStreamObject()
        c.set_data(b'BT /F1 9 Tf 40 700 Td (References) Tj 0 -24 Td ([1] Ilse Marrow and Dev Kol. k-whiskers++: the advantages of careful counting. In ICLR, 2019.) Tj 0 -24 Td ([2] S. Park and O. Vale. Nowhere to be found at all. In ICLR, 2025.) Tj 0 -24 Td ([3] A. Pell and T. Moor. Absent from every catalog. In ICLR, 2025.) Tj ET')
        pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})}); pg[NameObject('/Contents')] = w._add_object(c)
        made = pathlib.Path(data) / 'whiskers.pdf'; w.write(made)
        cors = {'access-control-allow-origin': '*'}; waited = []
        ctx.route(re.compile(r'https://api\.(crossref|datacite|semanticscholar)\.org/'), lambda r: r.fulfill(status=404, headers=cors, content_type='application/json', body='{}'))
        def turn(r):
            if r.request.method != 'GET' or waited: return r.continue_()
            waited.append(1); r.fulfill(status=429, headers={'access-control-allow-origin': HUB}, content_type='application/json', body='{"detail": {"wait": 1}}')
        ctx.route(re.compile(r'/api/pdfcat/openreview'), turn)
        lose = []  # (an answer to `add` lost on its way, when there's something in it)
        def bus(ws):
            server_side = ws.connect_to_server()
            def back(m):
                if lose and '"answer"' in m and '"added"' in m: lose.pop(); return
                ws.send(m)
            server_side.on_message(back)
        ctx.route_web_socket(re.compile(r'/api/core/bus'), bus)
        check = ctx.new_page(); check.goto(home.split('#')[0]); expect(check.locator('#btn-account')).to_have_attribute('aria-label', 'boss', timeout=15_000)
        check.locator('input[type=file]').first.set_input_files(made); expect(check.get_by_text('whiskers.pdf').first).to_be_visible(); check.wait_for_timeout(500)
        check.keyboard.press('r'); refs = check.get_by_role('dialog').first; expect(refs.locator("[data-ref]")).to_have_count(3); expect(refs).to_contain_text('내 서버를 거쳐 제목만')
        refs.get_by_role('button', name='3개 검증').click()
        expect(refs.locator('[data-verdict-of]')).to_have_count(3, timeout=60_000)
        assert [r.get_attribute('data-verdict-of') for r in refs.locator('[data-verdict-of]').all()] == ['confirmed', 'missing', 'missing'], refs.inner_text()
        expect(refs.locator('[data-ref]').first).to_contain_text('OpenReview'); assert waited
        assert sorted(or_asked) == ['Absent from every catalog', 'Nowhere to be found at all'] + ['k-whiskers++: the advantages of careful counting'] * 2, or_asked

        # those checked to bibcat, 3 of them: to a collection of its and to one made here; sent once, with a key
        place, go = check.locator('[data-add-to]'), refs.get_by_role('button', name='bibcat에 추가')
        mode = lambda to: boss.get('/api/bibcat/mode', params={'to': to}).raise_for_status()
        asks = lambda: boss.get('/api/bibcat/asks').json()
        mode(''); go.click(); place.locator('[data-to-row="c-purr"]').click(); expect(place.locator('[data-to-row="c-cats"] [data-to-shared]')).to_have_text('3')
        place.locator('[data-to-new]').click(); check.keyboard.type('Whiskers'); check.keyboard.press('Escape'); expect(place.locator('[data-to-name]')).to_have_count(0); expect(place).to_be_visible()
        place.locator('[data-to-new]').click(); check.keyboard.type('Whiskers'); check.keyboard.press('Enter'); expect(place.locator('[data-to-ok]')).to_contain_text('컬렉션 2곳에 3편 추가')
        os.environ.get('PLACE_SHOT') and check.screenshot(path=os.environ['PLACE_SHOT']); place.locator('[data-to-ok]').dblclick(); expect(place).to_have_count(0); expect(check.get_by_text('bibcat에 3건 추가됨')).to_be_visible()
        (sent,) = asks(); (new,) = sent['made']; assert len(sent['works']) == 3 and len(sent['key']) == 36 and new == {'id': new['id'], 'name': 'Whiskers', 'parent': None} and sorted(sent['into']) == sorted(['c-purr', new['id']]), sent
        # (the next time, those chosen last are ticked: the one bibcat still has)
        # no answer in time: the same again, by itself; the button can't be pressed meanwhile
        mode(''); lose.append(1); go.click(); expect(place.locator('[data-to-row="c-purr"]')).to_have_attribute('aria-checked', 'true'); place.locator('[data-to-ok]').click(); expect(place.locator('[data-to-ok]')).to_be_disabled()
        expect(place).to_have_count(0, timeout=30_000); first, again = asks(); assert not lose and first == again and first['key'] != sent['key'] and first['into'] == ['c-purr'] and first['made'] == [], (first, again)
        expect(check.get_by_text('이미 있던 것도 선택한 컬렉션에 넣었습니다')).to_be_visible()
        # nothing answers, though it was passed on (only pages from before an update are open): said so, no other way tried; again, the same key
        mode(''); lose[:] = [1, 1]; go.click(); place.locator('[data-to-ok]').click(); expect(place.locator('[data-to-said=failed]')).to_contain_text('업데이트 전 화면', timeout=40_000)
        first, again = asks(); assert not lose and first == again; place.locator('[data-to-again]').click(); expect(place).to_have_count(0); assert asks() == [first] * 3, asks()
        # refused: said so, and left to the person; again, with the same key, to the same place
        mode('broken'); go.click(); place.locator('[data-to-row="c-dogs"]').click(); place.locator('[data-to-ok]').click(); expect(place.locator('[data-to-said=failed]')).to_be_visible(); expect(place.locator('[data-to-row="c-cats"]')).to_be_disabled()
        (first,) = asks(); mode(''); place.locator('[data-to-again]').click(); expect(place).to_have_count(0); assert asks() == [first], (first, asks())
        # the paper open here, to bibcat: its PDF goes with it. In none of the person's files yet, it's put in bibcat's folder first
        import hashlib
        tab = lambda name: check.locator('[data-tab]').filter(has_text=name).first
        def paper_to_bibcat(name): tab(name).click(button='right'); check.get_by_role('menuitem', name='논문', exact=True).click(); check.get_by_role('menuitem', name='bibcat에 추가').click()
        check.keyboard.press('Escape'); expect(refs).to_have_count(0); mode(''); digest = hashlib.sha256(made.read_bytes()).hexdigest()
        paper_to_bibcat('whiskers.pdf'); expect(place.locator('[data-to-pdf=with]')).to_contain_text('whiskers.pdf'); expect(tab('whiskers.pdf').locator('[data-on-shelf]')).to_have_count(0)
        # (it's that file from then on: its cloud, and dbcat's logo on Save, both fading in)
        check.evaluate('''() => { const seen = window.faded = { cloud: [], logo: [] }, save = [...document.querySelectorAll('button[data-morphs]')].find((b) => b.textContent.includes('저장')), logo = save.querySelector('span[aria-hidden] > :nth-child(2)')
            seen.before = +getComputedStyle(logo).opacity
            const look = () => { const c = [...document.querySelectorAll('[data-tab]')].find((x) => x.textContent.includes('whiskers.pdf'))?.querySelector('[data-on-shelf]'); if (c) seen.cloud.push(+getComputedStyle(c).opacity); seen.logo.push(+getComputedStyle(logo).opacity); if (!seen.stop) requestAnimationFrame(look) }; look() }''')
        place.locator('[data-to-ok]').click(); expect(place).to_have_count(0, timeout=15_000)
        expect(tab('whiskers.pdf').locator('[data-on-shelf]')).to_have_css('opacity', '1'); check.wait_for_function('() => window.faded.logo.at(-1) === 1'); faded = check.evaluate('() => { window.faded.stop = true; return window.faded }')
        assert faded['before'] == 0 and faded['cloud'][0] < 0.5 and all(any(0 < o < 1 for o in faded[k]) and faded[k][-1] == 1 for k in ('cloud', 'logo')), {k: v if k == 'before' else v[-30:] for k, v in faded.items() if k != 'stop'}
        (sent,) = asks(); (file,) = sent['files']; assert {k: file[k] for k in ('work', 'hash', 'name', 'size')} == {'work': 0, 'hash': digest, 'name': 'whiskers.pdf', 'size': len(made.read_bytes())}, sent
        kept = there('AppData', 'bibcat', 'PDFs'); assert list(kept) == ['whiskers.pdf'] and kept['whiskers.pdf']['id'] == file['node'] and content(file['node']) == made.read_bytes(), kept
        # (changed since: as it was last saved, so the same file, not put there twice)
        tab('whiskers.pdf').click(); check.locator('[data-page]').first.click(); check.keyboard.press(']'); expect(tab('whiskers.pdf').get_by_label('저장 안 됨')).to_be_visible()
        mode(''); paper_to_bibcat('whiskers.pdf'); expect(place.locator('[data-to-pdf=last]')).to_be_visible(); place.locator('[data-to-ok]').click(); expect(place).to_have_count(0, timeout=15_000)
        assert asks()[0]['files'] == [file] and len(there('AppData', 'bibcat', 'PDFs')) == 1, asks()
        check.keyboard.press('Control+z'); expect(tab('whiskers.pdf').get_by_label('저장 안 됨')).to_have_count(0)  # (upright again, for its list to be read further down)
        # (no room for it: the paper without it, and that's said)
        w2 = PdfWriter(); w2.append(str(made)); w2.add_metadata({'/Title': 'Another tale of whiskers'}); other_pdf = pathlib.Path(data) / 'another.pdf'; w2.write(other_pdf)
        check.locator('input[type=file]').first.set_input_files(other_pdf); tab('another.pdf').wait_for(); check.wait_for_timeout(500)
        FULL = re.compile(r'/api/pdfcat/store/uploads$'); ctx.route(FULL, lambda r: r.continue_() if r.request.method == 'OPTIONS' else r.fulfill(status=507, content_type='application/json', body='{"detail": "full"}', headers={'access-control-allow-origin': HUB}))
        mode(''); paper_to_bibcat('another.pdf'); place.locator('[data-to-ok]').click(); expect(check.get_by_text('PDF는 첨부하지 못했습니다')).to_be_visible(timeout=15_000)
        assert len(asks()) == 1 and 'files' not in asks()[0] and asks()[0]['works'][0]['title'] == 'Another tale of whiskers', asks(); ctx.unroute(FULL)
        # (bibcat's page instead: told there's a PDF, not given it till it asks, from bibcat's address alone)
        ctx.route('https://bibcat.ghyeok.com/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<title>bibcat</title>'))
        mode('gone')
        paper_to_bibcat('another.pdf')
        def popup_of(button):  # (its page, opened by a press: once the button is there and can be pressed, and given time under the full suite's load)
            expect(button).to_be_enabled(timeout=30_000)
            with button.page.expect_popup(timeout=90_000) as pop: button.click()
            return pop
        pop = popup_of(place.locator('[data-to-page]'))
        offered = json.loads(__import__('urllib.parse').parse.unquote(pop.value.url.split('#add=')[1])); assert offered['custom']['file'] == {'name': 'another.pdf', 'size': other_pdf.stat().st_size}, offered
        got = pop.value.evaluate('''() => new Promise((done) => { addEventListener('message', async (e) => { if (e.data?.type === 'file') done([e.data.source, e.data.work, e.data.name, [...new Uint8Array(await crypto.subtle.digest('SHA-256', await e.data.data.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('')]) })
            opener.postMessage({ source: 'bibcat', type: 'want-file', work: 0 }, '*'); setTimeout(() => done(null), 8000) })''')
        assert got == ['pdfcat', 0, 'another.pdf', hashlib.sha256(other_pdf.read_bytes()).hexdigest()], got; pop.value.close()
        # (closed and opened again, it's a file of this computer's, as far as is known: found there, and that file again)
        expect(tab('another.pdf').locator('[data-on-shelf]')).to_have_count(0); nodes = []
        for _ in range(2):
            mode(''); paper_to_bibcat('another.pdf'); place.locator('[data-to-ok]').click(); expect(place).to_have_count(0, timeout=15_000); nodes.append(asks()[0]['files'][0]['node']); expect(tab('another.pdf').locator('[data-on-shelf]')).to_have_count(1)
            if len(nodes) < 2: tab('another.pdf').click(button='right'); check.get_by_role('menuitem', name=re.compile(r' D$')).click(); expect(check.locator('[data-tab]').filter(has_text='another.pdf')).to_have_count(0); check.locator('input[type=file]').first.set_input_files(other_pdf); tab('another.pdf').wait_for(); check.wait_for_timeout(500); expect(tab('another.pdf').locator('[data-on-shelf]')).to_have_count(0)
        assert nodes[0] == nodes[1] and sorted(there('AppData', 'bibcat', 'PDFs')) == ['another.pdf', 'whiskers.pdf'], nodes
        # (a locked one's details alone)
        w3 = PdfWriter(); w3.append(str(other_pdf)); w3.add_metadata({'/Title': 'A secret tale of whiskers'}); w3.encrypt('cat'); secret = pathlib.Path(data) / 'secret.pdf'; w3.write(secret)
        check.locator('input[type=file]').first.set_input_files(secret); check.get_by_label('암호', exact=True).fill('cat'); check.get_by_role('button', name='열기').last.click(); tab('secret.pdf').wait_for(); check.wait_for_timeout(500)
        mode(''); paper_to_bibcat('secret.pdf'); expect(place.locator('[data-to-pdf=locked]')).to_be_visible(); place.locator('[data-to-ok]').click(); expect(place).to_have_count(0); assert 'files' not in asks()[0], asks()
        # (the list's works, again: no PDF of theirs here)
        tab('whiskers.pdf').click(); check.wait_for_timeout(300); check.keyboard.press('r'); expect(refs.locator('[data-verdict-of]')).to_have_count(3)
        # gone since it was last asked: its page, from a click of its own, which asks there; nothing's sent
        mode(''); go.click(); expect(place.locator('[data-to-pdf]')).to_have_count(0); expect(place.locator('[data-to-row]')).to_have_count(4); check.keyboard.press('Escape'); expect(place).to_have_count(0)
        mode('gone'); go.click(); expect(place.locator('[data-to-said=gone]')).to_be_visible()
        pop = popup_of(place.locator('[data-to-page]'))
        assert pop.value.url.startswith('https://bibcat.ghyeok.com/#add=') and not asks(), (pop.value.url, asks()); pop.value.close(); expect(place).to_have_count(0)
        # not there when asked: its page, at once
        pop = popup_of(go)
        assert pop.value.url.startswith('https://bibcat.ghyeok.com/#add='); pop.value.close(); expect(place).to_have_count(0)
        # an older bibcat, which would add them once in each of its pages: never asked; its page
        mode('older'); check.reload(); expect(check.locator('#btn-account')).to_have_attribute('aria-label', 'boss', timeout=15_000); check.locator('[data-tab]').filter(has_text='whiskers.pdf').first.click(); check.wait_for_timeout(500)
        check.keyboard.press('r'); expect(refs.locator('[data-ref]')).to_have_count(3)
        pop = popup_of(go)
        assert pop.value.url.startswith('https://bibcat.ghyeok.com/#add=') and not asks(), (pop.value.url, asks()); pop.value.close()
        check.close()
        # (with My files, through all of that (reloads, signing out and in, accounts switched), the old bookshelf's list never asked for)
        assert not listed, listed
        # (the hub's iframe and the server's pages ask for what a test hub and server haven't: their 404s, in the console, aren't pdfcat's)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
        # (the two papers added while the server had no storage: no place there for their PDFs)
        none = [m for m in ed.problems if m.startswith('its PDF was not put there: Error: no files on this server')]; assert len(none) == 2, none
        ed.problems[:] = [m for m in ed.problems if m not in none]
finally:
    server.terminate(); server.wait(10); hub_srv.shutdown(); or_srv.shutdown()
