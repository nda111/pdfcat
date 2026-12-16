"""The system's Back on a phone and a tablet: what's open or held is closed, the latest first and one at a time, with nothing made in it lost; only then
is pdfcat left. By the browser's own Back (an extension's tabs.goBack, which passes over steps added with no press in the page, as the button does).
Playwright's go_back passes over none, and its evaluate and locators count as a press: from the first Back of several to the last, the page is only read
through CDP, with no press. Build first (npm run build), then: uv run python tests/test_back.py"""
import pathlib, tempfile
from playwright.sync_api import expect
from editor import editor, file, make_pdf

PHONE = {'viewport': {'width': 360, 'height': 780}, 'device_scale_factor': 3, 'is_mobile': True, 'has_touch': True}
TABLET = {'viewport': {'width': 1180, 'height': 820}, 'is_mobile': True, 'has_touch': True}

# What's open or held now, in words
STATE = """(() => {
  if (location.pathname.includes('privacy')) return 'left'
  const n = (q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility()).length, out = []
  const picked = n('[data-page][aria-selected=true]'); if (picked) out.push('picked')
  if (n('[aria-label="워크스페이스만"]')) out.push('view')
  if (n('[aria-label="도구 끄기"]')) out.push('tool')
  if (n('[data-find]')) out.push('find')
  if (n('[data-writer]')) out.push('writing')
  if (n('[data-markup-bar] [aria-label="삭제"]')) out.push('mark')
  if (n('[data-drawer]')) out.push('drawer')
  if (n('[role=menu][data-state=open]')) out.push('menu')
  if (n('[role=dialog][data-state=open]')) out.push('dialog')
  return out.join('+') })()"""


class Phone:
    def __init__(self, ed):
        self.ed, self.ctx, self.page = ed, ed.ctx, ed.page
        self.worker = self.ctx.service_workers[0] if self.ctx.service_workers else self.ctx.wait_for_event('serviceworker')
        self.before = self.page.url.replace('/pdfcat/', '/pdfcat/privacy.html'); self.cdp = self.ctx.new_cdp_session(self.page)
        self.drawer = self.page.locator('[data-drawer]')
    def arrive(self):
        """From another page, as by a link there"""
        self.page.goto(self.before); self.page.evaluate("document.body.insertAdjacentHTML('afterbegin', '<a id=go href=\"./\" style=\"font-size:60px\">go</a>')"); self.page.locator('#go').tap()
        expect(self.page.locator('input[type=file]').first).to_be_attached(); self.page.wait_for_timeout(700)
    def state(self): return self.cdp.send('Runtime.evaluate', {'expression': STATE, 'userGesture': False, 'returnByValue': True})['result'].get('value')
    def backs(self, *want):
        """As it is now, then after each Back"""
        self.page.wait_for_timeout(500); got = [self.state()]
        while len(got) < len(want) and got[-1] != 'left':
            self.worker.evaluate('async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.goBack(tab.id).catch(() => {}) }'); self.page.wait_for_timeout(900); got.append(self.state())
        print(' > '.join(x or 'nothing' for x in got), flush=True); assert got == list(want), (got, want)
        # (left for a page that doesn't fade between pages, the browser says it dropped its fade: nothing of pdfcat's)
        self.ed.problems[:] = [x for x in self.ed.problems if 'ViewTransition opt-in disabled' not in x]
    def menu(self): self.page.get_by_role('button', name='메뉴', exact=True).tap(); expect(self.drawer).to_have_count(1); self.page.wait_for_timeout(400)
    def tool(self, name):
        self.menu(); self.drawer.get_by_role('tab', name='도구').tap(); self.drawer.get_by_role('button', name=name, exact=True).tap()
        expect(self.drawer).to_have_count(0); self.page.wait_for_timeout(500)


with tempfile.TemporaryDirectory() as ext:
    (pathlib.Path(ext) / 'manifest.json').write_text('{"manifest_version": 3, "name": "Back", "version": "1", "background": {"service_worker": "w.js"}}'); (pathlib.Path(ext) / 'w.js').write_text('')
    args = [f'--disable-extensions-except={ext}', f'--load-extension={ext}']

    with editor(PHONE, args) as ed:
        p = Phone(ed); page = ed.page; pages = page.locator('[data-page]'); view = page.locator('[data-preview]:visible'); grid = page.get_by_role('button', name='페이지 보기만', exact=True)
        p.arrive(); ed.picker.set_input_files([file('책.pdf', make_pdf(6))]); expect(pages).to_have_count(6); page.wait_for_timeout(600)

        # pages picked, the page view gone to from there, the drawer over it: one by one, then away; and all of it there the next time
        pages.nth(1).tap(); grid.tap(); expect(view.first).to_be_visible(); page.wait_for_timeout(400); p.menu()
        p.backs('picked+view+drawer', 'picked+view', 'picked', '', 'left'); p.arrive(); expect(pages).to_have_count(6)

        # Android's own Back, swiped in from the side: the finger's first moves reach the page before the system takes it. It opens no drawer, and Back leaves
        pages.nth(1).tap(); pages.nth(1).tap(); page.wait_for_timeout(300)
        for kind, x in (('touchStart', 6), ('touchMove', 40), ('touchMove', 110), ('touchMove', 200), ('touchCancel', None)):
            p.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if x is None else [{'x': x, 'y': 400}]}); page.wait_for_timeout(16)
        p.backs('', 'left'); p.arrive(); expect(pages).to_have_count(6)

        # a dialog over pages picked
        pages.nth(1).tap(); p.menu(); p.drawer.get_by_role('tab', name='도구').tap(); p.drawer.get_by_role('button', name='내보내기').first.tap(); expect(page.locator('[role=dialog][data-state=open]')).to_be_visible()
        p.backs('picked+dialog', 'picked', '', 'left'); p.arrive(); expect(pages).to_have_count(6)

        # a tool with something changed in it: it's put away, and what was changed is done, not lost
        p.tool('페이지 번호'); page.get_by_role('spinbutton').first.fill('5')
        p.backs('tool', ''); expect(page.get_by_text('적용했습니다: 페이지 번호')).to_be_visible()

        # the markup: what's being written or drawn is kept, what's picked is let go of, then the tool is put away
        p.tool('마크업'); box = view.first.bounding_box(); take = lambda name: page.get_by_role('radio', name=name, exact=True).tap(); writer = page.locator('[data-writer] textarea')
        text, note = [page.locator(f'[data-page] [data-markup={k}]') for k in ('text', 'note')]
        take('글상자'); page.touchscreen.tap(box['x'] + 60, box['y'] + 150); expect(writer).to_be_visible(); page.keyboard.type('쓰던 글')
        p.backs('tool+writing', 'tool+mark', 'tool', '', 'left'); p.arrive(); expect(text).to_have_count(1)
        p.tool('마크업'); take('메모'); page.touchscreen.tap(box['x'] + 200, box['y'] + 60); expect(writer).to_be_visible(); page.keyboard.type('쓰던 메모')
        p.backs('tool+writing', 'tool+mark', 'tool', '', 'left'); p.arrive(); expect(note).to_have_count(1)
        page.evaluate("localStorage.setItem('pdfcat:markup-line', 'bent')"); p.arrive(); p.tool('마크업'); take('꺾은선'); were = page.locator('[data-page] [data-mark]').count()
        for x, y in ((60, 300), (140, 330), (200, 290)): page.touchscreen.tap(box['x'] + x, box['y'] + y); page.wait_for_timeout(400)
        p.backs('tool', 'tool+mark', 'tool', '', 'left'); p.arrive(); expect(page.locator('[data-page] [data-mark]')).to_have_count(were + 1)

    # A tablet on its side: the documents' list beside the pages holds nothing (what's shown in it is always picked there)
    with editor(TABLET, args) as ed:
        p = Phone(ed); page = ed.page; pages = page.locator('[data-page]')
        p.arrive(); ed.picker.set_input_files([file('책.pdf', make_pdf(6)), file('둘.pdf', make_pdf(2))]); expect(page.locator('[data-tab]')).to_have_count(2); page.wait_for_timeout(700)
        pages.nth(1).tap(); page.wait_for_timeout(300); page.keyboard.press('Control+f'); expect(page.locator('[data-find]')).to_be_visible(); base = p.state()
        print(base); p.backs(base, base.replace('+find', ''), base.replace('+find', '').replace('picked', '').strip('+'), 'left')
