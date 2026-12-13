"""pdfcat connected to a CSW Studio server, the real way, as tabcat's tests do it (tabcat/tests/web/server.py): a corecat server (this
repo's .venv: corecat-server's release and pdfcat's plugin) with a stand-in for bibcat's plugin, and the hub (corecat's own hub code,
built by corecat's test-hub/build.mjs for http://hub.csw.localhost:<port>; it takes http://localhost:<any port> for pdfcat). The editor is told the
hub's address in localStorage 'pdfcat:hub' (src/hub.ts: only on localhost).
- no hub: no Account button ("web only")
- the Account button, its dialog, connecting (the hub's /connect → the server's sign-in → yes → back), who's connected and where
- a paper to bibcat through the server (its plugin answers `add`), no tab of bibcat's opened
- the account's data: this browser's pipelines taken to an account that has none; a signature kept on it locked with the vault (made then,
  its password asked twice): the server has it only locked
- the bookshelf: a document put on it (its row marked, its file on the server), renamed and locked there (the server's file then
  locked: 'CCVAULT1'), taken out of the list (the server's file stays), opened from it again, saved back, deleted from the server
- switching account (the server's page asks which), and disconnecting (asked once more, in place)
- the first connect to an account that has data, this browser having its own: asked what to do with it (import: in the account)
Build first (npm run build), then: uv run python tests/test_hub.py"""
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

# the server: pdfcat's plugin, and bibcat's stood in for (it answers `add`, and keeps what it was given, for the test to see)
data = tempfile.mkdtemp(prefix='pdfcat-srv-')
SERVE = f"""
import json, pathlib
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
bibcat = App(name='bibcat', version='2.0.0', caps=['add'])
@bibcat.answer('add')
def add(user, body):
    works = (body or {{}}).get('works') or []
    # (those it has already, by title, aren't added again: it says how many were new)
    there = pathlib.Path({data!r}, 'added.json'); had = json.loads(there.read_text()) if there.exists() else []
    new = [w for w in works if w.get('title') not in [h.get('title') for h in had]]
    there.write_text(json.dumps(had + new))
    return {{'ok': True, 'added': len(new)}}
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, bibcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})
try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    admin = httpx.Client(base_url=SRV); admin.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    admin.post('/api/core/admin/users', json={'username': 'cat', 'password': PASSWORD}).raise_for_status()

    with editor() as ed:
        page, ctx, picker, tabs = ed.use('page ctx picker tabs')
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
        expect(dialog).to_contain_text('책장에 올린 것 말고는 문서가 이 브라우저에 그대로 있습니다'); page.keyboard.press('Escape'); expect(dialog).to_have_count(0)

        # a paper to bibcat: through the server (its plugin answers), no bibcat page opened
        picker.set_input_files(str(ROOT / 'tests/files/references.pdf')); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000)
        opened = []; ctx.on('page', lambda p: opened.append(p.url))
        ed.tab('references.pdf').click(button='right'); page.get_by_role('menuitem', name='bibcat에 추가').click()
        expect(page.get_by_text('bibcat에 1건 추가됨')).to_be_visible(timeout=15_000)
        added = json.loads((pathlib.Path(data) / 'added.json').read_text()); assert len(added) == 1 and added[0].get('title'), added
        # (again: bibcat has it already, which isn't a failure)
        ed.tab('references.pdf').click(button='right'); page.get_by_role('menuitem', name='bibcat에 추가').click()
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

        # the bookshelf: a document put on it, from its menu
        files = lambda: boss.get('/api/pdfcat/files').json()['files']
        row = ed.tab('references.pdf'); row.click(button='right'); page.get_by_role('menuitem', name='책장에 올리기', exact=True).click()
        expect(page.get_by_text('references.pdf을(를) 책장에 올렸습니다')).to_be_visible(timeout=15_000); expect(tabs.locator('[data-on-shelf]')).to_have_count(1); assert len(files()) == 1, files()
        fid = files()[0]['id']; plain = boss.get(f'/api/pdfcat/files/{fid}').content; assert plain.startswith(b'%PDF'), plain[:8]
        # in the bookshelf: renamed, then locked (the vault's open in this tab: no password asked again); the server's file locked
        page.click('#shelf-open'); shelf = page.locator('#shelf'); card = shelf.locator(f'[data-shelf-item="{fid}"]'); expect(card).to_contain_text('references.pdf')
        # (F2: its name, without .pdf, all picked in the field, focused; Esc calls the renaming off, not the bookshelf)
        card.click(); page.keyboard.press('F2'); field = shelf.get_by_role('textbox', name='이름 수정'); expect(field).to_be_focused(); expect(field).to_have_value('references')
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
            if boss.get(f'/api/pdfcat/files/{fid}').content.startswith(b'CCVAULT1'): break
            page.wait_for_timeout(200)
        locked = boss.get(f'/api/pdfcat/files/{fid}').content; assert locked.startswith(b'CCVAULT1') and b'%PDF' not in locked, locked[:16]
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
        again = boss.get(f'/api/pdfcat/files/{fid}').content; assert again != locked and again.startswith(b'CCVAULT1'), again[:16]
        # deleted from the server, from the document's menu: no password needed; the copy here stays, this browser's own
        ed.tab('논문.pdf').click(button='right'); page.get_by_role('menuitem', name='서버에서 삭제').click(); expect(page.locator('#shelf-sure')).to_contain_text('되돌릴 수 없습니다'); page.click('#shelf-delete-sure')
        for _ in range(50):
            if not files(): break
            page.wait_for_timeout(200)
        assert not files(), files(); expect(tabs.locator('[data-on-shelf]')).to_have_count(0); expect(ed.tab('논문.pdf')).to_be_visible()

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
        page.keyboard.press('Escape'); expect(account).to_have_text('계정')

        # connected again to boss (who has data), with a pipeline made here meanwhile: asked; imported, it's in boss's account
        page.evaluate("localStorage.setItem('pdfcat:workflows', JSON.stringify([{ id: 'p-own', name: '내 파이프라인', steps: [] }, { id: 'p-two', name: '두 번째', steps: [] }]))")
        # (the account's dialog closed first: a press while it's closing is swallowed)
        expect(page.locator('#account')).to_have_count(0); account.click(); page.wait_for_selector('#account-connect', state='visible'); page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
        page.fill('#server', SRV); page.click('button'); page.wait_for_url(lambda u: u.startswith(SRV), timeout=15_000)
        if page.get_by_text('다른 계정으로 로그인').count(): page.get_by_text('boss').first.click()
        else: page.wait_for_selector('#username', state='visible'); page.fill('#username', 'boss'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
        page.wait_for_url(lambda u: u.startswith(home.split('#')[0]) or u.startswith(f'{SRV}/connect?'), timeout=15_000)
        if page.url.startswith(SRV): page.wait_for_selector('#go', state='visible'); page.click('#go'); page.wait_for_url(lambda u: u.startswith(home.split('#')[0]), timeout=15_000)
        first = page.locator('#first-connect'); expect(first).to_contain_text('파이프라인 2개', timeout=15_000)
        expect(first.locator('input[value="import"]')).to_be_checked(); page.click('#first-connect label:has(input[value="import"])'); page.click('#choice-ok'); expect(first).to_have_count(0)  # (import, picked at first: recommended)
        for _ in range(50):
            if '두 번째' in state(): break
            page.wait_for_timeout(200)
        assert '두 번째' in state(), state()[:400]
        # (the hub's iframe and the server's pages ask for what a test hub and server haven't: their 404s, in the console, aren't pdfcat's)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]
finally:
    server.terminate(); server.wait(10); hub_srv.shutdown()
