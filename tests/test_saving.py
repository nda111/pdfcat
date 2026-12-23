"""Where Save puts a document (the user's 90), with a CSW Studio server that has the storage (My files: dbcat's):
- one not in dbcat: Save and Ctrl+S download it at once, or write to the file of this computer it was saved to; the arrow at the button's
  end has dbcat, which is its place from then on; by a finger it opens as it's let go of
- one of dbcat's: Save and Ctrl+S write to that same file, told each time; by the arrow the same, and a download, which only copies it
- several, some of dbcat's and some not; the question as one is closed; the server not reached
- the page just loaded and the server slow: Save waits for it, and puts a file of dbcat's in its place; never come, it's downloaded, said so,
  and still not saved
- a phone: no arrow, the button held instead
Build first (npm run build), then: uv run python tests/test_saving.py [folder for screenshots]"""
import functools, http.server, json, os, pathlib, re, socket, subprocess, tempfile, threading, time
import httpx
from playwright.sync_api import expect
from editor import editor, file, make_pdf, ROOT

def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0)); return s.getsockname()[1]

SERVER, HUB_PORT, PASSWORD = free(), free(), 'correct horse'
SRV, HUB = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}'
PHONE = {'viewport': {'width': 360, 'height': 780}, 'device_scale_factor': 3, 'is_mobile': True, 'has_touch': True}
hub_out = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-hub-'))
subprocess.run(['node', 'node_modules/@corecat/client/test-hub/build.mjs', '--app', 'pdfcat', '--out', str(hub_out)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL, env={**os.environ, 'PATH': f"{ROOT / '.venv/bin'}:{os.environ['PATH']}"})
(hub_out / '_corecat').mkdir(); (hub_out / '_corecat/site.json').write_text('{}')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
hub_srv = http.server.ThreadingHTTPServer(('127.0.0.1', HUB_PORT), functools.partial(Quiet, directory=str(hub_out)))
threading.Thread(target=hub_srv.serve_forever, daemon=True).start()
data = tempfile.mkdtemp(prefix='pdfcat-srv-')
SERVE = f"""
from corecat import config as C
from corecat.server import create_app
import corecat.core, pdfcat_server.plugin as pdfcat, uvicorn
corecat.core.API_PER_MINUTE = 5000
import asyncio, pathlib
served = create_app(C.load({data!r}, port={SERVER}, hub_origins={HUB!r}), apps=[pdfcat.app])
async def app(scope, receive, send):  # (as slow to answer as the test says)
    slow = pathlib.Path({data!r}, 'slow')
    if scope['type'] == 'http' and slow.exists(): await asyncio.sleep(float(slow.read_text()))
    await served(scope, receive, send)
uvicorn.run(app, host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})


def sign_in(page, home):
    page.locator('#btn-account').click(); page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
    page.fill('#server', SRV); page.click('button'); page.wait_for_url(lambda u: u.startswith(f'{SRV}/login')); page.wait_for_selector('#username', state='visible')
    page.fill('#username', 'boss'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
    page.wait_for_url(lambda u: u.startswith(f'{SRV}/connect?')); page.wait_for_selector('#go', state='visible'); page.click('#go')
    page.wait_for_url(lambda u: u.startswith(home), timeout=15_000); page.wait_for_load_state('load')

def wears(button, what):
    """Save's icon: 'dbcat' (its logo, in the colour of the button's words) or 'disk'; the other's gone, and both are in the same place"""
    disk, logo = button.locator('svg').nth(0), button.locator('svg').nth(1)
    expect(logo).to_have_css('opacity', '1' if what == 'dbcat' else '0'); expect(disk).to_have_css('opacity', '0' if what == 'dbcat' else '1')
    # (measured in one go: the button may still be gliding in)
    assert button.evaluate("b => { const [p, q] = [...b.querySelectorAll('svg')].map(e => e.getBoundingClientRect()); return Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.width - q.width) + Math.abs(p.height - q.height) < .01 }")
    assert logo.locator('path').evaluate("(e, b) => getComputedStyle(e).fill === getComputedStyle(b).color", button.element_handle())


try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    boss = httpx.Client(base_url=SRV); boss.post('/api/core/setup', json={'username': 'boss', 'password': PASSWORD}).raise_for_status()
    top = next(x['root']['id'] for x in boss.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    def there():
        at = top
        for f in ('AppData', 'pdfcat'):
            at = next((n['id'] for n in boss.get(f'/api/pdfcat/store?folder={at}').json()['nodes'] if n['name'] == f), None)
            if not at: return {}
        return {n['name']: n['id'] for n in boss.get(f'/api/pdfcat/store?folder={at}').json()['nodes']}
    content = lambda name: boss.get(f'/api/pdfcat/store/{there()[name]}/content').content

    with editor() as ed:
        page, ctx, picker, shot = ed.use('page ctx picker shot')
        def until(what, why):
            for _ in range(75):
                if what(): return
                page.wait_for_timeout(200)
            raise AssertionError(why)
        def turn():
            first = page.locator('[data-page]').first
            if first.get_attribute('aria-selected') != 'true': first.click()
            page.keyboard.press(']'); page.wait_for_timeout(300)
        save, more, menu, ask = page.get_by_role('button', name='저장', exact=True), page.get_by_role('button', name='다른 저장 방법'), page.get_by_role('menu'), page.locator('#drive-pick')
        items = lambda: [i.strip() for i in menu.get_by_role('menuitem').all_text_contents()]
        unsaved = page.get_by_role('img', name='저장 안 됨')
        downloads = []; page.on('download', lambda d: downloads.append(d.suggested_filename))

        # no server: as ever, a download at once, and nothing to choose
        picker.set_input_files([file('먼저.pdf', make_pdf(1))]); expect(save).to_be_visible(); expect(more).to_have_count(0); wears(save, 'disk'); turn(); ed.save(); assert downloads.pop() == '먼저.pdf'
        page.keyboard.press('Escape'); ed.tab('먼저.pdf').click(button='right'); page.get_by_role('menuitem', name='닫기 D').click(); page.wait_for_timeout(500)
        home = page.url.split('#')[0]; ctx.add_init_script(f"localStorage.setItem('pdfcat:hub', {json.dumps(HUB)})"); page.reload(); sign_in(page, home); expect(page.locator('#btn-account')).to_have_attribute('aria-label', 'boss', timeout=15_000); page.wait_for_timeout(1000)

        # (the row that opens files: this computer's, and dbcat's at its right end, in one line; by its key too)
        picker.set_input_files([file('먼저.pdf', make_pdf(1))]); side = page.get_by_role('complementary', name='문서', exact=True); own, theirs = side.get_by_role('button', name='파일 열기'), side.get_by_role('button', name='dbcat에서 열기'); drive = page.locator('#drive'); expect(theirs).to_be_visible(); page.wait_for_timeout(1000)
        a, b = own.bounding_box(), theirs.bounding_box(); assert a['y'] == b['y'] and a['height'] == b['height'] and abs(a['x'] + a['width'] - b['x']) < 1 and side.get_by_text('dbcat', exact=True).count() == 1, (a, b)
        with page.expect_file_chooser(): own.click()
        for press in (theirs.click, lambda: page.keyboard.press('Control+Shift+o')): press(); expect(drive).to_be_visible(); page.wait_for_timeout(300); page.keyboard.press('Escape'); expect(drive).to_have_count(0)
        shot(page, 'open-row'); ed.tab('먼저.pdf').click(button='right'); page.get_by_role('menuitem', name='닫기 D').click(); page.wait_for_timeout(500)

        # not in dbcat: downloaded at once, by the button and by Ctrl+S, no menu; the arrow has both
        told = lambda name: expect(page.get_by_text(f'dbcat에 저장했습니다: {name}').first).to_be_visible(timeout=15_000)
        picker.set_input_files([file('하나.pdf', make_pdf(2))]); expect(more).to_be_visible(); page.wait_for_timeout(600)
        # (one button: the arrow's part is inside it, at its right end, as high as it)
        a, b = save.bounding_box(), more.bounding_box(); assert b['width'] >= 24 and b['height'] == a['height'] and abs(a['x'] + a['width'] - b['x'] - b['width']) < .6 and b['x'] > a['x'] + a['width'] / 2, (a, b)
        for press in (save.click, lambda: page.keyboard.press('Control+s')):
            turn(); expect(unsaved).to_have_count(1)
            with page.expect_download(): press()
            expect(unsaved).to_have_count(0); expect(menu).to_have_count(0)
        wears(save, 'disk'); wide = save.bounding_box()['width']
        assert downloads == ['하나.pdf'] * 2 and not there(), (downloads, there()); downloads.clear()
        turn(); more.click(); assert items() == ['dbcat에 저장…', '내려받기'], items(); page.wait_for_timeout(400); m = menu.bounding_box(); assert abs(m['x'] + m['width'] - a['x'] - a['width']) < 2, (m, a); shot(page, 'save-menu'); page.keyboard.press('Escape'); expect(menu).to_have_count(0)
        # the arrow by a finger, on a screen with both: the menu as it's let go of, not as it goes down, and it stays; tapped again, closed. Held or moved, nothing. By a pen too;
        # a mouse has it as it goes down. None of them saves
        cdp = ctx.new_cdp_session(page); box = more.bounding_box(); x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        def finger(kind, *at): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': p, 'y': q, 'id': 1} for p, q in at]})
        def pen(kind): cdp.send('Input.dispatchMouseEvent', {'type': kind, 'x': x, 'y': y, 'button': 'left', 'clickCount': 1, 'pointerType': 'pen'})
        for down, up in ((lambda: finger('touchStart', (x, y)), lambda: finger('touchEnd')), (lambda: pen('mousePressed'), lambda: pen('mouseReleased'))):
            down(); page.wait_for_timeout(120); assert menu.count() == 0; up(); expect(menu).to_be_visible(); page.wait_for_timeout(500); expect(menu).to_be_visible()
            down(); page.wait_for_timeout(60); up(); expect(menu).to_have_count(0); page.wait_for_timeout(500); expect(menu).to_have_count(0)
        finger('touchStart', (x, y)); page.wait_for_timeout(600); assert menu.count() == 0; finger('touchEnd'); page.wait_for_timeout(500); expect(menu).to_have_count(0)
        finger('touchStart', (x, y)); finger('touchMove', (x - 8, y + 14)); page.wait_for_timeout(50); finger('touchEnd'); page.wait_for_timeout(500); expect(menu).to_have_count(0)
        more.hover(); page.mouse.down(); expect(menu).to_be_visible(); page.mouse.up(); page.wait_for_timeout(400); expect(menu).to_be_visible(); page.keyboard.press('Escape'); expect(menu).to_have_count(0)
        more.focus(); page.keyboard.press('Enter'); expect(menu).to_be_visible(); page.keyboard.press('Escape'); expect(menu).to_have_count(0); assert not downloads and not there(); expect(unsaved).to_have_count(1)
        # by the keys alone: Alt+Down on Save, the first there, where (its name there already), saved; Ctrl+S over the menu isn't the browser's
        save.focus(); page.keyboard.press('Alt+ArrowDown'); expect(menu.get_by_role('menuitem').first).to_be_focused(); page.keyboard.press('Control+s'); expect(menu).to_be_visible()
        page.keyboard.press('Enter'); name = page.locator('#drive-pick-name'); expect(name).to_have_value('하나.pdf'); expect(name).to_be_focused(); expect(page.locator('#drive-pick-ok')).to_be_enabled(); page.wait_for_timeout(500); page.keyboard.press('Enter')
        expect(ask).to_have_count(0); told('하나.pdf'); assert list(there()) == ['하나.pdf'], there(); expect(unsaved).to_have_count(0); assert not downloads
        wears(save, 'dbcat'); assert save.bounding_box()['width'] == wide; page.mouse.move(5, 790); shot(page, 'save-icon'); page.emulate_media(color_scheme='dark'); wears(save, 'dbcat'); shot(page, 'save-icon-dark'); page.emulate_media(color_scheme='light')
        # its place from then on: that same file, by the button, the keys and the arrow, told each time
        def by_menu(): more.click(); assert items() == ['dbcat에 저장', '내려받기'], items(); menu.get_by_role('menuitem', name='dbcat에 저장').click()
        for press in (save.click, lambda: page.keyboard.press('Control+s'), by_menu):
            page.mouse.move(5, 790); expect(page.get_by_text('dbcat에 저장했습니다')).to_have_count(0, timeout=20_000); page.wait_for_timeout(300)
            was = content('하나.pdf'); turn(); expect(unsaved).to_have_count(1); press(); told('하나.pdf'); assert content('하나.pdf') != was; expect(ask).to_have_count(0); expect(unsaved).to_have_count(0)
        assert not downloads and list(there()) == ['하나.pdf'], there()
        # which folder it goes to is said before it's pressed
        page.mouse.move(5, 790); page.wait_for_timeout(300); save.hover(); expect(page.get_by_text('dbcat에 저장: pdfcat')).to_be_visible(); page.mouse.move(5, 790); page.wait_for_timeout(500)
        # downloaded by the arrow: a copy; its changes are still to be saved in dbcat
        turn(); turn(); expect(unsaved).to_have_count(1); was = content('하나.pdf'); more.click(); shot(page, 'save-split')
        with page.expect_download() as d: menu.get_by_role('menuitem', name='내려받기').click()
        assert d.value.suggested_filename == '하나.pdf'; page.wait_for_timeout(500); expect(unsaved).to_have_count(1); assert content('하나.pdf') == was
        page.keyboard.press('Control+s'); until(lambda: content('하나.pdf') != was, 'not saved'); downloads.clear()

        # several: each where it goes; or all into dbcat (asked where for the one that isn't there; called off, nothing's saved)
        picker.set_input_files([file('둘.pdf', make_pdf(2))]); expect(ed.tab('둘.pdf')).to_be_visible(); page.wait_for_timeout(600)
        ed.tab('하나.pdf').click(); page.wait_for_timeout(800); turn(); ed.tab('둘.pdf').click(modifiers=['Control']); page.wait_for_timeout(500); both = page.get_by_role('button', name='2개 저장'); wears(both, 'disk'); was = content('하나.pdf')
        with page.expect_download() as d: both.click()
        assert d.value.suggested_filename == '둘.pdf'; until(lambda: content('하나.pdf') != was, 'not back in its place'); assert list(there()) == ['하나.pdf']
        page.wait_for_timeout(500); page.locator('[data-page]').first.click(); turn(); expect(unsaved).to_have_count(1); was = content('하나.pdf')
        more.click(); menu.get_by_role('menuitem', name='dbcat에 저장…').click(); expect(name).to_have_value('둘.pdf'); page.keyboard.press('Escape'); expect(ask).to_have_count(0); page.wait_for_timeout(500); assert content('하나.pdf') == was and len(there()) == 1
        more.click(); menu.get_by_role('menuitem', name='dbcat에 저장…').click(); page.click('#drive-pick-ok'); until(lambda: '둘.pdf' in there() and content('하나.pdf') != was, 'both not saved'); assert len(there()) == 2, there(); expect(unsaved).to_have_count(0); wears(both, 'dbcat')

        # a file of this computer's, once it's saved there: written again without asking; and dbcat its place, once it's saved to that
        page.evaluate("""async () => { const dir = await navigator.storage.getDirectory(); window.asked = 0; window.showSaveFilePicker = async o => { window.asked++; return dir.getFileHandle(o.suggestedName, { create: true }) }
            window.sizeOf = async n => { const f = await (await dir.getFileHandle(n)).getFile(); return `${f.size} ${f.lastModified}` } }""")
        picker.set_input_files([file('셋.pdf', make_pdf(2))]); expect(ed.tab('셋.pdf')).to_be_visible(); page.wait_for_timeout(800); turn()
        page.keyboard.press('Control+s'); expect(unsaved).to_have_count(0); assert page.evaluate('asked') == 1
        was = page.evaluate("sizeOf('셋.pdf')"); turn(); expect(unsaved).to_have_count(1); page.keyboard.press('Control+s'); until(lambda: page.evaluate("sizeOf('셋.pdf')") != was, 'not written again'); expect(unsaved).to_have_count(0); assert page.evaluate('asked') == 1 and '셋.pdf' not in there(); wears(save, 'disk')
        more.click(); assert items() == ['dbcat에 저장…', '내려받기'], items(); menu.get_by_role('menuitem', name='dbcat에 저장…').click(); page.click('#drive-pick-ok'); told('셋.pdf')
        page.wait_for_timeout(500); was, on_disk = content('셋.pdf'), page.evaluate("sizeOf('셋.pdf')"); turn(); page.keyboard.press('Control+s'); until(lambda: content('셋.pdf') != was, 'dbcat is not its place'); assert page.evaluate("sizeOf('셋.pdf')") == on_disk and page.evaluate('asked') == 1
        # renamed in the window on dbcat while it's open here: its tab too, and Save goes to that same file. In the trash: Save asks, nothing's said to be saved
        def pick(name): page.keyboard.press('Control+Shift+o'); expect(drive).to_be_visible(); row = drive.locator('[data-drive-place=here] [data-list] [data-key]:not([data-leaving])').filter(has_text=name); expect(row).to_be_visible(timeout=15_000); page.wait_for_timeout(500); row.click()
        nid = there()['셋.pdf']; pick('셋.pdf'); page.keyboard.press('F2'); page.wait_for_timeout(300); page.keyboard.press('Control+a'); page.keyboard.type('새 이름.pdf'); page.keyboard.press('Enter'); until(lambda: there().get('새 이름.pdf') == nid, 'not renamed'); shot(page, 'drive-window')
        page.keyboard.press('Escape'); expect(drive).to_have_count(0); expect(ed.tab('새 이름.pdf')).to_be_visible(); was = content('새 이름.pdf'); page.wait_for_timeout(500); turn(); page.keyboard.press('Control+s'); until(lambda: content('새 이름.pdf') != was, 'not saved to the renamed one'); assert there().get('새 이름.pdf') == nid and '셋.pdf' not in there()
        pick('새 이름.pdf'); page.keyboard.press('Delete'); until(lambda: '새 이름.pdf' not in there(), 'not in the trash'); page.keyboard.press('Escape'); expect(drive).to_have_count(0)
        page.wait_for_timeout(500); expect(page.get_by_text('dbcat에 저장했습니다')).to_have_count(0, timeout=20_000); turn(); expect(unsaved).to_have_count(1); page.keyboard.press('Control+s'); gone = page.locator('#drive-clash'); expect(gone).to_contain_text('dbcat에 없습니다'); expect(page.get_by_text('dbcat에 저장했습니다')).to_have_count(0); page.keyboard.press('Escape'); expect(gone).to_have_count(0); expect(unsaved).to_have_count(1)
        boss.post(f'/api/pdfcat/store/{nid}/by-hand', json={'do': 'restore'}).raise_for_status(); page.keyboard.press('Control+s'); told('새 이름.pdf'); expect(unsaved).to_have_count(0)
        # the document's own menu: the same, and a copy of one that's in dbcat
        ed.tab('새 이름.pdf').click(button='right'); menu.get_by_role('menuitem', name='다른 방법으로 저장', exact=True).click(); expect(menu.get_by_role('menuitem', name='dbcat에 사본 저장…')).to_be_visible(); expect(menu.get_by_role('menuitem', name='내려받기')).to_be_visible(); expect(menu.get_by_role('menuitem', name='dbcat에 저장…')).to_have_count(0); shot(page, 'save-own-menu'); [(page.keyboard.press('Escape'), page.wait_for_timeout(300)) for _ in range(3) if page.get_by_role('menu').count()]; expect(menu).to_have_count(0)
        page.evaluate('() => { delete window.showSaveFilePicker }')

        # closed with changes: Save as the button does, and dbcat beside it; called off in the popup, the question's there still
        picker.set_input_files([file('넷.pdf', make_pdf(2))]); expect(ed.tab('넷.pdf')).to_be_visible(); page.wait_for_timeout(800)
        turn(); ed.tab('넷.pdf').click(button='right'); page.get_by_role('menuitem', name='닫기 D').click(); q = page.get_by_role('dialog', name='넷.pdf'); expect(q.get_by_role('button', name='저장', exact=True)).to_be_visible(); page.wait_for_timeout(400); shot(page, 'save-closing')
        q.get_by_role('button', name='dbcat에 저장…').click(); expect(ask).to_be_visible(); page.wait_for_timeout(400); page.keyboard.press('Escape'); expect(ask).to_have_count(0); expect(q).to_be_visible()
        q.get_by_role('button', name='dbcat에 저장…').click(); page.click('#drive-pick-ok'); until(lambda: '넷.pdf' in there(), 'not saved as it was closed'); expect(ed.tab('넷.pdf')).to_have_count(0)

        # the server not reached: told, the changes still there, and Download does it
        picker.set_input_files([file('다섯.pdf', make_pdf(2))]); expect(ed.tab('다섯.pdf')).to_be_visible(); page.wait_for_timeout(600); ed.tab('하나.pdf').click(); page.wait_for_timeout(800); turn(); expect(unsaved).to_have_count(1); was = content('하나.pdf')
        away = re.compile(r'/api/pdfcat/store'); ctx.route(away, lambda r: r.abort()); page.keyboard.press('Control+s'); expect(page.get_by_text('저장하지 못했습니다').first).to_be_visible(timeout=30_000); expect(unsaved).to_have_count(1)
        more.click()
        with page.expect_download(): menu.get_by_role('menuitem', name='내려받기').click()
        expect(unsaved).to_have_count(1); ctx.unroute(away); page.keyboard.press('Control+s'); until(lambda: content('하나.pdf') != was, 'not saved once the server was back')

        # the page just loaded, the server slow: a file of dbcat's isn't taken for one of this computer's. Save (pressed twice: once) waits, shown
        # on the button, and it's saved in its place, with what was changed meanwhile; by the question as it's closed too; one of this computer's
        # beside it is downloaded at once. The server not come in all that time: it's downloaded, told by its name, and still to be saved
        slow = pathlib.Path(data, 'slow'); circle = save.locator('[data-spinner]')
        def load(secs, name='하나.pdf'):
            ed.tab(name).click(); page.wait_for_timeout(800); turn(); expect(unsaved).to_have_count(1); page.wait_for_timeout(1200); was = content(name) if name in there() else None
            slow.write_text(str(secs)); page.reload(wait_until='commit'); expect(page.locator('[data-page]').first).to_be_visible(timeout=20_000); page.wait_for_timeout(500); downloads.clear(); return was
        was = load(5); page.keyboard.press('Control+s'); page.keyboard.press('Control+s'); expect(save).to_be_disabled(); expect(circle).to_have_css('opacity', '1'); expect(save.locator('svg').nth(1)).to_have_css('opacity', '0'); shot(page, 'save-waiting')
        turn(); slow.unlink(); told('하나.pdf'); assert content('하나.pdf') != was and not downloads, downloads; expect(unsaved).to_have_count(0); wears(save, 'dbcat'); expect(circle).to_have_count(0)
        was = load(5); ed.tab('하나.pdf').click(button='right'); page.get_by_role('menuitem', name='목록에서 빼기').click(); q = page.get_by_role('dialog', name='하나.pdf'); q.get_by_role('button', name='저장', exact=True).click(); expect(q.locator('[data-spinner]')).to_be_visible(); slow.unlink()
        expect(q).to_have_count(0, timeout=15_000); expect(ed.tab('하나.pdf')).to_have_count(0); assert content('하나.pdf') != was and not downloads, downloads
        picker.set_input_files([file('여섯.pdf', make_pdf(2))]); expect(ed.tab('여섯.pdf')).to_be_visible(); page.wait_for_timeout(600); ed.tab('둘.pdf').click(modifiers=['Control']); page.wait_for_timeout(800); page.locator('[data-page]').first.click(); turn(); page.locator('[data-page]').nth(2).click(); page.keyboard.press(']'); expect(unsaved).to_have_count(2); page.wait_for_timeout(1500); was = content('둘.pdf')
        slow.write_text('30'); page.reload(wait_until='commit'); expect(page.locator('[data-page]').first).to_be_visible(timeout=20_000); page.wait_for_timeout(500); downloads.clear(); page.keyboard.press('Control+s')
        until(lambda: downloads == ['여섯.pdf'], 'the one of this computer waits too'); expect(unsaved).to_have_count(1); yet = page.get_by_text('아직 dbcat에 저장하지 못했습니다: 둘.pdf'); expect(yet).to_be_visible(timeout=20_000); shot(page, 'save-not-yet'); assert downloads == ['여섯.pdf', '둘.pdf'], downloads; expect(unsaved).to_have_count(1)
        slow.unlink(); page.reload(); expect(page.locator('#btn-account')).to_have_attribute('aria-label', 'boss', timeout=20_000); page.wait_for_timeout(1000); assert content('둘.pdf') == was; page.keyboard.press('Control+s'); until(lambda: content('둘.pdf') != was, 'not saved once the server was back'); expect(unsaved).to_have_count(0)
        ed.problems[:] = [m for m in ed.problems if not re.search('ERR_FAILED|status of 404|the server could not be reached', m)]

    # a phone: no arrow; a tap saves, and the button held opens the menu, by touches as a touch screen gives them
    with editor(PHONE) as ed:
        page, ctx, picker, shot = ed.use('page ctx picker shot')
        ctx.add_init_script("window.buzzed = 0; navigator.vibrate = () => { window.buzzed++; return true }; window.menus = 0; addEventListener('contextmenu', e => { if (!e.defaultPrevented) window.menus++ })")
        # (connected from the menu there: its drawer)
        home = page.url.split('#')[0]; ctx.add_init_script(f"localStorage.setItem('pdfcat:hub', {json.dumps(HUB)})"); page.reload(); page.get_by_role('button', name='메뉴', exact=True).click(); page.wait_for_timeout(600)
        sign_in(page, home); page.wait_for_timeout(1200)
        picker.set_input_files([file('폰.pdf', make_pdf(2))]); expect(page.locator('[data-page]')).to_have_count(2); page.wait_for_timeout(1500)
        save, menu = page.get_by_role('button', name='저장', exact=True), page.get_by_role('menu'); downloads = []; page.on('download', lambda d: downloads.append(d.suggested_filename))
        expect(page.get_by_role('button', name='다른 저장 방법')).to_have_count(0); box = save.bounding_box(); assert box['x'] >= 0 and box['x'] + box['width'] <= 360, box
        cdp = ctx.new_cdp_session(page); x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        def touch(kind, *at): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': a, 'y': b, 'id': 1} for a, b in at]})
        wears(save, 'disk'); wide = box['width']
        with page.expect_download(): save.tap()
        page.wait_for_timeout(500); assert len(downloads) == 1; expect(menu).to_have_count(0)
        # held: the menu while the finger's still down; lifted, or taken by the system, nothing's saved nor picked; Back closes it
        for n, end in enumerate(('touchEnd', 'touchCancel')):
            touch('touchStart', (x, y)); page.wait_for_timeout(300); expect(menu).to_have_count(0); page.wait_for_timeout(400); expect(menu).to_be_visible(); assert page.evaluate('buzzed') == n + 1
            touch(end); page.wait_for_timeout(900); expect(menu).to_be_visible(); assert len(downloads) == 1 and page.evaluate('menus') == 0; expect(page.locator('#drive-pick')).to_have_count(0)
            m = menu.bounding_box(); assert m['x'] >= 0 and m['x'] + m['width'] <= 360 and m['y'] >= box['y'] + box['height'], m
            if not n: shot(page, 'save-phone-menu')
            page.go_back(); expect(menu).to_have_count(0); page.wait_for_timeout(300); assert page.locator('[data-page]').count() == 2
        # moved away before that: nothing
        touch('touchStart', (x, y)); page.wait_for_timeout(100); touch('touchMove', (x - 30, y + 40)); page.wait_for_timeout(600); expect(menu).to_have_count(0); touch('touchEnd'); page.wait_for_timeout(500); expect(menu).to_have_count(0); assert len(downloads) == 1
        # what's in the menu, tapped right after: that's a press of its own. Saved to its place from then on, told each time (nothing else does there)
        touch('touchStart', (x, y)); page.wait_for_timeout(650); touch('touchEnd'); menu.get_by_role('menuitem', name='dbcat에 저장…').tap(); page.locator('#drive-pick-ok').tap(); told = page.get_by_text('dbcat에 저장했습니다: 폰.pdf')
        expect(told).to_be_visible(timeout=15_000); assert '폰.pdf' in there(); wears(save, 'dbcat'); assert save.bounding_box()['width'] == wide; expect(told).to_have_count(0, timeout=20_000); save.tap(); expect(told).to_be_visible(timeout=15_000); shot(page, 'save-phone-told'); assert len(downloads) == 1
        # (and a tap right after a hold's window is a tap: once the finger's lifted, nothing more is kept from it)
        for _ in range(2): expect(told).to_have_count(0, timeout=20_000); save.tap(); expect(told).to_be_visible(timeout=15_000)
        # the row that opens files, in the drawer: dbcat's part as big as a finger
        page.get_by_role('button', name='메뉴', exact=True).tap(); drawer = page.locator('[data-drawer]'); drawer.get_by_role('tab', name='문서').tap(); theirs = drawer.get_by_role('button', name='dbcat에서 열기'); page.wait_for_timeout(700); b = theirs.bounding_box()
        assert b['height'] >= 44 and b['width'] >= 44 and b['x'] + b['width'] <= 360, b; shot(page, 'open-row-phone'); theirs.tap(); expect(page.locator('#drive')).to_be_visible(); page.wait_for_timeout(800); page.go_back(); expect(page.locator('#drive')).to_have_count(0)
        ed.problems[:] = [m for m in ed.problems if 'status of 404' not in m]
finally:
    server.terminate(); server.wait(10); hub_srv.shutdown()
