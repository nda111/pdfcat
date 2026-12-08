"""The built editor: the page view and its zoom, and how pages are selected and scrolled.
Build first (npm run build), then: uv run python tests/test_view.py [folder for screenshots]"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

with editor() as ed:
    page, picker, chosen, area, size, preview, edge, panel, inside, fits, look, floating, shot, option, chosen_numbers = ed.use('page picker chosen area size preview edge panel inside fits look floating shot option chosen_numbers')
    ed.edited()
    # the preview panel: the pages selected, or all; folded and resized
    page.keyboard.press('Escape'); expect(preview).to_have_count(4)
    option(2).click(); option(4).click(modifiers=['Control']); expect(preview).to_have_count(2)
    expect(page.get_by_role('heading', name='2, 4 페이지', exact=True)).to_be_visible()
    option(4).click(modifiers=['Control']); expect(preview).to_have_count(2)  # (with Ctrl, never let go)
    # a page that stays in the preview is the same one, drawn all along; one that comes or goes fades
    kept = preview.first.element_handle()
    option(3).click(modifiers=['Control'])
    expect(page.get_by_role('heading', name='2-4 페이지', exact=True)).to_be_visible()
    assert kept.evaluate("e => e.isConnected && !!e.querySelector('canvas')")
    page.wait_for_timeout(700)
    fades = page.evaluate("""() => new Promise(done => { const seen = new Set(), t0 = performance.now()
        document.querySelectorAll('[data-page]')[2].querySelector('[data-sheet]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
        window.dispatchEvent(new PointerEvent('pointerup', {}))
        const f = () => { document.querySelectorAll('[data-preview]').forEach(e => seen.add(+(+getComputedStyle(e).opacity).toFixed(2))); performance.now() - t0 < 500 ? requestAnimationFrame(f) : done([...seen]) }; f() })""")
    assert len([o for o in fades if 0 < o < 1]) >= 3, fades
    expect(preview).to_have_count(2)
    expect(preview.first.locator('canvas')).to_have_count(1)
    page.keyboard.press('Escape')
    b = edge.bounding_box()
    page.mouse.move(b['x'] + 3, 300); page.mouse.down(); page.mouse.move(b['x'] - 97, 300, steps=5); page.mouse.up()
    page.wait_for_timeout(400); assert abs(panel.bounding_box()['width'] - 440) <= 4, panel.bounding_box()
    page.get_by_role('radio', name='워크스페이스만').click(); expect(preview).to_have_count(0)
    page.wait_for_timeout(500); assert panel.bounding_box()['width'] < 50
    page.get_by_role('radio', name='워크스페이스와 페이지 보기').click(); expect(preview.nth(2)).to_be_attached()
    # as it is by itself: half of what it and the workspace have, and folded where that's little
    edge.dblclick(); page.wait_for_timeout(500); halves = panel.bounding_box()['width'], page.locator('main').bounding_box()['width']; assert abs(halves[0] - halves[1]) <= 2, halves; shot(page, 'halves')
    page.evaluate("localStorage.removeItem('pdfcat:side:preview')")
    page.set_viewport_size({'width': 1800, 'height': 800}); page.wait_for_timeout(400); halves = panel.bounding_box()['width'], page.locator('main').bounding_box()['width']; assert abs(halves[0] - halves[1]) <= 2, halves
    page.set_viewport_size({'width': 1100, 'height': 800}); page.wait_for_timeout(600); assert panel.bounding_box()['width'] < 50 or panel.bounding_box()['width'] >= 240
    page.set_viewport_size({'width': 1500, 'height': 800}); page.wait_for_timeout(500)
    page.get_by_role('radio', name='워크스페이스와 페이지 보기').click(); page.wait_for_timeout(400)
    b = edge.bounding_box(); page.mouse.move(b['x'] + 3, 300); page.mouse.down(); page.mouse.move(panel.bounding_box()['x'] + panel.bounding_box()['width'] - 340 + 3, 300, steps=6); page.mouse.up(); page.wait_for_timeout(400); assert abs(panel.bounding_box()['width'] - 340) <= 3, panel.bounding_box()
    # the fit's switch ends where the pages do
    pill = page.get_by_role('radiogroup', name='맞춤').bounding_box(); sheet = preview.nth(1).bounding_box(); assert abs(1500 - pill['x'] - pill['width'] - 6) <= 1, pill

    # (A, on its side: its sheet within its place, above its number)
    sheet, caption = preview.first.locator('[data-sheet]').bounding_box(), preview.first.locator('figcaption').bounding_box()
    assert sheet['width'] > sheet['height'] and sheet['y'] >= preview.first.bounding_box()['y'] - 1 and sheet['y'] + sheet['height'] <= caption['y'] + 1, (sheet, caption)

    # its fit: to the width, whatever the panel's; to the height; or a zoom of one's own, which changing it turns to
    def fit_is(name): return fits.get_by_role('radio', name=name).is_checked()
    def widths(): page.wait_for_timeout(500); return round(preview.nth(1).bounding_box()['width']), round(preview.nth(1).locator('[data-sheet]').bounding_box()['height'])
    percent = page.get_by_role('group', name='페이지 보기의 크기').get_by_role('textbox', name='배율')
    def pull(dx): b = edge.bounding_box(); page.mouse.move(b['x'] + 3, 300); page.mouse.down(); page.mouse.move(b['x'] + 3 - dx, 300, steps=5); page.mouse.up()
    assert fit_is('가로 맞춤'); wide, _ = widths(); assert min(abs(int(percent.input_value()) - v) for v in (58, 77)) <= 1, percent.input_value(); assert abs(wide - (340 - 1 - 32)) <= 4, wide
    pull(100); assert abs(widths()[0] - wide - 100) <= 2 and min(abs(int(percent.input_value()) - v) for v in (76, 102)) <= 1, (widths(), percent.input_value())  # (A, on its side, or one upright)
    fits.get_by_role('radio', name='세로 맞춤').click(); tall = widths()[1]; view = page.locator('aside[aria-label="페이지 보기"] [data-scroller]').bounding_box()['height']; assert view - 60 < tall < view, (tall, view)
    shot(page, 'fit-height'); now = widths(); pull(-100); assert widths() == now  # (the panel's width is nothing to it)
    page.set_viewport_size({'width': 1500, 'height': 700}); assert abs(widths()[1] - tall + 100) <= 2, widths(); page.set_viewport_size({'width': 1500, 'height': 800}); page.wait_for_timeout(400)
    second_page = preview.nth(1).get_attribute('data-preview'); look_at = page.locator(f'[data-preview="{second_page}"]')
    look_at.evaluate("e => { const s = e.closest('[data-scroller]'); s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top - 8 }"); page.wait_for_timeout(300)
    def its(): page.wait_for_timeout(500); return look_at.bounding_box()['width']
    now = its(); fits.get_by_role('radio', name='자유 배율').click(); same = its(); assert abs(same - now) <= now * .01, (same, now)
    pull(100); after = its(); assert abs(after - same) < 1, (after, same, percent.input_value(), fit_is('자유 배율')); pull(-100)
    fits.get_by_role('radio', name='가로 맞춤').hover(); tip = page.locator('[data-tooltip]:popover-open'); expect(tip).to_have_text('가로 맞춤'); shot(page, 'tooltip')
    page.mouse.move(700, 5); expect(tip).to_have_count(0); fits.get_by_role('radio', name='가로 맞춤').click(); assert widths()[0] == wide

    # its own zoom: wider than the panel, scrolled sideways (the mouse's drag doesn't)
    w0 = preview.nth(1).bounding_box()['width']
    look.get_by_role('textbox', name='배율').click(); page.keyboard.type('200'); page.keyboard.press('Enter')
    page.wait_for_timeout(300); assert abs(preview.nth(1).bounding_box()['width'] - 2 * 300 * 96 / 72) < 3 and fit_is('자유 배율') and 160 <= round(option(1).bounding_box()['width']) <= 240
    b = inside.bounding_box()
    page.mouse.move(b['x'] + 250, b['y'] + 300); was = inside.evaluate('e => e.scrollLeft'); page.mouse.down(); page.mouse.move(b['x'] + 50, b['y'] + 250, steps=5); page.mouse.up(); assert inside.evaluate('e => e.scrollLeft') == was
    was = inside.evaluate('e => e.scrollLeft'); page.mouse.wheel(60, 0); page.wait_for_timeout(300); assert inside.evaluate('e => e.scrollLeft') > was + 30
    fits.get_by_role('radio', name='가로 맞춤').click()

    # a page under the pointer shows bigger at once; gone at once on leaving
    page.mouse.move(700, 5); page.wait_for_timeout(400); option(2).hover(); page.wait_for_timeout(60); assert floating.count() == 1; expect(floating).to_contain_text('Ctrl+클릭'); expect(floating.locator('canvas')).to_have_count(1); shot(page, 'hover')
    page.wait_for_timeout(300)
    held = floating.element_handle(); x0 = floating.bounding_box()
    option(2).evaluate("e => 0"); page.mouse.move(700, 20); page.wait_for_timeout(50)
    assert 0 < held.evaluate('e => +getComputedStyle(e).opacity') < 1  # (on its way out)
    b = option(4).bounding_box(); page.mouse.move(b['x'] + 100, b['y'] + 100); path = []
    for _ in range(8): path.append(held.evaluate('e => [e.isConnected, Math.round(e.getBoundingClientRect().x), +getComputedStyle(e).opacity, e.querySelectorAll("[data-sheet]").length]')); page.wait_for_timeout(25)
    page.wait_for_timeout(500); path.append(held.evaluate('e => [e.isConnected, Math.round(e.getBoundingClientRect().x), +getComputedStyle(e).opacity, e.querySelectorAll("[data-sheet]").length]'))
    assert all(q[0] for q in path) and len({q[1] for q in path}) > 3 and max(q[3] for q in path) == 2 and path[-1][2:] == [1, 1], path  # (the same panel slid over, one page into the other)
    page.mouse.move(700, 5); page.wait_for_timeout(400); assert floating.count() == 0

    # Ctrl and a click: the preview opens, if it's folded
    page.get_by_role('radio', name='워크스페이스만').click(); expect(preview).to_have_count(0); option(3).click(modifiers=['Control'])
    expect(preview.first).to_be_visible(); assert chosen.count() == 0; third = option(3).get_attribute('data-page'); page.wait_for_timeout(900); expect(page.locator(f'[data-preview="{third}"]')).to_be_in_viewport()  # (none was selected: it only goes there)

    # Ctrl and the wheel: the zoom of what's under the pointer, and the browser's only elsewhere
    def zooms(): return [int(g.get_by_role('textbox', name='배율').input_value()) for g in (size, look)]
    def wheel(x, y): page.mouse.move(x, y); return page.evaluate("""([x, y]) => !document.elementFromPoint(x, y).dispatchEvent(new WheelEvent('wheel', { deltaY: -60, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }))""", [x, y])
    z0 = zooms(); assert z0[0] == 100 and fit_is('가로 맞춤')
    assert wheel(700, 400); page.wait_for_timeout(100); assert zooms()[0] > 110 and zooms()[1] == z0[1], zooms()
    assert wheel(1350, 400); page.wait_for_timeout(100); assert zooms()[1] > z0[1] * 1.1 and fit_is('자유 배율'), zooms()
    was = zooms(); assert not wheel(100, 500); assert zooms() == was
    size.get_by_role('button', name='100%로 되돌리기').click(); fits.get_by_role('radio', name='가로 맞춤').click()

    # dragging from beside a page: every page between the start and the end, in order
    def band(x1, y1, x2, y2, release=True):
        page.mouse.move(x1, y1); page.mouse.down(); page.mouse.move(x2, y2, steps=8)
        if release: page.mouse.up()
    picker.set_input_files([file('many.pdf', make_pdf(14))])
    expect(page.get_by_role('option')).to_have_count(14)
    page.wait_for_timeout(500)
    ys = [round(option(n).bounding_box()['y']) for n in range(1, 8)]; cols = ys.count(ys[0])
    assert 3 <= cols <= 5, cols
    a, z = option(cols).bounding_box(), option(cols + 2).bounding_box()  # (from the end of one row back to the second of the next)
    band(a['x'] + 8, a['y'] + 100, z['x'] + 50, z['y'] + 100, release=False); shot(page, 'band'); page.mouse.up()
    assert chosen_numbers() == [cols, cols + 1, cols + 2], chosen_numbers()
    c = option(1).bounding_box(); band(c['x'] + 8, c['y'] + 100, c['x'] + 60, c['y'] + 120, release=False)
    page.wait_for_timeout(50); assert chosen_numbers() == [1, cols, cols + 1, cols + 2], chosen_numbers()  # (besides those selected)
    page.keyboard.press('Escape'); page.mouse.up()
    assert chosen_numbers() == [cols, cols + 1, cols + 2], chosen_numbers()  # (called off)

    # from below the last row, it starts with the page it's under
    page.keyboard.press('Escape'); page.locator('main [data-scroller]').evaluate('e => e.scrollTo(0, 1e6)'); page.wait_for_timeout(500); u, v = option(13).bounding_box(), option(14).bounding_box()
    if u['y'] == v['y']: band(u['x'] + 30, u['y'] + u['height'] + 12, v['x'] + 60, v['y'] + 100); assert chosen_numbers()[-2:] == [13, 14], chosen_numbers()
    page.locator('main [data-scroller]').evaluate('e => e.scrollTo(0, 0)'); page.wait_for_timeout(400)

    # past an end it gives, and comes back: by wheel, and by key
    def bounces(act):
        area.evaluate("""e => { window.far = 0; const t0 = performance.now()
            const f = () => { far = Math.max(far, Math.abs(parseFloat(e.firstElementChild.style.translate.split(' ')[1]) || 0)); if (performance.now() - t0 < 1500) requestAnimationFrame(f) }; f() }""")
        act(); page.wait_for_timeout(1600)
        far = page.evaluate('far'); assert far > 5, far
        assert area.evaluate("e => e.firstElementChild.style.translate + e.style.translate") == ''
    page.mouse.move(a['x'] + 100, a['y'] + 100)
    bounces(lambda: page.mouse.wheel(0, -120))
    bounces(lambda: page.keyboard.press('End')); assert chosen_numbers() == [14]
    for key in ('ArrowRight', 'ArrowDown', 'PageDown', 'End'): bounces(lambda: page.keyboard.press(key))
    bounces(lambda: page.keyboard.press('Home')); assert chosen_numbers() == [1]
    for key in ('ArrowLeft', 'ArrowUp', 'PageUp', 'Home'): bounces(lambda: page.keyboard.press(key))
    page.keyboard.press('PageDown'); assert chosen_numbers()[0] > cols

    # run into by a trackpad's swipe, whose momentum goes on for a second: it bounces as it gets there, and is back
    # before the momentum is spent
    trace = area.evaluate("""async e => { e.scrollTop = 200; await new Promise(r => setTimeout(r, 400))
        const t0 = performance.now(); let dy = 60, reached = null, moved = null, rested = null, last = 0
        const pulled = () => Math.abs(parseFloat((e.firstElementChild.style.translate || e.style.translate).split(' ')[1]) || 0)
        for (let now = 0; now < 1300; now = performance.now() - t0) {
            const turn = new WheelEvent('wheel', { deltaY: -dy, bubbles: true, cancelable: true })
            if (e.dispatchEvent(turn)) e.scrollTop -= dy  // (as the browser would)
            dy = Math.max(1, dy * .95)
            await new Promise(requestAnimationFrame)
            if (reached === null && e.scrollTop <= 0) reached = now
            if (moved === null && pulled() > 1) moved = now
            if (moved !== null && pulled() > .3) last = now
        }
        return { reached, moved, last } }""")
    assert trace['moved'] is not None and trace['moved'] - trace['reached'] < 60 and trace['last'] < 1150, trace
    # with Ctrl, the preview slides to the page clicked
    page.keyboard.press('Control+a'); page.wait_for_timeout(300)
    tops = []
    page.locator('main [data-scroller]').evaluate('e => e.scrollTo(0, 200)'); page.wait_for_timeout(200)
    page.locator('[data-page][aria-posinset="9"]').click(modifiers=['Control'])
    for _ in range(12): tops.append(inside.evaluate('e => e.scrollTop')); page.wait_for_timeout(60)
    page.wait_for_timeout(500)
    assert len(set(tops)) > 3, tops
    ninth = page.locator('[data-page][aria-posinset="9"]').get_attribute('data-page')
    gap = page.locator(f'[data-preview="{ninth}"]').bounding_box()['y'] - inside.bounding_box()['y']; assert 0 <= gap < 20, gap
    expect(chosen).to_have_count(14)
