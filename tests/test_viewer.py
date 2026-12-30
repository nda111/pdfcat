"""The viewer: one file in a window of its own, apart from the editor, with its sections beside it, as it's shown, where reading was; from the editor and back to it;
and without a network. Build first (npm run build), then: uv run python tests/test_viewer.py [folder for screenshots]"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

with editor() as ed:
    page, ctx, problems, picker, shot, button, names = ed.use('page ctx problems picker shot button names'); home = page.url.split('#')[0]
    picker.set_input_files([file('둘.pdf', make_pdf(3)), file('책.pdf', make_pdf(12))]); expect(page.locator('[data-page]')).to_have_count(12); page.wait_for_timeout(600)

    class Viewer:
        def __init__(self, v):
            self.v = v; v.on('pageerror', lambda e: problems.append(str(e))); self.number = v.get_by_role('textbox', name='쪽'); self.sections = v.locator('[data-outline]'); self.preview = v.locator('[data-preview]'); self.picker = v.locator('input[type=file]').first
        def at(self, n): expect(self.number).to_have_value(str(n))
        def go(self, n): self.number.fill(str(n)); self.number.press('Enter'); self.at(n); self.v.wait_for_timeout(700)
    def opened(act):
        with ctx.expect_page() as made: act()
        return Viewer(made.value)

    # from the editor: as it is there now, in a window of its own, with what's for reading only
    page.get_by_role('option', name='1 페이지', exact=True).click(); page.keyboard.press('Delete'); page.wait_for_timeout(500)
    a = opened(button('뷰어로 열기 (새 탭)').click); v = a.v; expect(a.sections).to_have_count(11); expect(v).to_have_title('책.pdf'); assert '#view/' in v.url and names() == ['둘.pdf', '책.pdf']; expect(v.get_by_role('group', name='페이지 보기의 크기').get_by_role('textbox', name='배율')).to_have_value('100'); assert abs(a.preview.first.bounding_box()['width'] - 400) < 2  # (300 pt, as big as on paper)
    for name in ('페이지 자르기', '나누기', '페이지 삭제', '뷰어로 열기 (새 탭)'): expect(v.get_by_role('button', name=name, exact=True)).to_have_count(0)
    a.preview.first.click(button='right', position={'x': 20, 'y': 60}); said = ' '.join(v.get_by_role('menuitem').all_text_contents()); assert '다른 도구' in said and '논문' in said and '시계 방향' not in said and '삭제' not in said, said; v.keyboard.press('Escape'); expect(v.get_by_role('menu')).to_have_count(0); shot(v, 'viewer')

    # a section, a page's number, the keys
    a.sections.nth(6).click(); a.at(7); expect(v.locator('[data-outline][aria-current=true]')).to_contain_text('mark-H'); a.go(3); v.evaluate('document.activeElement.blur()'); v.keyboard.press('ArrowRight'); a.at(4)
    v.get_by_role('radio', name='페이지', exact=True).click(); expect(v.locator('[data-small="4"][aria-current=true]')).to_be_visible(); v.locator('[data-small="5"]').click(); a.at(5); v.get_by_role('radio', name='목차').click()

    # the scrollbar, as the pointer nears it: none far off, some of the way, then all of it; and going again as it goes away
    bar = v.locator('[data-preview]').first.locator('xpath=ancestor::*[@data-scroller]/..').locator(':scope > [data-scroll-thumb]:not([data-axis])'); r = bar.locator('xpath=..').bounding_box(); seen = lambda d: (v.mouse.move(r['x'] + r['width'] - d, 400, steps=3), v.wait_for_timeout(500), bar.evaluate('t => +getComputedStyle(t).opacity'))[2]
    v.wait_for_timeout(1000); went = [seen(d) for d in (300, 60, 30, 20)]; assert went[0] == 0 and 0.1 < went[1] < went[2] < went[3] <= 1, went; assert seen(300) == 0
    # (all there as soon as the pointer is at the x of the opened bar's left edge, not only at the view's very edge)
    seen(2); edge = r['x'] + r['width'] - bar.evaluate('t => t.firstElementChild.getBoundingClientRect().left'); assert 8 <= edge <= 10, edge; seen(300)
    assert seen(edge + 3) < 1 and seen(edge) == 1 and bar.evaluate('t => t.firstElementChild.getBoundingClientRect().width') == 6; assert seen(300) == 0
    # the pages, small, only while the pointer is at that edge: from where their left edge will be (76 px in), not only at the very edge
    small = v.locator('[data-minimap]'); expect(small).to_have_count(0); p = v.viewport_size; v.mouse.move(p['width'] - 90, 400); v.wait_for_timeout(500); expect(small).to_have_count(0)
    v.mouse.move(p['width'] - 72, 400); expect(small.locator('canvas').first).to_be_visible(); v.wait_for_timeout(600); assert abs(small.bounding_box()['x'] - (p['width'] - 76)) < 2, (p, small.bounding_box()); v.mouse.move(p['width'] - 40, 400); v.wait_for_timeout(500); expect(small).to_have_count(1); v.mouse.move(p['width'] - 400, 400); expect(small).to_have_count(0)

    # two beside each other, the first alone; dark; turned, with the document as it was
    v.get_by_role('radio', name='두 쪽 (첫 쪽은 표지)').click(); a.go(1); boxes = [a.preview.nth(i).bounding_box() for i in range(3)]; assert boxes[1]['y'] == boxes[2]['y'] > boxes[0]['y'] and boxes[0]['x'] > boxes[1]['x'], boxes
    v.get_by_role('radio', name='어두운 종이').click(); v.wait_for_timeout(500); assert 'invert' in a.preview.first.locator('[data-sheet]').evaluate('e => getComputedStyle(e).filter'); shot(v, 'viewer-dark'); v.get_by_role('radio', name='흰 종이').click(); v.get_by_role('radio', name='한 쪽').click()
    v.get_by_role('button', name='보기만 시계').click(); v.wait_for_timeout(600); b = a.preview.first.bounding_box(); assert b['width'] > b['height'], b; expect(v.get_by_role('button', name='실행 취소', exact=True)).to_be_disabled(); v.get_by_role('button', name='보기만 반시계').click()

    # what's done here stays here, also when it's loaded again, and where it was read is remembered for the file
    a.go(8); v.wait_for_timeout(800); v.keyboard.press('g'); v.get_by_role('radio', name='글자').click(); v.get_by_role('textbox', name='이름').fill('홍'); v.get_by_role('button', name='페이지에 넣기').click(); v.wait_for_timeout(700); v.locator('[data-surface]').first.click(position={'x': 120, 'y': 200}); marks = v.locator('[data-preview] [data-markup=picture]'); expect(marks).to_have_count(1); v.keyboard.press('Escape'); v.keyboard.press('Escape'); v.wait_for_timeout(1200)
    v.on('dialog', lambda d: d.accept()); v.reload(); a.at(8); expect(marks).to_have_count(1); expect(page.locator('[data-markup=picture]')).to_have_count(0)

    # to the editor: among its documents only then, with what was done
    v.get_by_role('button', name='편집기에서 열기').click(); expect(page.locator('[data-tab]')).to_have_count(3); assert names()[-1] == '책.pdf' and len(ctx.pages) <= 4, names(); page.bring_to_front(); expect(page.get_by_role('img', name='저장 안 됨')).to_have_count(2)

    # opened for a file, it says that it's waiting for that, not that there's none; only once none comes
    c = Viewer(ctx.new_page()); c.v.goto(f'{home}#view/nobody-has-it'); expect(c.v.get_by_role('status', name='PDF를 여는 중…')).to_be_visible(); expect(c.v.locator('.corecat-loading')).to_have_text(''); expect(c.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_have_count(0); expect(c.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(timeout=9000); c.v.close()

    # a viewer with nothing in it, without the editor or the extension; other files there are tabs
    e = Viewer(ctx.new_page()); e.v.goto(f'{home}#view'); expect(e.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(); expect(e.v.get_by_text('먼저 내려받아 여세요')).to_be_visible(); shot(e.v, 'viewer-empty')
    # (opening it, how far that is: a ring and the per cent, only ever up)
    e.v.evaluate("() => { window.went = []; const look = () => { const b = document.querySelector('[role=progressbar]'); if (b) went.push(+b.getAttribute('aria-valuenow')); if (went.length < 2000 && !document.querySelector('[data-preview]')) requestAnimationFrame(look) }; look() }")
    e.picker.set_input_files([file('이름.pdf', make_pdf(9))]); e.at(1); went = e.v.evaluate('went'); assert went and all(x <= y for x, y in zip(went, went[1:])) and max(went) >= 80, went
    e.go(6); e.v.wait_for_timeout(800); tabs = e.v.get_by_role('tab'); assert tabs.count() == 0; e.picker.set_input_files([file('또.pdf', make_pdf(2))]); expect(tabs).to_have_count(2)
    # each where it was read, with its own sections; the editor has nothing of it
    expect(e.v).to_have_title('또.pdf'); e.at(1); shot(e.v, 'viewer-tabs'); tabs.first.click(); expect(e.v).to_have_title('이름.pdf'); e.at(6); expect(e.sections).to_have_count(9); e.v.evaluate('document.activeElement.blur()'); e.v.keyboard.press('Shift+ArrowRight'); expect(e.v).to_have_title('또.pdf'); assert len(names()) == 3
    # turned to, it's where it was at once: no page of it is seen anywhere else, or coming
    e.v.wait_for_timeout(900); e.v.evaluate("() => { window.seen = []; const t = performance.now(), look = () => { const all = [...document.querySelectorAll('[data-preview]')].map((p) => [p, p.getBoundingClientRect()]).filter(([, r]) => r.bottom > 130 && r.top < 600).map(([p, r]) => `${p.dataset.preview} ${Math.round(r.top)} ${Math.round(r.width)} ${getComputedStyle(p).opacity}`).join(); if (all !== seen.at(-1)) seen.push(all); if (performance.now() - t < 1200) requestAnimationFrame(look) }; look() }"); tabs.first.click(); e.v.wait_for_timeout(1300); seen = e.v.evaluate('seen'); assert len(seen) == 2 and all(seen), seen; tabs.nth(1).click(); e.at(1)
    # (one fades into the other meanwhile, and nothing's left of that)
    e.v.evaluate("() => { window.faded = []; const t = performance.now(), look = () => { const c = document.querySelector('[data-fading]'); if (c) faded.push(+getComputedStyle(c).opacity); if (performance.now() - t < 900) requestAnimationFrame(look) }; look() }"); tabs.first.click(); e.v.wait_for_timeout(1000); faded = e.v.evaluate('faded'); assert faded[0] == 1 and [f for f in faded if 0.1 < f < 0.9] and e.v.locator('[data-fading]').count() == 0, faded; tabs.nth(1).click(); e.at(1)
    # one from the web takes the extension
    e.v.get_by_role('button', name='파일을 탭으로 열기').click(); e.v.get_by_role('menuitem', name='주소로 열기').click(); expect(e.v.get_by_role('dialog')).to_contain_text('확장이 필요합니다'); e.v.keyboard.press('Escape'); expect(e.v.get_by_role('dialog')).to_have_count(0)
    e.v.keyboard.press('b'); expect(e.v.locator('[data-compared]')).to_be_visible(); e.v.keyboard.press('Escape'); expect(e.v.get_by_role('dialog')).to_have_count(0); e.v.get_by_role('button', name='또.pdf 닫기').click(); expect(tabs).to_have_count(0); expect(e.v).to_have_title('이름.pdf'); e.at(6)

    # many of them: the wheel goes along; picked with Shift and Ctrl; closed by Alt+W, the middle button, or the menu, the others gliding into their places
    g = Viewer(ctx.new_page()); size = g.v.viewport_size; g.v.set_viewport_size({'width': 900, 'height': size['height']}); g.v.goto(f'{home}#view'); tabs = g.v.get_by_role('tab'); g.picker.set_input_files([file(f'{n}번째 파일입니다.pdf', make_pdf(n)) for n in range(1, 13)]); expect(tabs).to_have_count(12); g.v.wait_for_timeout(1200); strip = g.v.get_by_role('tablist'); at = strip.evaluate('e => e.scrollLeft'); assert at > 100, at; assert {round(c.bounding_box()['width']) for c in g.v.locator('[data-viewer-tab]').all()} == {96}; b = strip.bounding_box(); g.v.mouse.move(b['x'] + 200, b['y'] + 15); g.v.mouse.wheel(0, -300); g.v.wait_for_timeout(500); assert abs(strip.evaluate('e => e.scrollLeft') - max(0, at - 300)) < 3, (at, strip.evaluate('e => e.scrollLeft')); g.v.mouse.wheel(0, -3000); g.v.wait_for_timeout(500)
    tabs.nth(1).click(); tabs.nth(3).click(modifiers=['Shift']); picked = g.v.locator('[data-picked]'); expect(picked).to_have_count(3); tabs.nth(2).click(modifiers=['Control']); expect(picked).to_have_count(2); tabs.nth(3).click(button='right'); expect(g.v.get_by_role('menuitem', name='탭 2개 닫기')).to_be_visible(); shot(g.v, 'viewer-tab-menu'); g.v.keyboard.press('Escape'); expect(g.v.get_by_role('menu')).to_have_count(0); g.v.keyboard.press('Alt+w'); expect(tabs).to_have_count(10); expect(picked).to_have_count(0); told = lambda: [x.inner_text().split('번')[0].strip() for x in tabs.all()]; assert told()[:3] == ['1', '3', '5'], told()
    tabs.nth(1).click(); g.v.wait_for_timeout(500); g.v.evaluate("() => { window.lefts = []; const e = document.querySelectorAll('[data-viewer-tab]')[3], t = performance.now(), look = () => { lefts.push(e.getBoundingClientRect().left); if (performance.now() - t < 800) requestAnimationFrame(look) }; look() }"); g.v.keyboard.press('Alt+w'); g.v.wait_for_timeout(900); lefts = g.v.evaluate('lefts'); steps = [a - b for a, b in zip(lefts, lefts[1:])]; whole = lefts[0] - lefts[-1]; between = [l for l in lefts if 1 < lefts[0] - l < whole - 1]; assert whole > 90 and min(steps) > -1 and abs(steps[-1]) < 1 and len(between) >= 3 and max(steps) < whole * 0.8, (whole, steps)  # (it glides: through places between; a frame late under load makes one step bigger); assert told()[:3] == ['1', '5', '6'], told()
    tabs.nth(2).click(button='right'); g.v.get_by_role('menuitem', name='오른쪽 탭 닫기').click(); expect(tabs).to_have_count(3); tabs.nth(0).click(button='right'); g.v.get_by_role('menuitem', name='다른 탭 닫기').click(); expect(tabs).to_have_count(0); expect(g.v).to_have_title('1번째 파일입니다.pdf'); g.v.set_viewport_size(size)
    # the last one can be closed too; tabs are as wide as each other, dragged to other places (those picked together), and not picked any more once something else is pressed
    g.v.keyboard.press('Alt+w'); expect(g.v.locator('[data-preview]')).to_have_count(0); expect(g.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(); told = g.v.locator('[data-sonner-toast]').filter(has_text='닫았습니다'); expect(told).to_be_visible(); told.get_by_role('button', name='다시 열기').click(); expect(g.v.locator('[data-preview]').first).to_be_visible(); g.v.keyboard.press('Alt+w'); expect(g.v.locator('[data-preview]')).to_have_count(0)
    g.picker.set_input_files([file(n, make_pdf(2)) for n in ('가.pdf', '나 Rethinking_Mixout_for_Robust_Fine-Tuning of Vision Foundation Models.pdf', '다.pdf', '라.pdf', '마.pdf')]); expect(tabs).to_have_count(5); g.v.wait_for_timeout(900); cells = g.v.locator('[data-viewer-tab]'); boxes = [c.bounding_box() for c in cells.all()]; assert {round(b['width']) for b in boxes} == {200}, boxes; order = lambda: ''.join(x.inner_text().strip()[0] for x in tabs.all())
    def drag(a, b):
        p, q = cells.nth(a).bounding_box(), cells.nth(b).bounding_box(); g.v.mouse.move(p['x'] + 60, p['y'] + 15); g.v.mouse.down(); to = q['x'] + 60 + (30 if b > a else -30)
        for i in range(1, 25): g.v.mouse.move(p['x'] + 60 + (to - p['x'] - 60) * i / 24, p['y'] + 15); g.v.wait_for_timeout(25)
        if (a, b) == (0, 3): shot(g.v, 'viewer-tab-drag'); g.v.wait_for_timeout(500); some = [c.bounding_box()['x'] for c in g.v.locator('[data-dragged]').all()]; assert len(some) == 2 and abs(abs(some[0] - some[1]) - 200) < 3, some # (side by side while they're dragged)
        g.v.mouse.up(); g.v.wait_for_timeout(700)
    b = cells.nth(0).bounding_box(); g.v.mouse.move(b['x'] + 60, b['y'] + 15); g.v.mouse.down(); expect(g.v).to_have_title('가.pdf'); g.v.mouse.up(); drag(0, 2); assert order() == '나다가라마', order(); drag(4, 0); assert order() == '마나다가라', order()
    tabs.nth(0).click(); tabs.nth(2).click(modifiers=['Control']); expect(picked).to_have_count(2); drag(0, 3); assert order() == '나가라마다', order(); expect(picked).to_have_count(2); g.v.wait_for_timeout(900); assert [round(c.bounding_box()['x'] - boxes[0]['x']) for c in cells.all()] == [0, 200, 400, 600, 800]
    g.v.mouse.click(700, 500); expect(picked).to_have_count(0); expect(tabs).to_have_count(5); tabs.nth(3).click(); g.v.keyboard.press('Alt+ArrowLeft'); assert order() == '나가마라다', order(); shot(g.v, 'viewer-tab-widths'); g.v.close()

    # without the extension, it's offered: once a visit, until it's not to be any more (kept in this browser). Installing the app is in the tools, while it can be.
    o = ctx.new_page(); o.add_init_script("if (!sessionStorage.getItem('offer')) { sessionStorage.setItem('offer', '1'); localStorage.removeItem('pdfcat:extension-asked'); localStorage.removeItem('pdfcat:extension-offered') }"); o.goto(f'{home}#view'); offer = o.locator('[data-extension-offer]')
    # (not while the person is doing something: it would take the click they meant for what's under it; once they've rested, it comes)
    for _ in range(10): o.keyboard.press('Shift'); o.wait_for_timeout(450)
    assert offer.count() == 0, 'the offer came while keys were being pressed'
    o.mouse.move(5, 300); o.mouse.down(); o.wait_for_timeout(3500); assert offer.count() == 0, 'the offer came while a pointer was down'; o.mouse.up()
    expect(offer).to_be_visible(timeout=8000); expect(offer.get_by_role('button', name='Chrome에 추가')).to_be_focused(); shot(o, 'extension-offer')
    assert o.get_by_role('button', name='앱으로 설치').count() == 0 and o.get_by_role('button', name='앱으로 쓰기').count() == 0  # (not installable here)
    offer.get_by_role('button', name='닫기').click(); expect(offer).to_have_count(0)
    # (not again for a while, in this tab or another: the viewer's, opened from the editor, is the same visit)
    o.reload(); o.wait_for_timeout(5000); assert offer.count() == 0, 'offered again at once'
    o.evaluate("localStorage.setItem('pdfcat:extension-offered', String(Date.now() - 13 * 3600_000))"); o.reload(); expect(offer).to_be_visible(timeout=8000); offer.get_by_role('checkbox', name='다시 보지 않기').click(); offer.get_by_role('button', name='닫기').click(); assert o.evaluate("localStorage.getItem('pdfcat:extension-asked')") == '1'
    o.reload(); o.wait_for_timeout(4000); expect(offer).to_have_count(0); o.close()
    # (what's in a file tells it, not its name)
    f = Viewer(ctx.new_page()); f.v.goto(f'{home}#view'); f.picker.set_input_files([file('이름이 다름.pdf', make_pdf(9))]); f.at(6); expect(f.v.get_by_text('6 페이지부터 이어서 봅니다')).to_be_visible()
    # (←/→: a page at a time, gliding; quick presses add up; at the last, nowhere further; the user's 83)
    f.v.mouse.click(640, 400); f.v.wait_for_timeout(300); f.v.keyboard.press('ArrowLeft'); f.v.wait_for_timeout(900); f.at(5); f.v.keyboard.press('ArrowRight'); f.v.keyboard.press('ArrowRight'); f.v.wait_for_timeout(1200); f.at(7)
    f.v.keyboard.press('ArrowRight'); f.v.keyboard.press('ArrowRight'); f.v.keyboard.press('ArrowRight'); f.v.wait_for_timeout(1500); f.at(9)
    # (zoomed wider than the view: sideways, the page the same; and back to fitting, by page again)
    LEFT = "() => { const e = [...document.querySelectorAll('*')].find((x) => x.querySelector('[data-preview]') && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY) && x.clientHeight > 200 && x.scrollHeight > x.clientHeight); return [Math.round(e.scrollLeft), e.scrollWidth - e.clientWidth, Math.round(e.scrollTop)] }"
    def wheel(dy):
        for _ in range(8): f.v.evaluate("(dy) => document.elementFromPoint(640, 400).dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, clientX: 640, clientY: 400, bubbles: true, cancelable: true }))", dy); f.v.wait_for_timeout(80)
    wheel(-60)
    f.v.wait_for_timeout(700); was = f.v.evaluate(LEFT); assert was[1] > 100, was
    f.v.keyboard.press('ArrowLeft'); f.v.wait_for_timeout(700); left = f.v.evaluate(LEFT); assert left[0] < was[0] - 30 and left[2] == was[2], (was, left)
    f.v.keyboard.press('ArrowRight'); f.v.keyboard.press('ArrowRight'); f.v.wait_for_timeout(700); right = f.v.evaluate(LEFT); assert right[0] > was[0] + 30 and right[2] == was[2], (was, right)
    f.v.keyboard.press('Control+ArrowLeft'); f.v.wait_for_timeout(1200); turned = f.v.evaluate(LEFT); assert turned[2] < right[2] - 100 and turned[1] > 100, (right, turned)  # (Ctrl: by page, zoomed or not)
    wheel(60); f.v.wait_for_timeout(700); back = f.v.evaluate(LEFT); assert back[1] <= 2, (turned, back)
    # (to this page's top, if it's begun, and from there to the one before)
    f.v.keyboard.press('ArrowLeft'); f.v.wait_for_timeout(900); f.v.keyboard.press('ArrowLeft'); f.v.wait_for_timeout(900); last = f.v.evaluate(LEFT); assert last[2] < back[2] - 100, (back, last)

    # compared with a file that's asked for
    e.v.bring_to_front(); e.v.locator('[data-other]').set_input_files(file('예전.pdf', make_pdf(8))); expect(e.v.locator('[data-compared="1"]')).to_be_visible(); e.v.keyboard.press('Escape')

    # without a network it's there all the same, and a file can be opened
    e.v.evaluate('navigator.serviceWorker.ready.then(() => 0)'); ctx.set_offline(True); g = Viewer(ctx.new_page()); g.v.goto(f'{home}#view'); g.picker.set_input_files([file('밖.pdf', make_pdf(2))]); expect(g.preview.first.locator('canvas')).to_have_count(1); ctx.set_offline(False)
