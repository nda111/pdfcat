"""The built editor: files open as tabs, their pages are drawn, selected, moved, turned, deleted, undone and saved, and the file saved is checked with pypdf.
Build first (npm run build), then: uv run python tests/test_pages.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import editor, file, make_pdf, shots

with editor() as ed:
    page, picker, tabs, chosen, size, number, target, shot, esc, only, button, option, call, order, save, drag_over = ed.use('page picker tabs chosen size number target shot esc only button option call order save drag_over')
    # what can't be opened says why
    picker.set_input_files([file('note.txt', b'x', 'text/plain'), file('locked.pdf', make_pdf(1, 'secret')), file('limited.pdf', make_pdf(1, ''))])
    expect(page.get_by_text('Markdown, HTML 파일만')).to_have_count(1)
    for text in ('locked.pdf 파일에 암호가 있습니다', 'limited.pdf 파일에 제한이 있습니다'):
        expect(page.get_by_role('dialog', name=text)).to_be_visible(); page.get_by_role('dialog', name=text).get_by_role('button', name='취소').click()
    expect(page.get_by_role('dialog')).to_have_count(0)
    expect(page.locator('[data-page]')).to_have_count(0)

    # files dragged over the page: it says what dropping them does
    drag_over('dragover', 'application/pdf'); expect(target).to_contain_text('여기에 놓아서 열기'); shot(page, 'drop')
    drag_over('dragover', 'text/plain'); expect(target).to_contain_text('열 수 없는 종류')
    drag_over('dragover', ''); expect(target).to_contain_text('폴더는 열 수 없습니다')
    drag_over('dragleave', ''); expect(target).to_have_count(0)

    # the first one opened: what was there fades as the panels come in
    page.evaluate("""() => { window.seen = []; const f = () => { const e = document.querySelector('main h1')?.closest('main'), p = document.querySelector('aside[aria-label="페이지 보기"]')?.parentElement
        if (p) seen.push([e ? +getComputedStyle(e).opacity : null, +getComputedStyle(p).opacity]); if (seen.length < 40) requestAnimationFrame(f) }; f() }""")
    original = make_pdf(5)
    picker.set_input_files([file('b.pdf', make_pdf(2)), file('보고서.pdf', original)])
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
    call('ABCDE')
    assert save() == original  # nothing changed: the very same file
    expect(button('페이지 삭제')).to_be_disabled()

    # a page clicked again is let go; of several, that one alone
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
    expect(page.locator('[aria-selected=true]:not([role=treeitem])')).to_have_count(0)
    option(2).click(); page.keyboard.press('Shift+ArrowRight')
    expect(page.locator('[aria-selected=true]:not([role=treeitem])')).to_have_count(2)
    # (selected as soon as it's pressed; dragged away then, that's taken back: what was selected stays so, and goes)
    page.keyboard.press('Escape'); b = option(4).bounding_box(); page.mouse.move(b['x'] + 60, b['y'] + 60); page.mouse.down(); expect(option(4)).to_have_attribute('aria-selected', 'true')
    page.mouse.up(); expect(option(4)).to_have_attribute('aria-selected', 'true'); option(2).click(modifiers=['Control']); expect(page.locator('[aria-selected=true]:not([role=treeitem])')).to_have_count(2)
    b = option(1).bounding_box(); page.mouse.move(b['x'] + 60, b['y'] + 60); page.mouse.down(); expect(page.locator('[aria-selected=true]:not([role=treeitem])')).to_have_count(3)
    page.mouse.move(b['x'] + 200, b['y'] + 90, steps=6); expect(page.locator('[aria-selected=true]:not([role=treeitem]):not(.corecat-lifted)')).to_have_count(2); page.keyboard.press('Escape'); page.mouse.up(); order(*'ABCDE')
    expect(option(2)).to_have_attribute('aria-selected', 'true'); expect(option(4)).to_have_attribute('aria-selected', 'true')
    option(2).click(); page.keyboard.press('Shift+ArrowRight')

    # dragging: B and C together to the end; Escape on the way leaves all as it was
    def drag(n, to, release=True):
        a, b = option(n).bounding_box(), option(to).bounding_box()
        page.mouse.move(a['x'] + 100, a['y'] + 100); page.mouse.down()
        page.mouse.move(b['x'] + b['width'] - 10, b['y'] + 90, steps=8)
        expect(page.locator('.corecat-lifted')).to_have_count(2)  # (the pages themselves carried, as every list's things are)
        if release: page.mouse.up()
    # (the others making room as they're carried, as in every list: E is then where C was, and its right half is after it)
    drag(2, 3, release=False); shot(page, 'drag'); page.keyboard.press('Escape'); page.mouse.up()
    order(*'ABCDE')
    drag(2, 3)
    order(*'ADEBC')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(1)
    page.keyboard.press('Control+z'); order(*'ABCDE')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)
    page.keyboard.press('Control+Shift+z'); order(*'ADEBC')

    # by keyboard: A one place on; then turned, and D deleted
    only(1); page.keyboard.press('Alt+ArrowRight'); order(*'DAEBC')
    page.keyboard.press(']')
    only(5); page.keyboard.press('[')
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
        box = page.get_by_role('textbox', name='이름 바꾸기'); expect(box).to_have_value(old)
        box.click(); assert page.evaluate('getSelection().toString()') == old; page.keyboard.type(new); page.keyboard.press('Enter')
    rename('보고서.pdf', '새 이름')
    expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('새 이름')
    with page.expect_download() as d: button('저장').click()
    assert d.value.suggested_filename == '새 이름.pdf'
    page.keyboard.press('Control+z'); expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('보고서.pdf')
    page.get_by_role('textbox', name='이름 바꾸기').click()
    page.keyboard.type('x'); page.keyboard.press('Delete'); page.keyboard.press('Escape')  # (typed, then dropped; no page deleted)
    expect(tabs.locator('[data-tab]').nth(1)).to_contain_text('보고서.pdf'); order(*'AEBC')

    # the zoom: typed, kept to its limits, and back
    def type_zoom(text): number.click(); page.keyboard.type(text); page.keyboard.press('Enter')
    type_zoom('150'); expect(number).to_have_value('150')
    page.wait_for_timeout(500); assert 240 <= round(option(1).bounding_box()['width']) <= 360
    type_zoom('9999'); type_zoom('abc'); expect(number).to_have_value('500')
    size.get_by_role('button', name='100%로 되돌리기').click(); expect(number).to_have_value('100')
