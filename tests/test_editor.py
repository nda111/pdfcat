"""The built editor in Chromium: files open as tabs, their pages are drawn, selected, moved, turned,
deleted, undone and saved, and the file saved is checked with pypdf. Build first (npm run build), then:
uv run python tests/test_editor.py [folder for screenshots]"""
import re, functools, http.server, io, pathlib, shutil, struct, sys, tempfile, threading, zipfile, zlib
from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Link
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject, NameObject, NumberObject, TextStringObject

ROOT = pathlib.Path(__file__).resolve().parent.parent
shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def make_pdf(count, password=None):
    """Pages saying "Page-A", "Page-B"..., each with a bookmark and a form field; A links to D, C is on its side"""
    w = PdfWriter()
    fields = ArrayObject()
    for i in range(count):
        letter = chr(65 + i % 26)
        page = w.add_blank_page(300, 400)
        content = DecodedStreamObject()
        content.set_data(f'0.8 0.1 0.1 rg 30 330 60 40 re f BT 0 g /F1 48 Tf 40 200 Td (Page-{letter}) Tj ET'.encode())
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        page[NameObject('/Contents')] = w._add_object(content)
        field = w._add_object(DictionaryObject({
            NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Widget'), NameObject('/FT'): NameObject('/Tx'),
            NameObject('/T'): TextStringObject(f'field-{letter}'), NameObject('/V'): TextStringObject(f'value-{letter}'),
            NameObject('/Rect'): ArrayObject(map(FloatObject, (40, 40, 200, 60))), NameObject('/P'): page.indirect_reference}))
        page[NameObject('/Annots')] = ArrayObject([field])
        fields.append(field)
        w.add_outline_item(title=f'mark-{letter}', page_number=i)
    if count >= 4:
        w.add_annotation(0, Link(rect=(40, 100, 200, 120), target_page_index=3))
        w.add_annotation(1, Link(rect=(40, 100, 200, 120), url='https://example.com/a?b=c'))
        w.pages[2][NameObject('/Rotate')] = NumberObject(90)
    w.root_object[NameObject('/AcroForm')] = DictionaryObject({NameObject('/Fields'): fields})
    w.add_metadata({'/Title': 'A title'})
    if password is not None: w.encrypt(password, 'owner')
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def file(name, data, mime='application/pdf'):
    return {'name': name, 'mimeType': mime, 'buffer': data}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    # under /pdfcat/, as on <user>.github.io
    shutil.copytree(ROOT / 'apps/web/dist', f'{tmp}/site/pdfcat')
    srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=f'{tmp}/site'))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    ctx = p.chromium.launch_persistent_context(
        f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', viewport={'width': 1500, 'height': 800})
    # (the system's dialogs can't be driven: files come through an input, and saving downloads; the preview as wide as the checks below count on)
    ctx.add_init_script("delete window.showSaveFilePicker; delete window.showOpenFilePicker; try { localStorage['pdfcat:side:preview'] ??= '{\"width\":340,\"open\":true}' } catch {}")
    problems = []
    page = ctx.new_page()
    page.on('pageerror', lambda e: (problems.append(str(e)), print('page error:', str(e)[:600], flush=True)))
    page.on('console', lambda m: (problems.append(m.text), print(m.type, m.text[:600], flush=True)) if m.type in ('error', 'warning') else None)

    def shot(pg, name):
        if shots:
            pg.wait_for_timeout(600)
            pg.screenshot(path=shots / f'{name}.png')

    def esc(): page.keyboard.press('Escape')
    def only(n): esc(); option(n).click()
    def button(name): return page.get_by_role('button', name=name, exact=True)
    def option(n): return page.get_by_role('option', name=f'{n} 페이지', exact=True)
    def ids(): return page.eval_on_selector_all('[data-page]', 'els => els.map(e => e.dataset.page)')
    def order(*want):
        page.wait_for_timeout(400)  # (a deleted page shrinks away first)
        got = ''.join(letters[i] for i in ids())
        assert got == ''.join(want), got
    def save():
        with page.expect_download() as d: button('저장').click()
        return pathlib.Path(d.value.path()).read_bytes()

    page.goto(f'http://localhost:{srv.server_port}/pdfcat/')
    expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
    picker = page.locator('input[type=file]')

    # what can't be opened says why
    picker.set_input_files([file('note.txt', b'x', 'text/plain'), file('locked.pdf', make_pdf(1, 'secret')), file('limited.pdf', make_pdf(1, ''))])
    for text in ('Markdown, HTML 파일만', 'locked.pdf 파일을 열 수 없습니다. 암호', 'limited.pdf 파일을 열 수 없습니다. 암호'):
        expect(page.get_by_text(text)).to_have_count(1)
    expect(page.locator('[data-page]')).to_have_count(0)

    # files dragged over the page: it says what dropping them does
    def drag_over(kind, mime): page.evaluate("""([kind, mime]) => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a', { type: mime })); window.dispatchEvent(new DragEvent(kind, { dataTransfer: d, bubbles: true, cancelable: true })) }""", [kind, mime])
    target = page.locator('[data-drop-target]')
    drag_over('dragover', 'application/pdf'); expect(target).to_contain_text('여기에 놓아서 열기'); shot(page, 'drop')
    drag_over('dragover', 'text/plain'); expect(target).to_contain_text('열 수 없는 종류')
    drag_over('dragover', ''); expect(target).to_contain_text('폴더는 열 수 없습니다')
    drag_over('dragleave', ''); expect(target).to_have_count(0)

    # the first one opened: what was there fades as the panels come in
    page.evaluate("""() => { window.seen = []; const f = () => { const e = document.querySelector('main h1')?.closest('main'), p = document.querySelector('aside[aria-label="페이지 보기"]')?.parentElement
        if (p) seen.push([e ? +getComputedStyle(e).opacity : null, +getComputedStyle(p).opacity]); if (seen.length < 40) requestAnimationFrame(f) }; f() }""")
    original = make_pdf(5)
    picker.set_input_files([file('b.pdf', make_pdf(2)), file('보고서.pdf', original)])
    tabs = page.get_by_role('complementary', name='열린 문서')
    expect(tabs.locator('[data-tab]')).to_have_count(2)
    expect(page.get_by_role('option')).to_have_count(5)
    page.wait_for_timeout(700); seen = page.evaluate('seen')
    assert sum(1 for e, _ in seen if e is not None and 0 < e < 1) >= 2 and sum(1 for _, q in seen if 0 < q < 1) >= 3, seen
    expect(page.locator('[data-page] canvas')).to_have_count(5)
    drawn = page.eval_on_selector_all('[data-page] canvas', """cs => cs.map(c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 60) return true
        return false })""")
    assert all(drawn), drawn  # (each has its red square)
    letters = dict(zip(ids(), 'ABCDE'))
    assert save() == original  # nothing changed: the very same file
    expect(button('페이지 삭제')).to_be_disabled()

    # a page clicked again is let go; of several, that one alone
    chosen = page.locator('[aria-selected=true]')
    option(1).click(); expect(chosen).to_have_count(1)
    option(1).click(); expect(chosen).to_have_count(0)
    option(1).click(); option(3).click(modifiers=['Shift']); option(2).click(); expect(chosen).to_have_count(2)
    option(5).click(); expect(chosen).to_have_count(3)  # (a click keeps those selected)
    page.keyboard.press('Escape')

    # selecting: one, with Ctrl, with Shift, by keyboard
    option(1).click(); option(3).click(modifiers=['Control'])
    expect(page.get_by_text('2개 선택됨', exact=True)).to_be_visible()
    option(5).click(modifiers=['Shift'])
    expect(page.get_by_text('4개 선택됨', exact=True)).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('[aria-selected=true]')).to_have_count(0)
    option(2).click(); page.keyboard.press('Shift+ArrowRight')
    expect(page.locator('[aria-selected=true]')).to_have_count(2)

    # dragging: B and C together to the end; Escape on the way leaves all as it was
    def drag(n, to, release=True):
        a, b = option(n).bounding_box(), option(to).bounding_box()
        page.mouse.move(a['x'] + 100, a['y'] + 100); page.mouse.down()
        page.mouse.move(b['x'] + b['width'] - 10, b['y'] + 90, steps=8)
        expect(page.locator('[data-drop-line]')).to_be_visible()
        if release: page.mouse.up()
    drag(2, 5, release=False); shot(page, 'drag'); page.keyboard.press('Escape'); page.mouse.up()
    order(*'ABCDE')
    drag(2, 5)
    order(*'ADEBC')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(1)
    page.keyboard.press('Control+z'); order(*'ABCDE')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)
    page.keyboard.press('Control+Shift+z'); order(*'ADEBC')

    # by keyboard: A one place on; then turned, and D deleted
    only(1); page.keyboard.press('Alt+ArrowRight'); order(*'DAEBC')
    button('시계 방향으로 회전').click()
    only(5); button('반시계 방향으로 회전').click()
    only(1); page.keyboard.press('Delete'); order(*'AEBC')
    shot(page, 'edited')
    page.emulate_media(color_scheme='dark'); option(2).click(); shot(page, 'dark'); esc()

    page.emulate_media(color_scheme='light')

    # everything undone at once, then done again one by one; and the other way round
    button('모두 실행 취소').click(); order(*'ABCDE')
    expect(button('실행 취소')).to_be_disabled()
    button('다시 실행').click(); order(*'ADEBC')
    button('다시 실행').click(); order(*'DAEBC')
    button('모두 다시 실행').click(); order(*'AEBC')
    expect(button('다시 실행')).to_be_disabled()
    button('실행 취소').click(); order(*'DAEBC')
    button('다시 실행').click(); order(*'AEBC')

    # the file saved: the order, the turns, and what belongs to the document; nothing of D
    data = save()
    if shots: (shots / 'saved.pdf').write_bytes(data)
    r = PdfReader(io.BytesIO(data), strict=True)
    assert [pg.extract_text().strip() for pg in r.pages] == ['Page-A', 'Page-E', 'Page-B', 'Page-C']
    assert [pg.rotation for pg in r.pages] == [90, 0, 0, 0]  # (C was at 90, turned back)
    assert [(o.title, r.get_destination_page_number(o)) for o in r.outline] == [('mark-A', 0), ('mark-B', 2), ('mark-C', 3), ('mark-E', 1)], r.outline
    assert set(r.get_fields()) == {'field-A', 'field-B', 'field-C', 'field-E'}
    assert r.metadata.title == 'A title'
    everything = b''
    for n in range(1, r.trailer['/Size']):
        try: o = r.get_object(n)
        except Exception: continue
        if o is None: continue
        everything += repr(o).encode() + (o.get_data() if hasattr(o, 'get_data') else b'')
    assert b'Page-A' in everything and b'value-A' in everything
    for left in (b'Page-D', b'value-D', b'field-D', b'mark-D'): assert left not in everything, left
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)

    # a page deleted: the others glide into its place, rather than jump
    option(1).click(); page.keyboard.press('Escape')
    before = option(4).bounding_box()['x']
    last = page.locator('[data-page]').nth(3)
    handle = last.element_handle()
    option(1).click(); page.keyboard.press('Delete')
    xs = page.evaluate("""el => new Promise(done => { const xs = []; const t0 = performance.now()
        const f = () => { xs.push(el.getBoundingClientRect().x); performance.now() - t0 < 700 ? requestAnimationFrame(f) : done(xs) }; f() })""", handle)
    assert len({round(x) for x in xs if min(before, xs[-1]) + 5 < x < max(before, xs[-1]) - 5}) >= 3, xs
    page.keyboard.press('Control+z'); order(*'AEBC')

    # its name: from the file; changed, it's so in the list, and for the file saved; undone as any change
    def rename(old, new):
        box = page.get_by_role('textbox', name='이름 수정'); expect(box).to_have_value(old)
        box.click(); assert page.evaluate('getSelection().toString()') == old; page.keyboard.type(new); page.keyboard.press('Enter')
    rename('보고서.pdf', '새 이름')
    expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('새 이름')
    with page.expect_download() as d: button('저장').click()
    assert d.value.suggested_filename == '새 이름.pdf'
    page.keyboard.press('Control+z'); expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('보고서.pdf')
    page.get_by_role('textbox', name='이름 수정').click()
    page.keyboard.type('x'); page.keyboard.press('Delete'); page.keyboard.press('Escape')  # (typed, then dropped; no page deleted)
    expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('보고서.pdf'); order(*'AEBC')

    # the zoom: typed, kept to its limits, and back
    size = page.get_by_role('group', name='화면에 보이는 페이지 크기'); number = size.get_by_role('textbox', name='배율')
    def type_zoom(text): number.click(); page.keyboard.type(text); page.keyboard.press('Enter')
    type_zoom('150'); expect(number).to_have_value('150')
    page.wait_for_timeout(500); assert 240 <= round(option(1).bounding_box()['width']) <= 360
    type_zoom('9999'); type_zoom('abc'); expect(number).to_have_value('500')
    size.get_by_role('button', name='100%로 되돌리기').click(); expect(number).to_have_value('100')

    # the preview panel: the pages selected, or all; folded and resized
    preview = page.locator('[data-preview]')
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
    panel = page.get_by_role('complementary', name='페이지 보기')
    edge = page.get_by_role('separator', name='페이지 보기'); b = edge.bounding_box()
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
    fits = page.get_by_role('radiogroup', name='맞춤')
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
    look = page.get_by_role('group', name='페이지 보기의 크기'); w0 = preview.nth(1).bounding_box()['width']
    look.get_by_role('textbox', name='배율').click(); page.keyboard.type('200'); page.keyboard.press('Enter')
    page.wait_for_timeout(300); assert abs(preview.nth(1).bounding_box()['width'] - 2 * 300 * 96 / 72) < 3 and fit_is('자유 배율') and 160 <= round(option(1).bounding_box()['width']) <= 240
    inside = panel.locator('[data-scroller]'); b = inside.bounding_box()
    page.mouse.move(b['x'] + 250, b['y'] + 300); was = inside.evaluate('e => e.scrollLeft'); page.mouse.down(); page.mouse.move(b['x'] + 50, b['y'] + 250, steps=5); page.mouse.up(); assert inside.evaluate('e => e.scrollLeft') == was
    was = inside.evaluate('e => e.scrollLeft'); page.mouse.wheel(60, 0); page.wait_for_timeout(300); assert inside.evaluate('e => e.scrollLeft') > was + 30
    fits.get_by_role('radio', name='가로 맞춤').click()

    # a page under the pointer shows bigger at once; gone at once on leaving
    floating = page.locator('[data-hover-preview]')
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
    def chosen_numbers(): return page.eval_on_selector_all('[data-page]', "els => els.flatMap((e, i) => e.ariaSelected === 'true' ? [i + 1] : [])")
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
    area = page.locator('main [data-scroller]')
    def bounces(act):
        area.evaluate("""e => { window.far = 0; const t0 = performance.now()
            const f = () => { far = Math.max(far, Math.abs(parseFloat(e.style.translate.split(' ')[1]) || 0)); if (performance.now() - t0 < 1500) requestAnimationFrame(f) }; f() }""")
        act(); page.wait_for_timeout(1600)
        far = page.evaluate('far'); assert far > 5, far
        assert area.evaluate('e => e.style.translate') == ''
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
        const pulled = () => Math.abs(parseFloat(e.style.translate.split(' ')[1]) || 0)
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

    # the documents: dragged into order; several shown together, with one history
    def names(): return page.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent)")
    def tab(name): return tabs.locator(f'[data-name]:has(.block:text-is("{name}"))')
    assert names() == ['b.pdf', '보고서.pdf', 'many.pdf'], names()
    f, g = tab('many.pdf').bounding_box(), tab('b.pdf').bounding_box()
    page.mouse.move(f['x'] + 40, f['y'] + 15); page.mouse.down(); page.mouse.move(g['x'] + 40, g['y'] + 5, steps=8)
    expect(tabs.locator('[data-drop-line]')).to_be_visible(); page.mouse.up()
    page.wait_for_timeout(400); assert names() == ['many.pdf', 'b.pdf', '보고서.pdf'], names()
    tab('b.pdf').click(); expect(page.get_by_role('option')).to_have_count(2)
    tab('보고서.pdf').click(modifiers=['Shift'])
    expect(page.locator('[data-doc]')).to_have_count(2); expect(page.get_by_role('option')).to_have_count(6)
    page.keyboard.press('Escape')
    items = page.get_by_role('option')
    items.nth(1).click(); items.nth(2).click(modifiers=['Shift'])  # (the last of one and the first of the other)
    expect(chosen).to_have_count(2); expect(preview).to_have_count(2)
    button('시계 방향으로 회전').click(); shot(page, 'together')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(2)
    page.keyboard.press('Control+z'); expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)
    page.keyboard.press('Escape')
    # one of several let go: it fades, rather than vanish
    gone = page.locator('[data-section]').first.element_handle()
    tab('b.pdf').click(modifiers=['Control'])
    assert gone.evaluate("e => new Promise(r => setTimeout(() => r(e.isConnected && +getComputedStyle(e).opacity < 1), 70))")
    expect(page.locator('[data-section]')).to_have_count(1)

    # the list's last line is for opening more, right under the documents
    b1, b2 = tabs.locator('[data-tab]').last.bounding_box(), tabs.get_by_role('button', name='파일 열기').bounding_box()
    assert 0 <= b2['y'] - b1['y'] - b1['height'] < 12, (b1, b2)

    tab('many.pdf').click(); button('many.pdf 닫기').click()
    tab('보고서.pdf').click(); expect(page.get_by_role('option')).to_have_count(4)

    # the menu: for the page under the pointer, with its keys
    page.keyboard.press('Escape'); option(2).click(button='right')
    menu = page.get_by_role('menu'); expect(menu).to_be_visible(); assert chosen_numbers() == []; shot(page, 'menu')
    for name, key in (('이미지로 복사', 'Ctrl+C'), ('파일로 저장…', 'Ctrl+Shift+S'), ('내보내기', 'P'), ('글자 인식 (OCR)', 'O'), ('반시계 방향으로 회전', '['), ('시계 방향으로 회전', ']'), ('페이지 추출', 'E'), ('나누기', 'S'), ('모두 선택', 'Ctrl+A'), ('페이지 삭제', 'Delete')):
        expect(menu.get_by_role('menuitem', name=f'{name} {key}', exact=True)).to_be_visible()
    menu.get_by_role('menuitem', name='페이지 삭제').click(); order(*'ABC')
    page.keyboard.press('Control+z'); order(*'AEBC')
    only(2); page.keyboard.press(']'); page.keyboard.press('['); order(*'AEBC')

    # one page as an image, or as a file; of several, there's no image
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    only(1); page.keyboard.press('Control+c'); expect(page.get_by_text('이미지로 복사했습니다')).to_be_visible()
    w, h = page.evaluate("navigator.clipboard.read().then(async ([i]) => { const b = await createImageBitmap(await i.getType('image/png')); return [b.width, b.height] })")
    assert w > h > 700, (w, h)  # (A is on its side)
    with page.expect_download() as d: page.keyboard.press('Control+Shift+s')
    assert d.value.suggested_filename == '보고서 (1).pdf' and len(PdfReader(d.value.path()).pages) == 1
    option(2).click(); option(2).click(button='right'); expect(menu.get_by_role('menuitem', name='파일로 저장')).to_be_visible(); expect(menu.get_by_role('menuitem', name='이미지로 복사')).to_have_count(0); esc()
    page.evaluate("""() => { window.asked = []; window.showSaveFilePicker = async o => { asked.push(o.types.map(t => t.description)); return { name: 'x.png', createWritable: async () => ({ write: async b => { window.wrote = b.type }, close: async () => {} }) } } }""")
    page.wait_for_timeout(300); page.keyboard.press('Control+Shift+s'); page.wait_for_timeout(600); assert page.evaluate('[asked, wrote]') == [[['PDF']], 'application/pdf']
    only(1); page.keyboard.press('Control+Shift+s'); page.wait_for_timeout(600); assert page.evaluate('[asked[1], wrote]') == [['PDF', 'PNG', 'JPEG'], 'image/png']
    page.evaluate('() => { delete window.showSaveFilePicker }')

    # extracted: a document of its own, under the one it's from
    def texts(data): return [pg.extract_text().strip()[-1] for pg in PdfReader(io.BytesIO(data), strict=True).pages]
    def shown_names(): page.wait_for_timeout(500); return page.eval_on_selector_all('[data-section]', 'els => els.map(e => e.ariaLabel)')
    page.keyboard.press('Escape'); option(1).click(); option(3).click(modifiers=['Control']); page.keyboard.press('e')
    assert shown_names() == ['보고서 (1, 3)'] and names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    # undone, it's gone, and the one it's from is shown; done again, it's back
    page.keyboard.press('Control+z'); assert shown_names() == ['보고서.pdf'] and names() == ['b.pdf', '보고서.pdf'], names()
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    tab('보고서 (1, 3)').click(); page.wait_for_timeout(400)
    data = save(); assert texts(data) == ['A', 'B']
    assert set(PdfReader(io.BytesIO(data)).get_fields()) == {'field-A', 'field-B'}

    # split, as typed; what can't be is said
    tab('보고서.pdf').click(); assert shown_names() == ['보고서.pdf']
    page.keyboard.press('Escape'); button('나누기').click()
    dialog = page.get_by_role('dialog'); field = dialog.get_by_role('textbox', name='범위 지정')
    field.fill('1-9'); expect(dialog).to_contain_text('1부터 4까지'); expect(dialog.get_by_role('button', name='나누기')).to_be_disabled()
    field.fill('1-3, 4-'); expect(dialog).to_contain_text('문서 2개: 1-3 / 4'); shot(page, 'split'); dialog.get_by_role('button', name='나누기').click()
    page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)', '보고서 (1-3)', '보고서 (4)'], names()
    page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(400); assert len(names()) == 5, names()
    button('보고서.pdf: 접기').click(); expect(tabs.locator('[data-tab]')).to_have_count(2)
    button('보고서.pdf: 펼치기').click(); expect(tabs.locator('[data-tab]')).to_have_count(5)

    # merged: pages, bookmarks and fields of both (those named alike told apart), and links to their own pages
    button('합치기').click(); boxes = dialog.get_by_role('checkbox')
    assert [b.is_checked() for b in boxes.all()] == [True, True, False, False, False]
    grip = dialog.get_by_role('button', name='보고서.pdf 옮기기'); b1, b2 = grip.bounding_box(), dialog.get_by_role('button', name='b.pdf 옮기기').bounding_box()
    page.mouse.move(b1['x'] + 10, b1['y'] + 15); page.mouse.down(); page.mouse.move(b1['x'] + 10, b1['y'], steps=4); page.mouse.move(b2['x'] + 10, b2['y'] + 2, steps=10); page.wait_for_timeout(200); page.mouse.up(); page.wait_for_timeout(400)
    def listed(): return [e.get_attribute('aria-label') for e in dialog.get_by_role('checkbox').all()]
    assert listed()[:2] == ['보고서.pdf', 'b.pdf'], listed()
    grip.focus(); page.keyboard.press('ArrowDown'); page.wait_for_timeout(300); assert listed()[:2] == ['b.pdf', '보고서.pdf'], listed(); page.keyboard.press('ArrowUp'); page.wait_for_timeout(300)
    shot(page, 'merge'); dialog.get_by_role('button', name='2개 합치기').click()
    assert shown_names() == ['합본']
    expect(tabs.locator('[data-tab]').last).to_contain_text('보고서.pdf, b.pdf 합침')
    data = save(); assert texts(data) == ['A', 'E', 'B', 'C', 'A', 'B'], texts(data)
    r = PdfReader(io.BytesIO(data), strict=True)
    assert [(o.title[-1], r.get_destination_page_number(o)) for o in r.outline] == [('A', 0), ('B', 2), ('C', 3), ('E', 1), ('A', 4), ('B', 5)], r.outline
    assert set(r.get_fields()) == {'field-A', 'field-B', 'field-C', 'field-E', 'field-A (2)', 'field-B (2)'}, set(r.get_fields())
    assert r.metadata.title == '합본'

    # pages dragged to another document: in the workspace, and onto its line in the list; with Ctrl, copied
    def drop(source, x, y, ctrl=False):
        b = source.bounding_box(); page.mouse.move(b['x'] + 100, b['y'] + 100); page.mouse.down()
        page.mouse.move(x, y, steps=8)
        if ctrl: page.keyboard.down('Control')
        page.wait_for_timeout(50); page.mouse.up()
        if ctrl: page.keyboard.up('Control')
        page.wait_for_timeout(500)
    def counts(): return page.eval_on_selector_all('[data-doc]', 'els => els.map(e => e.children.length)')
    tab('b.pdf').click(); tab('보고서.pdf').click(modifiers=['Shift']); page.wait_for_timeout(500)
    page.keyboard.press('Escape'); assert counts() == [2, 4], counts()
    b = items.nth(2).bounding_box(); drop(items.nth(1), b['x'] + 4, b['y'] + 100)  # (B of b.pdf, before all of the other)
    assert counts() == [1, 5], counts()
    esc(); drop(items.nth(0), b['x'] + 4, b['y'] + 100); expect(page.get_by_text('페이지가 하나도 없는 문서')).to_be_visible(); assert counts() == [1, 5]
    page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert counts() == [2, 4], counts()
    esc(); items.nth(2).click(); b = items.nth(5).bounding_box(); drop(items.nth(3), b['x'] + b['width'] - 4, b['y'] + 100)  # (one not selected, by itself: what's selected stays so)
    assert page.eval_on_selector_all('[data-page]', "els => els.map(e => e.ariaSelected === 'true')").index(True) == 2 and chosen.count() == 1
    page.keyboard.press('Control+z'); page.wait_for_timeout(400)
    b = tab('보고서.pdf').bounding_box(); esc(); drop(items.nth(0), b['x'] + 30, b['y'] + 15, ctrl=True)
    assert counts() == [2, 5], counts()
    drop(items.nth(0), b['x'] + 30, b['y'] + 15, ctrl=True); assert counts() == [2, 6] or counts() == [2, 7], counts()
    tab('보고서.pdf').click(); page.wait_for_timeout(500); data = save()
    assert texts(data)[:5] == ['A', 'E', 'B', 'C', 'A'] and set(texts(data)[5:]) == {'A'}, texts(data)  # (the same page twice)
    # the list's own keys: D closes, with the menu open or the document's line clicked
    tab('b.pdf').click(button='right'); expect(menu.get_by_role('menuitem', name='다른 문서 닫기 Shift+D')).to_be_visible(); expect(menu.get_by_role('menuitem', name='나누기… S')).to_be_visible(); expect(menu.get_by_role('menuitem', name='인쇄… Ctrl+P')).to_be_visible(); expect(menu.get_by_role('menuitem', name='닫기 D', exact=True)).to_be_visible(); esc(); page.wait_for_timeout(300)
    n = len(names()); tab('합본').click(); page.wait_for_timeout(200); page.keyboard.press('d'); page.wait_for_timeout(500); assert len(names()) == n - 1 and '합본' not in names(), names()
    tab('보고서.pdf').click(); page.wait_for_timeout(400)

    # a part stands by itself: from the menu, or dragged clear of the others
    def depth(name): return tabs.locator(f'[data-tab]:has(.block:text-is("{name}"))').locator(':scope > span[aria-hidden]').count()
    assert depth('보고서 (1, 3)') == 1; tab('보고서 (1, 3)').click(button='right'); shot(page, 'tab-menu')
    menu.get_by_role('menuitem', name='트리에서 독립').click(); page.wait_for_timeout(400); assert depth('보고서 (1, 3)') == 0 and depth('보고서 (4)') == 1
    b = tab('보고서 (4)').bounding_box(); g = tab('b.pdf').bounding_box(); page.mouse.move(b['x'] + 40, b['y'] + 15); page.mouse.down(); page.mouse.move(g['x'] + 40, g['y'] + 5, steps=8); page.wait_for_timeout(50); page.mouse.up()
    page.wait_for_timeout(400); assert depth('보고서 (4)') == 0 and names()[0] == '보고서 (4)', names()
    # renamed there too; closed by its button, however long the pointer is on it
    tab('보고서 (4)').click(button='right'); menu.get_by_role('menuitem', name='이름 수정').click(); expect(tabs.get_by_role('textbox', name='이름 수정')).to_be_focused(); page.keyboard.type('넷'); page.keyboard.press('Enter'); page.wait_for_timeout(300); assert names()[0] == '넷', names()
    page.wait_for_timeout(300); tab('넷').click(button='right'); expect(menu).to_be_visible(); page.keyboard.press('F2'); field = tabs.get_by_role('textbox', name='이름 수정'); expect(field).to_be_focused(); page.keyboard.type('다섯'); page.keyboard.press('Enter'); page.wait_for_timeout(400); assert names()[0] == '다섯', names()
    tab('다섯').click(); page.wait_for_timeout(300); option(1).click(); page.keyboard.press('F2'); expect(field).to_be_focused(); page.keyboard.type('넷'); page.keyboard.press('Enter'); page.wait_for_timeout(400); assert names()[0] == '넷', names()
    tab('넷').click(); page.mouse.move(700, 5); row = tabs.locator('[data-tab]').first; x = row.get_by_role('button', name='닫기').bounding_box()
    page.mouse.move(x['x'] + 12, x['y'] + 12); page.wait_for_timeout(600); page.mouse.click(x['x'] + 12, x['y'] + 12)
    button('저장 안 함').click(); page.wait_for_timeout(400); assert names()[0] == 'b.pdf', names()
    tab('보고서.pdf').click(); page.wait_for_timeout(400)

    button('모두 실행 취소').click(); page.wait_for_timeout(500); order(*'ABCDE'); button('다시 실행').click(); button('실행 취소').click()

    # loaded again: all as it was, the history too; a file whose copy is gone is said to be
    was = names(); page.wait_for_timeout(600)
    page.reload(); expect(page.locator('[data-tab]')).to_have_count(len(was)); assert names() == was and shown_names() == ['보고서.pdf']
    expect(page.locator('[data-page] canvas')).to_have_count(5)
    assert page.eval_on_selector_all('[data-page]', 'e => e.length') == 5
    expect(button('실행 취소')).to_be_disabled(); button('모두 다시 실행').click(); page.wait_for_timeout(400); assert counts()[0] >= 6
    # in two tabs: the same documents; what's done in one is there in the other, undone in either, each looking at its own
    second = ctx.new_page(); second.on('pageerror', lambda e: problems.append(str(e))); second.goto(page.url); expect(second.locator('[data-tab]')).to_have_count(len(names()))
    def both(): page.wait_for_timeout(500); return [pg.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent + e.querySelector('[data-row] span.tabular-nums').textContent)") for pg in (page, second)]
    one, two = both(); assert one == two, (one, two)
    second.locator('[data-name]:has(.block:text-is("b.pdf"))').click(); second.wait_for_timeout(400); second.locator('[data-page]').first.click(); second.keyboard.press('Delete')
    one, two = both(); assert one == two and one[0] == 'b.pdf1', (one, two)
    assert page.eval_on_selector_all('[data-section]', 'e => e.map(x => x.ariaLabel)') == ['보고서.pdf']
    second.locator('input[type=file]').set_input_files([file('둘째.pdf', make_pdf(3))]); one, two = both(); assert one == two and one[-1] == '둘째.pdf3', (one, two)
    page.bring_to_front(); tab('둘째.pdf').click(); expect(page.locator('[data-page] canvas').first).to_be_visible(); page.wait_for_timeout(400); only(1); page.keyboard.press('Delete'); one, two = both(); assert one == two and one[-1] == '둘째.pdf2', (one, two)
    second.bring_to_front(); second.keyboard.press('Control+z'); one, two = both(); assert one == two and one[-1] == '둘째.pdf3', (one, two)
    page.bring_to_front(); tab('b.pdf').click(); page.wait_for_timeout(300); page.keyboard.press('Control+z'); one, two = both(); assert one == two and one[0] == 'b.pdf2', (one, two)
    second.close(); tab('둘째.pdf').click(); page.wait_for_timeout(300); page.keyboard.press('Escape'); expect(page.locator('[data-page] canvas')).to_have_count(3)
    tabs.locator('[data-tab]').last.get_by_role('button', name='닫기').click(); tab('보고서.pdf').click()
    page.wait_for_timeout(500)
    page.evaluate("""() => new Promise((done, fail) => { const r = indexedDB.open('pdfcat'); r.onsuccess = () => {
        const tx = r.result.transaction(['sources', 'session'], 'readwrite')
        tx.objectStore('session').get('state').onsuccess = e => tx.objectStore('sources').delete(e.target.result.docs[0].baseId)
        tx.oncomplete = () => { r.result.close(); done() }; tx.onerror = fail } })""")
    page.reload(); expect(tabs.locator('[data-tab]').first).to_contain_text('파일을 찾을 수 없음')
    tab('b.pdf').click(); expect(page.get_by_role('region', name='b.pdf').get_by_text('파일을 찾을 수 없음')).to_be_visible(); shot(page, 'missing')
    expect(button('저장')).to_have_count(0)
    # (closed until one is left: those made here ask, being never saved)
    while tabs.locator('[data-tab]').count() > 0:
        n = tabs.locator('[data-tab]').count()
        tabs.locator('[data-tab]').last.hover(); tabs.locator('[data-tab]').last.get_by_role('button', name='닫기').click()
        if button('저장 안 함').count(): button('저장 안 함').click()
        expect(tabs.locator('[data-tab]')).to_have_count(n - 1) if n > 1 else expect(tabs).to_have_count(0)
    page.wait_for_timeout(600); page.reload(); expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
    left = page.evaluate("""() => new Promise(done => { setTimeout(() => { const r = indexedDB.open('pdfcat'); r.onsuccess = () => {
        r.result.transaction('sources').objectStore('sources').count().onsuccess = e => { r.result.close(); done(e.target.result) } } }, 1600) })""")
    assert left == 0, left  # (a document closed leaves no copy behind, after the visit it can be had back on)
    picker.set_input_files([file('b.pdf', make_pdf(2)), file('보고서.pdf', make_pdf(4))]); expect(page.get_by_role('option')).to_have_count(4)
    letters = dict(zip(ids(), 'AEBC'))

    # every page can't be deleted; closing with changes asks
    page.keyboard.press('Control+a'); page.keyboard.press('Delete')
    expect(page.get_by_text('하나 이상 있어야')).to_be_visible()
    order(*'AEBC')
    button('시계 방향으로 회전').click()
    button('보고서.pdf 닫기').click()
    expect(page.get_by_role('dialog')).to_contain_text('보고서.pdf'); shot(page, 'closing')
    button('취소').click(); expect(page.get_by_role('option')).to_have_count(4)
    button('보고서.pdf 닫기').click(); button('저장 안 함').click()
    expect(page.get_by_role('option')).to_have_count(2)  # (the other file)
    # closing is undone and done again too, with the changes that weren't saved
    page.keyboard.press('Control+z'); page.wait_for_timeout(500); assert names() == ['b.pdf', '보고서.pdf'] or names() == ['보고서.pdf', 'b.pdf'], names()
    order(*'AEBC'); assert shown_names() == ['보고서.pdf']; page.keyboard.press('Control+Shift+z'); expect(page.locator('[data-tab]')).to_have_count(1)
    button('b.pdf 닫기').click()
    expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
    button('b.pdf 다시 열기').click(); expect(page.locator('[data-tab]')).to_have_count(1); button('b.pdf 닫기').click(); expect(page.locator('[data-tab]')).to_have_count(0)

    # cropped: the frame drawn on one page goes for all, each as it's turned; applied in one step, and so in the file
    picker.set_input_files([file('자르기.pdf', make_pdf(4))]); page.wait_for_timeout(900)
    page.keyboard.press('c'); bar = page.locator('[data-crop-bar]'); expect(bar).to_be_visible(); page.wait_for_timeout(500); f = page.locator('[data-frame]').first.bounding_box()
    page.mouse.move(f['x'] + f['width'] * 0.1, f['y'] + f['height'] * 0.1); page.mouse.down(); page.mouse.move(f['x'] + f['width'] * 0.9, f['y'] + f['height'] * 0.8, steps=6); page.mouse.up(); page.wait_for_timeout(100); shot(page, 'crop')
    page.keyboard.press('Enter'); expect(bar).to_have_count(0); page.wait_for_timeout(600)
    r = option(1).locator('[data-sheet]').bounding_box(); assert abs(r['width'] / r['height'] - 240 / 280) < 0.02, r
    boxes = [[round(float(v)) for v in q.cropbox] for q in PdfReader(io.BytesIO(save()), strict=True).pages]
    # (from the edges as they're seen: left and right 30, top 40 and bottom 80; the third is on its side)
    assert all(abs(a - b) <= 3 for got, want in zip(boxes, [[30, 80, 270, 360]] * 2 + [[40, 30, 220, 370]] + [[30, 80, 270, 360]]) for a, b in zip(got, want)), boxes
    only(1); page.keyboard.press('c'); button('페이지 전체').click(); page.keyboard.press('Enter'); page.wait_for_timeout(500); r = option(1).locator('[data-sheet]').bounding_box(); assert abs(r['width'] / r['height'] - 0.75) < 0.02, r
    page.keyboard.press('c'); page.keyboard.press('Escape'); expect(bar).to_have_count(0); assert chosen_numbers() == [1]
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert button('실행 취소').is_enabled()  # (there's a document closed before)

    # a watermark and page numbers: seen at once, applied in a step each, and in the file; numbers follow the pages
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(200); page.keyboard.press('Control+z'); esc(); page.keyboard.press('w'); bar = page.locator('[data-mark-bar]'); expect(bar.get_by_role('textbox')).to_be_focused()
    page.keyboard.type('대외비 X'); expect(page.locator('[data-preview] [data-marks]').first).to_contain_text('대외비 X'); expect(page.locator('[data-page] [data-marks]')).to_have_count(0); page.keyboard.press('Enter'); expect(page.locator('[data-page] [data-marks]')).to_have_count(4)
    page.keyboard.press('n'); bar.get_by_role('spinbutton').fill('5'); bar.get_by_role('button', name='형식').click(); page.get_by_role('menuitemradio', name='1 / 12').click(); bar.get_by_role('button', name='적용').click(); expect(bar).to_have_count(0); page.wait_for_timeout(500); shot(page, 'marks')
    said = [q.extract_text() for q in PdfReader(io.BytesIO(save()), strict=True).pages]; assert all('대외비 X' in q and f'{5 + i} / 8' in q for i, q in enumerate(said)), said
    only(1); page.keyboard.press('Delete'); page.wait_for_timeout(500); esc(); assert [e.text_content()[-5:] for e in page.locator('[data-page] [data-marks]').all()] == ['5 / 7', '6 / 7', '7 / 7']; page.keyboard.press('Control+z'); page.wait_for_timeout(400)

    # another language, at once; kept
    button('언어').click(); page.get_by_role('menuitemradio', name='English').click(); expect(button('Save')).to_be_visible(); page.wait_for_timeout(300); page.reload(); expect(button('Save')).to_be_visible()
    button('Language').click(); page.get_by_role('menuitemradio', name='한국어').click(); expect(button('저장')).to_be_visible(); page.wait_for_timeout(300); button('자르기.pdf 닫기').click(); expect(page.locator('[data-tab]')).to_have_count(0)

    # a document's name stays at the top; the next one's pushes it out
    picker.set_input_files([file('x.pdf', make_pdf(12)), file('y.pdf', make_pdf(26))]); page.wait_for_timeout(800)
    tabs.locator('[data-name]').first.click(); tabs.locator('[data-name]').last.click(modifiers=['Shift']); page.wait_for_timeout(500)
    def heads(): return page.evaluate("""() => { const v = document.querySelector('main [data-scroller]').getBoundingClientRect().top
        return [...document.querySelectorAll('[data-section] header')].map(h => Math.round(h.getBoundingClientRect().top - v)) }""")
    area.evaluate('e => e.scrollTo(0, 300)'); page.wait_for_timeout(300); h = heads(); assert h[0] == 0 and h[1] > 48, h
    area.evaluate("e => e.scrollTop += document.querySelectorAll('[data-section] header')[1].getBoundingClientRect().top - e.getBoundingClientRect().top - 20"); page.wait_for_timeout(300); h = heads(); assert h[0] < 0 and 15 < h[1] < 25, h
    area.evaluate('e => e.scrollTop += 200'); page.wait_for_timeout(300); h = heads(); assert h[0] < -40 and h[1] == 0, h; shot(page, 'sticky')

    # a long one: only the pages near sight are there at all, and all of it is reached
    picker.set_input_files([file('long.pdf', make_pdf(600))])
    expect(page.locator('main footer')).to_contain_text('600 페이지'); page.wait_for_timeout(1500)
    n = page.locator('[data-page]').count(); assert 10 < n < 80, n
    page.keyboard.press('End'); last = page.locator('[data-page][aria-posinset="600"]'); expect(last.locator('canvas')).to_have_count(1); expect(last).to_be_focused(); expect(last).to_be_in_viewport()
    page.keyboard.press('Control+a'); expect(page.get_by_text('600개 선택됨', exact=True)).to_be_visible()

    # images: in order, on pages their own size or on A4; saved as they're opened, one with its camera's note of which way up
    def png(w, h, rgb): raw = b''.join(b'\0' + bytes(rgb) * w for _ in range(h)); c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d)); return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw)) + c(b'IEND', b'')
    jpg = bytes(page.evaluate("async () => { const c = new OffscreenCanvas(400, 200); const x = c.getContext('2d'); x.fillStyle = 'blue'; x.fillRect(0, 0, 400, 200); return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())] }"))
    exif = b'Exif\0\0' + b'MM\0*\0\0\0\x08\0\x01' + struct.pack('>HHIHH', 0x0112, 3, 1, 6, 0) + b'\0\0\0\0'
    turned = jpg[:2] + b'\xff\xe1' + struct.pack('>H', len(exif) + 2) + exif + jpg[2:]
    picker.set_input_files([file('빨강.png', png(200, 100, (220, 30, 30)), 'image/png'), file('파랑.jpg', jpg, 'image/jpeg'), file('세움.jpg', turned, 'image/jpeg')])
    expect(dialog).to_contain_text('이미지를 PDF로'); expect(dialog.locator('[data-sortable]')).to_have_count(3); shot(page, 'images')
    dialog.get_by_role('button', name='파랑.jpg 옮기기').focus(); page.keyboard.press('ArrowUp'); page.wait_for_timeout(300)
    dialog.get_by_role('button', name='이미지 3개로 PDF 만들기').click(); expect(dialog).to_have_count(0)
    expect(page.get_by_role('textbox', name='이름 수정').last).to_have_value('파랑 외 2개.pdf'); page.wait_for_timeout(600)
    data = save(); boxes = [tuple(round(float(v)) for v in pg.mediabox[2:]) for pg in PdfReader(io.BytesIO(data)).pages]; assert boxes == [(300, 150), (150, 75), (150, 300)], boxes
    picker.set_input_files([file('빨강.png', png(200, 100, (220, 30, 30)), 'image/png')]); dialog.get_by_role('radio', name='A4').check(); dialog.get_by_role('radio', name='좁게').check(); page.keyboard.press('Enter'); expect(dialog).to_have_count(0); page.wait_for_timeout(600)
    data = save(); boxes = [tuple(round(float(v)) for v in pg.mediabox[2:]) for pg in PdfReader(io.BytesIO(data)).pages]; assert boxes == [(842, 595)], boxes

    # pages as images: one by itself, more in a ZIP file
    tab('파랑 외 2개.pdf').click(); page.wait_for_timeout(500); esc(); page.keyboard.press('p'); dialog.get_by_role('radio', name='72 dpi').check(); shot(page, 'export')
    with page.expect_download() as d: dialog.get_by_role('button', name='내보내기').click()
    assert d.value.suggested_filename == '파랑 외 2개.zip'
    with zipfile.ZipFile(d.value.path()) as z:
        assert z.testzip() is None and z.namelist() == ['파랑 외 2개-1.png', '파랑 외 2개-2.png', '파랑 외 2개-3.png'], z.namelist()
        sizes = [struct.unpack('>II', z.read(n)[16:24]) for n in z.namelist()]; assert sizes == [(300, 150), (150, 75), (150, 300)], sizes
    expect(dialog).to_have_count(0); option(2).click(); page.keyboard.press('p'); dialog.get_by_role('button', name='JPG').click()
    with page.expect_download() as d: dialog.get_by_role('button', name='내보내기').click()
    assert d.value.suggested_filename == '파랑 외 2개-2.jpg' and pathlib.Path(d.value.path()).read_bytes()[:2] == b'\xff\xd8'

    # text in the preview: dragged over it's selected, and copied; dragged from beside it nothing is, and the pages stay
    picker.set_input_files([file('글.pdf', make_pdf(4))]); page.wait_for_timeout(900)
    words = page.locator('[data-text] span', has_text='Page-B').first; b = words.bounding_box(); glyphs = page.locator('[data-preview]').nth(1).locator('[data-sheet]').bounding_box(); assert b['x'] > glyphs['x'] and b['x'] + b['width'] < glyphs['x'] + glyphs['width'], (b, glyphs)
    page.mouse.move(b['x'] + 1, b['y'] + b['height'] / 2); page.mouse.down(); page.mouse.move(b['x'] + b['width'] + 60, b['y'] + b['height'] / 2 + 20, steps=6); page.wait_for_timeout(50); page.mouse.up()
    assert page.evaluate('getSelection().toString()') == 'Page-B' and inside.evaluate('e => e.scrollTop') == 0; shot(page, 'text')
    page.keyboard.press('Control+c'); page.wait_for_timeout(200); assert page.evaluate('navigator.clipboard.readText()') == 'Page-B'
    page.mouse.move(glyphs['x'] + 10, 745); page.mouse.down(); page.mouse.move(glyphs['x'] + 10, 600, steps=6); page.mouse.up()
    assert inside.evaluate('e => e.scrollTop') == 0 and page.evaluate('getSelection().toString()') == ''

    # links: to a place in the document, that's shown by it; clicked, the preview slides there. To another site it asks first.
    peek = page.locator('[data-peek]')
    def follow(): links.first.click()
    esc(); inside.evaluate('e => e.scrollTo(0, 0)'); page.wait_for_timeout(400); links = page.locator('[data-preview] [data-link]'); fourth = page.locator('[data-page][aria-posinset="4"]').get_attribute('data-page')
    links.first.hover(); expect(peek.locator('canvas').first).to_be_attached(); expect(peek.get_by_role('button')).to_have_count(0); page.mouse.move(5, 5); expect(peek).to_have_count(0)
    follow(); tops = []
    for _ in range(10): tops.append(inside.evaluate('e => e.scrollTop')); page.wait_for_timeout(50)
    page.wait_for_timeout(700); gap = page.locator(f'[data-preview="{fourth}"]').bounding_box()['y'] - inside.bounding_box()['y']; assert len(set(tops)) > 3 and 0 <= gap < inside.bounding_box()['height'], (tops, gap)
    option(1).click(); page.wait_for_timeout(400); follow(); page.wait_for_timeout(700); assert chosen_numbers() == [1, 4], chosen_numbers()  # (not in the preview, as it's not selected: then it is)
    esc(); only(4); page.keyboard.press('Delete'); page.wait_for_timeout(400); inside.evaluate('e => e.scrollTo(0, 0)'); page.wait_for_timeout(500); follow(); expect(page.get_by_text('문서에 더 이상 없습니다')).to_be_visible(); page.keyboard.press('Control+z'); page.wait_for_timeout(400)
    page.locator('[data-preview]').nth(1).locator('[data-link]').click(); expect(dialog).to_contain_text('https://example.com/a?b=c'); shot(page, 'link')
    dialog.get_by_role('button', name='링크 주소 복사').click(); expect(dialog.get_by_role('button', name='복사했습니다.')).to_be_visible(); assert page.evaluate('navigator.clipboard.readText()') == 'https://example.com/a?b=c'
    page.evaluate('() => { window.open = (...a) => { window.opened = a; window.openWhen = document.querySelectorAll("[role=dialog]").length } }'); dialog.get_by_role('button', name='열기').click(); assert page.evaluate('[opened[0], openWhen]') == ['https://example.com/a?b=c', 0]

    # printed: the PDF, not the page; several as one
    # (the call itself is stood in for: the browser without a screen crashes at any print() of a PDF, having no dialog to show)
    page.evaluate("""() => { window.printed = 0; const real = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow').get
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get() { return 'print' in this.dataset ? { focus() {}, print() { printed++ } } : real.call(this) } }) }""")
    def printed(): page.wait_for_timeout(1500); return page.evaluate("async () => [...new Uint8Array(await (await fetch(document.querySelector('iframe[data-print]').src)).arrayBuffer())]")
    page.keyboard.press('Control+p'); assert len(PdfReader(io.BytesIO(bytes(printed()))).pages) == 4
    tab('빨강.pdf').click(modifiers=['Control']); page.wait_for_timeout(500); page.keyboard.press('Control+p'); assert len(PdfReader(io.BytesIO(bytes(printed()))).pages) == 5; assert page.evaluate('printed') == 2
    tab('글.pdf').click(); page.wait_for_timeout(500)

    # wide enough, the preview has the pages small for a scrollbar, with what's in sight marked, and rows with text selected
    assert page.locator('[data-minimap]').count() == 0; edge.dblclick(); page.wait_for_timeout(700); small = page.locator('[data-minimap]'); expect(small.locator('canvas')).to_have_count(4)
    mark = small.locator('[data-marker]'); y0 = mark.bounding_box()['y']; inside.evaluate('e => e.scrollTo(0, 600)'); page.wait_for_timeout(300); assert mark.bounding_box()['y'] > y0 + 20
    b = small.bounding_box(); last = small.locator('canvas').last.bounding_box(); page.mouse.click(last['x'] + 10, last['y'] + last['height'] / 2); page.wait_for_timeout(900); expect(page.locator(f'[data-preview="{fourth}"]')).to_be_in_viewport()
    m = mark.bounding_box(); page.mouse.move(m['x'] + 20, m['y'] + 10); page.mouse.down(); page.mouse.move(m['x'] + 20, m['y'] - 300, steps=8); page.mouse.up(); page.wait_for_timeout(200); assert inside.evaluate('e => e.scrollTop') == 0
    b = page.locator('[data-text] span', has_text='Page-A').last.bounding_box(); page.mouse.move(b['x'] + 2, b['y'] + 20); page.mouse.down(); page.mouse.move(b['x'] + b['width'], b['y'] + 20, steps=6); page.wait_for_timeout(50); page.mouse.up(); expect(small.locator('[data-selected-row]')).to_have_count(1); shot(page, 'minimap')
    pill = page.get_by_role('radiogroup', name='맞춤').bounding_box(); sheet = preview.first.bounding_box(); assert abs(1500 - pill['x'] - pill['width'] - 6) <= 1, pill

    # the workspace's pages glide, and grow, to their places when its width or zoom changes
    third = page.locator('[data-page][aria-posinset="3"]').element_handle()
    def path(act):
        page.evaluate("e => { window.track = []; const t0 = performance.now(); const f = () => { const b = e.getBoundingClientRect(); track.push([Math.round(b.x), Math.round(b.y), Math.round(b.width)]); if (performance.now() - t0 < 900) requestAnimationFrame(f) }; f() }", third); act(); page.wait_for_timeout(1000); return page.evaluate('track')
    seen = path(lambda: page.get_by_role('radio', name='워크스페이스만').click()); assert len({tuple(q) for q in seen}) > 6, seen
    number.click(); page.keyboard.type('150'); seen = path(lambda: page.keyboard.press('Enter')); assert len({q[2] for q in seen}) > 4 and 240 <= seen[-1][2] <= 360, seen
    size.get_by_role('button', name='100%로 되돌리기').click(); page.get_by_role('radio', name='워크스페이스와 페이지 보기').click(); page.wait_for_timeout(500)

    # images added by dropping them on the dialog; their text read, to be selected and searched
    words = bytes(page.evaluate("""async () => { const c = new OffscreenCanvas(900, 260), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 260); x.fillStyle = '#000'; x.font = '64px "Noto Sans CJK KR", "Noto Sans KR", sans-serif'; x.fillText('Hello world 2026', 40, 100); x.fillText('안녕하세요 문서', 40, 200); return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())] }"""))
    picker.set_input_files([file('글자.png', words, 'image/png')]); expect(dialog.locator('[data-sortable]')).to_have_count(1)
    drag_over('dragover', 'image/png'); expect(dialog.locator('[data-drop-images]')).to_be_visible(); assert target.count() == 0; shot(page, 'images-drop'); drag_over('dragleave', ''); expect(dialog.locator('[data-drop-images]')).to_have_count(0)
    drag_over('dragover', 'application/pdf'); page.wait_for_timeout(200); assert target.count() == 0 and dialog.locator('[data-drop-images]').count() == 0; drag_over('dragleave', '')  # (a PDF isn't for it)
    # dragged into order, the others keep still under the pointer
    for n in '가나다': picker.set_input_files([file(f'{n}.png', words, 'image/png')])
    rows = dialog.locator('[data-sortable]'); expect(rows).to_have_count(4); page.wait_for_timeout(700); g = rows.nth(0).get_by_role('button').first.bounding_box(); page.mouse.move(g['x'] + 8, g['y'] + 15); page.wait_for_timeout(300); page.mouse.down(); looks = set()
    for y in range(0, 130, 6): page.mouse.move(g['x'] + 60, g['y'] + 15 + y); page.wait_for_timeout(25); looks |= {tuple(dialog.locator('[data-sortable]').evaluate_all("els => [...new Set(els.map(e => getComputedStyle(e).backgroundColor))].length.toString()")) if y > 60 else ('2',)}
    page.mouse.up(); assert looks == {('2',)}, looks  # (the one held, and the rest)
    esc(); expect(dialog).to_have_count(0)
    esc(); page.keyboard.press('i'); expect(dialog).to_be_visible(); drag_over('dragover', 'application/pdf'); page.wait_for_timeout(200); assert target.count() == 0; drag_over('dragleave', ''); esc(); expect(dialog).to_have_count(0)

    # the page view's own menu: for the page under the pointer, and what's there
    inside.evaluate('e => e.scrollTo(0, 0)'); page.wait_for_timeout(700)
    sheet = preview.nth(1).bounding_box(); page.mouse.click(sheet['x'] + 20, sheet['y'] + 30, button='right'); expect(menu.get_by_role('menuitem', name='시계 방향으로 회전 ]')).to_be_visible(); assert menu.get_by_role('menuitem', name='복사 Ctrl+C', exact=True).count() == 0; shot(page, 'view-menu'); esc(); page.wait_for_timeout(300)
    b = page.locator('[data-preview] [data-text] span', has_text='Page-A').first.bounding_box(); page.mouse.move(b['x'] + 2, b['y'] + 20); page.mouse.down(); page.mouse.move(b['x'] + b['width'], b['y'] + 20, steps=6); page.wait_for_timeout(60); page.mouse.up(); page.mouse.click(b['x'] + 20, b['y'] + 20, button='right')
    menu.get_by_role('menuitem', name='복사 Ctrl+C', exact=True).click(); page.wait_for_timeout(300); assert page.evaluate('navigator.clipboard.readText()').startswith('Page-')

    # the tools fold to their icons, and stay usable
    tools = page.get_by_role('complementary', name='도구', exact=True); icon = tools.get_by_role('button', name='나누기', exact=True).locator('svg'); x0 = icon.bounding_box()['x']; button('도구 접기').click(); page.wait_for_timeout(500)
    assert tools.bounding_box()['width'] < 60 and abs(icon.bounding_box()['x'] - x0) < 1; shot(page, 'tools-folded'); tools.get_by_role('button', name='나누기', exact=True).click(); expect(dialog).to_be_visible(); esc(); expect(dialog).to_have_count(0); button('도구 펼치기').click(); page.wait_for_timeout(500)

    # while pages or documents are dragged, those under the pointer keep still
    def drags(source, steps, look):
        b = source.bounding_box(); page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); page.mouse.down(); page.mouse.move(b['x'] + b['width'] / 2 + 12, b['y'] + b['height'] / 2 + 6); page.wait_for_timeout(350); seen = set()
        for dx, dy in steps: page.mouse.move(b['x'] + b['width'] / 2 + dx, b['y'] + b['height'] / 2 + dy); page.wait_for_timeout(60); seen.add(page.evaluate(look))
        page.keyboard.press('Escape'); page.mouse.up(); page.wait_for_timeout(200); return seen
    cells = "[...document.querySelectorAll('[data-page] > div:first-child')].map(e => getComputedStyle(e).backgroundColor).join()"; seen = drags(option(1), [(40 * k, 25 * k) for k in range(1, 9)], cells); assert len(seen) == 1, seen
    lines_ = "[...document.querySelectorAll('[data-row]')].map(e => getComputedStyle(e).backgroundColor).join()"; seen = drags(tab('y.pdf'), [(0, 14 * k) for k in range(1, 12)], lines_); assert len(seen) == 1, seen

    # turned from the menu, a page can be turned on without it: the button for the same way is right under the pointer, wherever that is
    again = page.locator('[data-turn-again]'); option(2).click(button='right'); item = menu.get_by_role('menuitem', name='시계 방향으로 회전 ]'); page.wait_for_timeout(300); b = item.bounding_box(); at = (b['x'] + 60, b['y'] + b['height'] / 2); page.mouse.move(*at); page.mouse.down(); page.mouse.up()
    expect(again).to_be_visible(); page.wait_for_timeout(500); shot(page, 'turn-again'); q = again.get_by_role('button', name='시계 방향으로 회전', exact=True).bounding_box(); assert abs(q['x'] + q['width'] / 2 - at[0]) < 1.5 and abs(q['y'] + q['height'] / 2 - at[1]) < 1.5, (q, at)
    def turns(): page.wait_for_timeout(500); m = option(2).locator('[data-sheet]').evaluate("e => { const m = new DOMMatrix(getComputedStyle(e).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) }"); return m % 360
    assert turns() == 90; page.mouse.down(); page.mouse.up(); assert turns() == 180; assert floating.count() == 0; again.get_by_role('button', name='반시계 방향으로 회전').click(); assert turns() == 90 and chosen.count() == 0
    page.mouse.move(at[0] + 260, at[1] + 120, steps=4); expect(again).to_have_count(0)

    # dragged to where they are already: no line, no count, and nothing to undo
    b = option(2).bounding_box(); badge = page.get_by_text(re.compile(r'^(\+ )?1 페이지$')).locator('visible=true').and_(page.locator('.fixed')); page.mouse.move(b['x'] + b['width'] / 2, b['y'] + 90); page.mouse.down(); page.mouse.move(b['x'] + b['width'] / 2 + 20, b['y'] + 95, steps=4); page.wait_for_timeout(100); assert page.locator('[data-drop-line]:visible').count() == 0 and badge.count() == 0
    q = option(1).bounding_box(); page.mouse.move(q['x'] + 10, q['y'] + 95, steps=4); expect(page.locator('[data-drop-line]')).to_be_visible(); assert badge.count() == 1; page.keyboard.press('Escape'); page.mouse.up()

    # with the focus on them, neither the pages nor the page view have a frame
    page.keyboard.press('Tab'); page.keyboard.press('Shift+Tab')
    for where in ('main [data-page][tabindex="0"]', 'aside[aria-label="페이지 보기"] [data-scroller]'):
        e = page.locator(where).first; e.focus(); page.wait_for_timeout(250); assert not e.evaluate("e => [e, e.firstElementChild].some(x => { const c = getComputedStyle(x); return c.outlineStyle !== 'none' || / [1-9]\\d*px(,|$)/.test(c.boxShadow.replace(/rgba?\\([^)]*\\)|oklab\\([^)]*\\)|oklch\\([^)]*\\)/g, '')) })"), where

    # the preview with pages of different sizes, fitted to the height: all in its middle, and so when one is turned
    fits.get_by_role('radio', name='세로 맞춤').click(); page.wait_for_timeout(600)
    def middles(): page.wait_for_timeout(700); v = inside.bounding_box(); return [abs(q['x'] + q['width'] / 2 - v['x'] - v['width'] / 2) for q in (e.bounding_box() for e in preview.all()[:3])]
    assert max(middles()) <= 2, middles(); only(1); page.keyboard.press(']'); esc(); assert max(middles()) <= 2, middles(); page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); fits.get_by_role('radio', name='가로 맞춤').click(); page.wait_for_timeout(500)

    # little room: the pages give a little to fill it, the sides never less than twice the gap between them
    for wide in (1100, 1250, 1500, 1900):
        page.set_viewport_size({'width': wide, 'height': 800}); page.wait_for_timeout(700); m = page.locator('main').bounding_box(); c = page.eval_on_selector_all('[data-page]', 'els => els.map(e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.right] })'); row = sorted(q for q in c if q[1] == c[0][1])
        side = row[0][0] - m['x']; assert side >= 15.9 and (len(row) < 2 or side >= 2 * (row[1][0] - row[0][2]) - .1), (wide, side, row)
        if m['width'] < 850 and len(c) > len(row): assert side < 45, (wide, m['width'], side)
    page.set_viewport_size({'width': 1500, 'height': 800}); page.wait_for_timeout(600)

    # where a file was opened from is where saving starts, with its name
    page.evaluate("""async bytes => { const dir = await navigator.storage.getDirectory(), h = await dir.getFileHandle('원본.pdf', { create: true }); const w = await h.createWritable(); await w.write(new Uint8Array(bytes)); await w.close()
        window.showOpenFilePicker = async () => [h]; window.showSaveFilePicker = async o => { window.askedWith = [o.suggestedName, o.startIn?.name]; throw new DOMException('', 'AbortError') } }""", list(make_pdf(2)))
    page.keyboard.press('Control+o'); page.wait_for_timeout(900); button('저장').click(); page.wait_for_timeout(300); assert page.evaluate('askedWith') == ['원본.pdf', '원본.pdf'], page.evaluate('askedWith')
    page.wait_for_timeout(600); page.reload(); page.wait_for_timeout(900)
    page.evaluate("() => { window.showSaveFilePicker = async o => { window.askedWith = [o.suggestedName, o.startIn?.name]; throw new DOMException('', 'AbortError') } }")
    button('저장').click(); page.wait_for_timeout(300); assert page.evaluate('askedWith') == ['원본.pdf', '원본.pdf']  # (on the next visit too)

    ctx.close()
    assert not problems, problems
print('all passed')
