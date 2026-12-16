"""On a phone (a Galaxy S25's screen, both ways round) and a tablet: the panels as a drawer over the pages, the pages as wide as the screen,
fingers that pinch, scroll, draw and drag. Build first (npm run build), then: uv run python tests/test_mobile.py [folder for screenshots]"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

PHONE = {'viewport': {'width': 360, 'height': 780}, 'device_scale_factor': 3, 'is_mobile': True, 'has_touch': True}
TABLET = {'viewport': {'width': 1180, 'height': 820}, 'is_mobile': True, 'has_touch': True}


class Fingers:
    """Touches as a touch screen gives them (Playwright's own only tap)"""
    def __init__(self, ctx, pg): self.pg, self.cdp = pg, ctx.new_cdp_session(pg)
    def send(self, kind, points): self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(points)]})
    def drag(self, paths, hold=0, steps=12):
        """Each finger from the first of its points to the last, together; `hold`: ms still first"""
        self.send('touchStart', [p[0] for p in paths]); self.pg.wait_for_timeout(hold or 30)
        for k in range(1, steps + 1):
            self.send('touchMove', [(a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps) for a, b in paths]); self.pg.wait_for_timeout(16)
        self.send('touchEnd', []); self.pg.wait_for_timeout(300)
    def hold(self, x, y, ms=600): self.send('touchStart', [(x, y)]); self.pg.wait_for_timeout(ms); self.send('touchEnd', []); self.pg.wait_for_timeout(300)


def middle(box): return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


# A phone: the editor's there, but its tools and documents lie over it when asked for; no extension is offered
with editor(PHONE) as ed:
    page, ctx, picker, shot = ed.use('page ctx picker shot'); home = page.url.split('#')[0]
    menu = page.get_by_role('button', name='메뉴', exact=True); expect(menu).to_be_visible(); expect(page.get_by_role('complementary', name='도구')).not_to_be_in_viewport()
    picker.set_input_files([file('책.pdf', make_pdf(6))]); expect(page.locator('[data-page]')).to_have_count(6)
    expect(page.get_by_text('큰 화면에서 쓰기 편해요')).to_be_visible(); expect(page.get_by_role('complementary', name='문서', exact=True)).to_have_count(0)
    # (how many pages in a row, chosen, not a zoom; pinched, it's as many as is nearest)
    row = page.get_by_role('radiogroup', name='한 줄에'); expect(row).to_be_visible(); pages = page.locator('[data-page]')
    across = lambda: len({round(b['y']) for b in [pages.nth(i).bounding_box() for i in range(3)]})
    row.get_by_role('radio', name='3').click(); page.wait_for_timeout(600); assert across() == 1; expect(row.get_by_role('radio', name='3')).to_have_attribute('aria-checked', 'true')
    row.get_by_role('radio', name='1').click(); page.wait_for_timeout(600); assert across() == 3; assert pages.first.bounding_box()['width'] > 250
    Fingers(ctx, page).drag([[(150, 400), (175, 400)], [(210, 400), (185, 400)]]); page.wait_for_timeout(700); assert row.get_by_role('radio', checked=True).text_content() in ('2', '3')
    row.get_by_role('radio', name='2').click(); page.wait_for_timeout(500)
    # (the pages pinched bigger, and moved sideways meanwhile: the names over them stay where they are, and it isn't scrolled across)
    wf = Fingers(ctx, page); wf.drag([[(140, 400), (60, 420)], [(220, 400), (330, 420)]]); page.wait_for_timeout(600)
    assert page.locator('main [data-scroller]').first.evaluate('e => e.scrollLeft') == 0; assert page.locator('header[data-stays]').first.bounding_box()['x'] == 0
    menu.click(); drawer = page.locator('[data-drawer]'); expect(drawer.get_by_role('button', name='합치기')).to_be_visible(); shot(page, 'phone-drawer')
    drawer.get_by_role('tab', name='문서').click(); expect(drawer.get_by_text('책.pdf')).to_be_visible(); expect(drawer.get_by_role('radio', name='둘 다')).to_have_count(0)
    page.keyboard.press('Escape'); expect(drawer).to_have_count(0)
    # (the system's Back closes it, not pdfcat; another document chosen in it, it closes)
    menu.click(); expect(drawer).to_have_count(1); page.wait_for_timeout(300); page.go_back(); expect(drawer).to_have_count(0); page.wait_for_timeout(300); assert '/pdfcat/' in page.url and page.locator('[data-page]').count() == 6
    picker.set_input_files([file('둘.pdf', make_pdf(2))]); expect(page.locator('[data-tab]')).to_have_count(2)
    menu.click(); drawer.get_by_role('tab', name='문서').click(); expect(drawer.locator('[data-closes]').first).to_have_css('opacity', '1'); drawer.get_by_text('책.pdf').click(); expect(drawer).to_have_count(0)
    # (the pages one by one, and back; a tool put away by the button beside the menu, or by Back)
    # (zoomed in by a number there, the pages are in the middle sideways, not at their left end; moved by hand, they're there again as the page view comes back)
    page.get_by_role('button', name='페이지 보기만', exact=True).click(); expect(page.locator('[data-preview]').first).to_be_visible()
    zoom = page.get_by_role('group', name='페이지 보기의 크기').get_by_role('textbox', name='배율'); zoom.fill('250'); zoom.press('Enter'); page.wait_for_timeout(800)
    seen = page.locator('[data-preview]').first.locator('xpath=ancestor::*[@data-scroller][1]'); centre = seen.evaluate('e => (e.scrollWidth - e.clientWidth) / 2'); assert centre > 100 and abs(seen.evaluate('e => e.scrollLeft') - centre) < 2, (seen.evaluate('e => e.scrollLeft'), centre)
    seen.evaluate('e => e.scrollLeft -= 150'); page.wait_for_timeout(200); page.get_by_role('button', name='워크스페이스만', exact=True).click(); page.wait_for_timeout(400)
    page.get_by_role('button', name='페이지 보기만', exact=True).click(); page.wait_for_timeout(700); assert abs(seen.evaluate('e => e.scrollLeft') - (centre - 150)) < 2, seen.evaluate('e => e.scrollLeft')
    page.locator('[data-preview]').first.dblclick(); page.wait_for_timeout(600); assert seen.evaluate('e => e.scrollWidth <= e.clientWidth'); page.get_by_role('button', name='워크스페이스만', exact=True).click(); page.wait_for_timeout(300)
    page.get_by_role('button', name='페이지 보기만', exact=True).click(); expect(page.locator('[data-preview]').first).to_be_visible(); page.get_by_role('button', name='워크스페이스만', exact=True).click(); expect(page.get_by_role('button', name='페이지 보기만', exact=True)).to_be_visible()
    menu.click(); drawer.get_by_role('tab', name='도구').click(); drawer.get_by_role('button', name='페이지 번호').click(); off = page.get_by_role('button', name='도구 끄기'); expect(off).to_be_visible(); off.click(); expect(off).to_have_count(0)
    menu.click(); drawer.get_by_role('button', name='페이지 번호').click(); expect(off).to_be_visible(); page.go_back(); expect(off).to_have_count(0); assert '/pdfcat/' in page.url
    # (no tools for a bigger screen; nothing offered that needs the extension)
    menu.click(); drawer.get_by_role('tab', name='도구').click(); [expect(drawer.get_by_role('button', name=n, exact=True)).to_have_count(0) for n in ('비교', '파이프라인', '웹 페이지를 PDF로')]; page.keyboard.press('Escape')
    # (to the viewer in this tab, not another; Back is back here)
    pages_before = len(ctx.pages); page.get_by_role('button', name='뷰어로 열기').click(); expect(page.get_by_role('textbox', name='쪽')).to_have_value('1'); assert '#view/' in page.url and len(ctx.pages) == pages_before
    page.go_back(); expect(page.locator('[data-page]').first).to_be_visible()

    # The viewer: the page as wide as the screen; its sections in the drawer, which closes once one's chosen
    v = ctx.new_page(); v.goto(f'{home}#view'); expect(v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(); expect(v.get_by_text('확장')).to_have_count(0)
    v.locator('input[type=file]').first.set_input_files([file('책.pdf', make_pdf(6))]); preview = v.locator('[data-preview]'); expect(preview.first).to_be_visible(); v.wait_for_timeout(800)
    wide = preview.first.bounding_box()['width']; assert 310 < wide <= 360, wide
    expect(v.get_by_role('radiogroup', name='맞춤')).to_have_count(0); expect(v.get_by_role('group', name='페이지 보기의 크기')).to_be_visible(); shot(v, 'phone-viewer')
    # (swept from the left, the drawer comes; swept back, it goes; up or down, it's only scrolled)
    sw = Fingers(ctx, v); sw.drag([[(50, 420), (280, 430)]], steps=6); expect(v.locator('[data-drawer]')).to_have_count(1); sw.drag([[(280, 420), (60, 425)]], steps=6); expect(v.locator('[data-drawer]')).to_have_count(0)
    sw.drag([[(180, 600), (200, 300)]], steps=8); v.wait_for_timeout(300); expect(v.locator('[data-drawer]')).to_have_count(0)
    # (it goes along with the finger, and turned back on the way, it stays shut)
    box = v.locator('[data-drawer-box]'); sw.send('touchStart', [(50, 420)])
    for x in (80, 120, 170): sw.send('touchMove', [(x, 422)]); v.wait_for_timeout(16)
    assert -200 < box.bounding_box()['x'] < -100, box.bounding_box()
    for x in (140, 100, 60, 40): sw.send('touchMove', [(x, 422)]); v.wait_for_timeout(16)
    sw.send('touchEnd', []); v.wait_for_timeout(500); expect(v.locator('[data-drawer]')).to_have_count(0); assert box.bounding_box()['x'] < -300
    # (from the screen's very edge it's the system's Back: the drawer doesn't stir. Taken over by the system on the way, it's back as it was: shut, or open)
    def taken(*xs):
        sw.send('touchStart', [(xs[0], 420)])
        for x in xs[1:]: sw.send('touchMove', [(x, 422)]); v.wait_for_timeout(16)
        on_way = box.bounding_box()['x']; sw.send('touchCancel', []); v.wait_for_timeout(500); return on_way, box.bounding_box()['x']
    way, end = taken(10, 80, 180, 280); assert way < -300 and end < -300, (way, end)
    way, end = taken(50, 120, 220, 320); assert way > -100 and end < -300, (way, end)
    expect(v.locator('[data-drawer]')).to_have_count(0); sw.drag([[(50, 420), (280, 430)]], steps=6); expect(v.locator('[data-drawer]')).to_have_count(1)
    way, end = taken(350, 280, 180, 80); assert way == end == 0, (way, end)
    way, end = taken(280, 200, 100, 40); assert way < -100 and end == 0, (way, end)
    expect(v.locator('[data-drawer]')).to_have_count(1); sw.drag([[(280, 420), (60, 425)]], steps=6); expect(v.locator('[data-drawer]')).to_have_count(0)
    # (a slider dragged by a finger is the slider's: the zoom changes, the drawer doesn't come)
    zoom = v.get_by_role('group', name='페이지 보기의 크기').get_by_role('textbox', name='배율'); before_zoom = zoom.input_value(); bar = v.get_by_role('group', name='페이지 보기의 크기').locator('[data-slider]').bounding_box()
    sw.drag([[(bar['x'] + 20, bar['y'] + bar['height'] / 2), (bar['x'] + bar['width'] - 10, bar['y'] + bar['height'] / 2)]], steps=6)
    expect(v.locator('[data-drawer]')).to_have_count(0); assert zoom.input_value() != before_zoom, before_zoom; v.mouse.dblclick(180, 450); v.wait_for_timeout(500)
    v.get_by_role('button', name='메뉴', exact=True).click(); v.get_by_role('tab', name='목차').click(); v.locator('[data-drawer]').get_by_text('mark-C').click()
    expect(v.locator('[data-drawer]')).to_have_count(0); expect(v.get_by_role('textbox', name='쪽')).to_have_value('3')

    # Two fingers apart: bigger; tapped twice, as wide as the screen again
    f = Fingers(ctx, v); x, y = 180, 450
    def here(): return v.evaluate("Math.max(...[...document.querySelectorAll('[data-preview]')].map((e) => e.getBoundingClientRect().width))")
    # (what was under the fingers is under them still, once it's zoomed: the same page, about as far along it. On a page as big as the others:
    # one on its side is another size, fitted to the width, and the first zoom of one's own moves it)
    v.get_by_role('textbox', name='쪽').fill('5'); v.get_by_role('textbox', name='쪽').press('Enter'); v.wait_for_timeout(800)
    where = "(() => { const p = document.elementFromPoint(%d, %d).closest('[data-preview]'), r = p.getBoundingClientRect(); return [p.dataset.preview, (%d - r.left) / r.width, (%d - r.top) / r.height] })()" % (x, y, x, y)
    was = v.evaluate(where)
    f.drag([[(x - 40, y), (x - 120, y)], [(x + 40, y), (x + 120, y)]]); v.wait_for_timeout(500)
    now = v.evaluate(where); assert now[0] == was[0] and abs(now[1] - was[1]) < 0.06 and abs(now[2] - was[2]) < 0.06, (was, now)
    bigger = here(); assert bigger > wide * 2, (bigger, wide)
    v.mouse.dblclick(x, y); v.wait_for_timeout(600); assert abs(here() - wide) < 4, here()

    # Markup by finger: one draws, two scroll
    v.get_by_role('button', name='메뉴', exact=True).click(); v.get_by_role('tab', name='도구').click(); v.locator('[data-drawer]').get_by_role('button', name='마크업').click(); expect(v.locator('[data-drawer]')).to_have_count(0)
    v.get_by_role('radio', name='펜', exact=True).click(); marks = v.locator('[data-preview] [data-markup=ink]'); were = marks.count()
    a = v.evaluate("(() => { const r = [...document.querySelectorAll('[data-preview]')].map((e) => e.getBoundingClientRect()).sort((p, q) => (Math.min(q.bottom, 700) - Math.max(q.top, 200)) - (Math.min(p.bottom, 700) - Math.max(p.top, 200)))[0]; return [r.left + 40, Math.max(r.top, 200) + 40] })()"); f.drag([[a, (a[0] + 150, a[1] + 60)]]); expect(marks).to_have_count(were + 1); shot(v, 'phone-markup')
    scroller = v.locator('[data-preview]').first.locator('xpath=ancestor::*[@data-scroller][1]'); top = scroller.evaluate('e => e.scrollTop')
    f.drag([[(150, 600), (150, 400)], [(220, 600), (220, 400)]]); after = scroller.evaluate('e => e.scrollTop'); assert after > top + 120, (top, after)
    f.drag([[(150, 400), (150, 600)], [(220, 400), (220, 600)]]); assert abs(scroller.evaluate('e => e.scrollTop') - top) < 30; expect(marks).to_have_count(were + 1)  # (nothing drawn by those)

    # Turned on its side: still a drawer, and the pages as wide as there's room for
    v.set_viewport_size({'width': 780, 'height': 360}); v.wait_for_timeout(700); v.get_by_role('radio', name='취소선').tap(); v.wait_for_timeout(900); expect(v.locator('[data-tooltip]:popover-open')).to_have_count(0); expect(v.get_by_role('button', name='메뉴', exact=True)).to_be_visible(); expect(v.get_by_role('complementary', name='목차')).to_have_count(0); shot(v, 'phone-side')

# A tablet, on its side: tools folded to begin with; pages dragged after a finger's held on them, or their menu if it isn't moved.
# (held upright, it's as a phone: the drawer)
with editor(TABLET) as ed:
    page, picker, shot = ed.use('page picker shot')
    assert page.get_by_role('complementary', name='도구').bounding_box()['width'] < 80; expect(page.get_by_role('button', name='메뉴', exact=True)).to_have_count(0)
    page.set_viewport_size({'width': 820, 'height': 1180}); expect(page.get_by_role('button', name='메뉴', exact=True)).to_be_visible(); page.set_viewport_size({'width': 1180, 'height': 820}); page.wait_for_timeout(500)
    picker.set_input_files([file('책.pdf', make_pdf(4))]); expect(page.locator('[data-page]')).to_have_count(4); page.wait_for_timeout(600); ed.call('ABCD')
    f = Fingers(page.context, page); pages = page.locator('[data-page]')
    # (not held: it scrolls, and nothing's moved)
    x, y = middle(pages.nth(0).bounding_box()); f.drag([[(x, y), (x, y - 200)]]); ed.order(*'ABCD')
    one, three = pages.nth(0).bounding_box(), pages.nth(2).bounding_box()
    # (the others making room as it's carried, as in every list: C's left half, where it is then, is before C)
    f.drag([[middle(one), (three['x'] + 8, three['y'] + three['height'] / 2)]], hold=550, steps=20); ed.order(*'BCAD')
    # (its menu while it's still held, not once it's let go of)
    x, y = middle(pages.nth(3).bounding_box()); f.send('touchStart', [(x, y)]); page.wait_for_timeout(700); expect(page.get_by_role('menu')).to_be_visible(); f.send('touchEnd', []); page.wait_for_timeout(300); expect(page.get_by_role('menu')).to_be_visible(); shot(page, 'tablet-menu'); page.keyboard.press('Escape')

# What a tap opens is under the finger as it lifts: the tap's own click isn't for it. (Tapped twice, a note low on the page was deleted: its window came with Delete there)
with editor(PHONE) as ed:
    page, ctx, picker = ed.use('page ctx picker'); f = Fingers(ctx, page); tap = lambda x, y: (f.send('touchStart', [(x, y)]), page.wait_for_timeout(40), f.send('touchEnd', []))
    picker.set_input_files([file('책.pdf', make_pdf(6))]); expect(page.locator('[data-page]')).to_have_count(6); page.wait_for_timeout(600); expect(page.locator('[data-sonner-toast]')).to_have_count(0, timeout=20_000)
    page.get_by_role('button', name='메뉴', exact=True).tap(); drawer = page.locator('[data-drawer]'); page.wait_for_timeout(400); drawer.get_by_role('tab', name='도구').tap(); drawer.get_by_role('button', name='마크업', exact=True).tap(); expect(drawer).to_have_count(0); page.wait_for_timeout(700)
    writer, notes, take = page.locator('[data-writer]'), page.locator('[data-preview] [data-markup=note]'), lambda name: page.get_by_role('radio', name=name, exact=True)
    centre = lambda name: middle(writer.get_by_role('button', name=name).bounding_box())
    # (a new one: where its window's Done comes, found by making one there first)
    take('메모').tap(); tap(250, 703); expect(writer).to_be_visible(); page.wait_for_timeout(500); done = centre('완료'); page.keyboard.press('Escape'); expect(writer).to_have_count(0); page.wait_for_timeout(400); assert notes.count() == 0
    if take('메모').get_attribute('aria-checked') != 'true': take('메모').tap()
    page.wait_for_timeout(300); tap(*done); page.wait_for_timeout(600); expect(writer).to_be_visible(); page.keyboard.type('메모 글')
    # (one that's there, moved to where Delete comes)
    tap(*centre('완료')); expect(writer).to_have_count(0); expect(notes).to_have_count(1); page.wait_for_timeout(500)
    at = middle(notes.bounding_box()); tap(*at); page.wait_for_timeout(90); tap(*at); expect(writer).to_be_visible(); page.wait_for_timeout(600); expect(writer).to_be_visible(); gone = centre('삭제'); page.keyboard.press('Escape'); expect(writer).to_have_count(0); page.wait_for_timeout(500)
    f.drag([[at, gone]]); page.wait_for_timeout(500); at = middle(notes.bounding_box()); assert abs(at[0] - gone[0]) < 15 and abs(at[1] - gone[1]) < 10, (at, gone)
    tap(*at); page.wait_for_timeout(90); tap(*at); page.wait_for_timeout(700); expect(writer).to_be_visible(); expect(notes).to_have_count(1)
    # (and pressed itself, it does what it says)
    tap(*centre('삭제')); expect(notes).to_have_count(0)
    # (a signature where its window's Cancel comes, tapped twice for another in its place: the window stays)
    sign, dialog = page.locator('[data-preview] [data-markup=picture]'), page.get_by_role('dialog', name='서명하기')
    take('서명').tap(); expect(dialog).to_be_visible(); dialog.get_by_role('radio', name='글자').tap(); dialog.get_by_role('textbox', name='이름').fill('Kim'); page.wait_for_timeout(500)
    cancel = middle(dialog.get_by_role('button', name='취소').bounding_box()); dialog.get_by_role('button', name='페이지에 넣기').tap(); expect(dialog).to_have_count(0); page.wait_for_timeout(500)
    tap(*cancel); expect(sign).to_have_count(1); page.wait_for_timeout(600); tap(*cancel); page.wait_for_timeout(90); tap(*cancel); page.wait_for_timeout(800); expect(dialog).to_be_visible(); expect(sign).to_have_count(1)
