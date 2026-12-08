"""The built editor: long documents, images, exporting, text, links, printing, menus.
Build first (npm run build), then: uv run python tests/test_files.py [folder for screenshots]"""
import re, io, pathlib, struct, zipfile, zlib
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject, NumberObject, TextStringObject
from editor import editor, file, make_pdf

with editor() as ed:
    page, picker, tabs, chosen, dialog, menu, area, size, number, preview, edge, inside, fits, look, floating, target, shot, esc, only, button, option, save, tab, chosen_numbers, drag_over = ed.use('page picker tabs chosen dialog menu area size number preview edge inside fits look floating target shot esc only button option save tab chosen_numbers drag_over')
    # a document's name stays at the top; the next one's pushes it out
    picker.set_input_files([file('x.pdf', make_pdf(12)), file('y.pdf', make_pdf(26))]); expect(tabs.locator('[data-tab]')).to_have_count(2); page.wait_for_timeout(1200)
    tabs.locator('[data-name]').first.click(); tabs.locator('[data-name]').last.click(modifiers=['Shift']); expect(page.locator('[data-section]')).to_have_count(2); page.wait_for_timeout(900)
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
    follow(); expect(page.locator('[data-flash]')).to_be_visible(); tops = []
    for _ in range(10): tops.append(inside.evaluate('e => e.scrollTop')); page.wait_for_timeout(50)
    page.wait_for_timeout(700); gap = page.locator(f'[data-preview="{fourth}"]').bounding_box()['y'] - inside.bounding_box()['y']; assert len(set(tops)) > 3 and 0 <= gap < inside.bounding_box()['height'], (tops, gap)
    option(1).click(); page.wait_for_timeout(400); follow(); page.wait_for_timeout(700); assert chosen_numbers() == [1, 4], chosen_numbers()  # (not in the preview, as it's not selected: then it is)
    esc(); only(4); page.keyboard.press('Delete'); page.wait_for_timeout(400); inside.evaluate('e => e.scrollTo(0, 0)'); page.wait_for_timeout(500); follow(); expect(page.get_by_text('문서에 더 이상 없습니다')).to_be_visible(); page.keyboard.press('Control+z'); page.wait_for_timeout(400)
    page.locator('[data-preview]').nth(1).locator('[data-link]').click(); expect(dialog).to_contain_text('https://example.com/a?b=c'); shot(page, 'link')
    dialog.get_by_role('button', name='링크 주소 복사').click(); expect(dialog.get_by_role('button', name='복사했습니다.')).to_be_visible(); assert page.evaluate('navigator.clipboard.readText()') == 'https://example.com/a?b=c'
    page.evaluate('() => { window.open = (...a) => { window.opened = a; window.openWhen = document.querySelectorAll("[role=dialog]").length } }'); dialog.get_by_role('button', name='열기').click(); assert page.evaluate('[opened[0], openWhen]') == ['https://example.com/a?b=c', 0]

    # a file whose links have lost their places but for the page: found by what they're called, and what's written in them
    w = PdfWriter(); font = DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})
    for code in ('BT /F1 11 Tf 40 350 Td (See Table 7 for more.) Tj ET', 'BT /F1 11 Tf 40 350 Td (Some words at the top of it.) Tj 0 -230 Td (Table 7. What is in it.) Tj ET'):
        q = w.add_blank_page(300, 400); c = DecodedStreamObject(); c.set_data(code.encode()); q[NameObject('/Contents')] = w._add_object(c); q[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): font})
    w.add_named_destination_array(TextStringObject('table.caption.3'), ArrayObject([w.pages[1].indirect_reference, NameObject('/FitH'), NumberObject(826)]))
    w.pages[0][NameObject('/Annots')] = ArrayObject([w._add_object(DictionaryObject({NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Link'), NameObject('/Rect'): ArrayObject(map(NumberObject, (94, 347, 102, 360))), NameObject('/Dest'): TextStringObject('table.caption.3')}))]); out = io.BytesIO(); w.write(out)
    picker.set_input_files([file('잃음.pdf', out.getvalue())]); expect(page.locator('[data-page]')).to_have_count(2); page.wait_for_timeout(900); page.locator('[data-preview] [data-link]').first.click(); flash = page.locator('[data-flash] span').first; expect(flash).to_be_visible(); top = float(flash.evaluate('e => e.style.top').rstrip('%')); assert 55 < top < 75, top
    button('잃음.pdf 닫기').click(); page.wait_for_timeout(400); tab('글.pdf').click(); page.wait_for_timeout(400)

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
    # to be made into a PDF: whatever can be is asked for at once
    page.wait_for_timeout(400); page.evaluate('document.activeElement.blur()')  # (in the list of documents, that key is another)
    with page.expect_file_chooser() as c: page.keyboard.press('i')
    kinds = picker.get_attribute('accept').split(','); assert c.value.is_multiple() and {'.docx', '.pptx', '.xlsx', '.png', '.md', '.html'} <= set(kinds) and '.pdf' not in kinds, kinds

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
