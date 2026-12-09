"""The built editor: cropping, watermarks, page numbers, marking up.
Build first (npm run build), then: uv run python tests/test_tools.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, TextStringObject
from editor import editor, file, make_pdf

with editor() as ed:
    page, picker, tabs, shot, esc, only, button, option, save, chosen_numbers = ed.use('page picker tabs shot esc only button option save chosen_numbers')
    # cropped: the frame drawn on one page goes for all, each as it's turned; applied in one step, and so in the file
    picker.set_input_files([file('자르기.pdf', make_pdf(4))]); page.wait_for_timeout(900)
    page.keyboard.press('c'); bar = page.locator('[data-crop-bar]'); expect(bar).to_be_visible(); page.wait_for_timeout(1000); f = None
    while f != (now := page.locator('[data-frame]').first.bounding_box()): f = now; page.wait_for_timeout(300)  # (until it stays where it is)
    page.mouse.move(f['x'] + f['width'] * 0.1, f['y'] + f['height'] * 0.1); page.mouse.down(); page.mouse.move(f['x'] + f['width'] * 0.9, f['y'] + f['height'] * 0.8, steps=6); page.mouse.up(); page.wait_for_timeout(100); shot(page, 'crop')
    page.keyboard.press('Enter'); expect(bar).to_have_count(0); page.wait_for_timeout(600)
    r = option(1).locator('[data-sheet]').bounding_box(); assert abs(r['width'] / r['height'] - 240 / 280) < 0.02, r
    boxes = [[round(float(v)) for v in q.cropbox] for q in PdfReader(io.BytesIO(save()), strict=True).pages]
    # (from the edges as they're seen: left and right 30, top 40 and bottom 80; the third is on its side)
    assert all(abs(a - b) <= 3 for got, want in zip(boxes, [[30, 80, 270, 360]] * 2 + [[40, 30, 220, 370]] + [[30, 80, 270, 360]]) for a, b in zip(got, want)), boxes
    only(1); page.keyboard.press('c'); button('페이지 전체').click(); page.keyboard.press('Enter'); page.wait_for_timeout(500); r = option(1).locator('[data-sheet]').bounding_box(); assert abs(r['width'] / r['height'] - 0.75) < 0.02, r
    page.keyboard.press('c'); page.keyboard.press('Escape'); expect(bar).to_have_count(0); assert chosen_numbers() == [1]
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); expect(button('실행 취소')).to_be_disabled()  # (both croppings are undone, and there was nothing before)

    # a watermark and page numbers: seen at once, applied in a step each, and in the file; numbers follow the pages
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(200); page.keyboard.press('Control+z'); esc(); page.keyboard.press('w'); bar = page.locator('[data-mark-bar]'); expect(bar.get_by_role('textbox')).to_be_focused()
    page.keyboard.type('대외비 X'); expect(page.locator('[data-preview] [data-marks]').first).to_contain_text('대외비 X'); expect(page.locator('[data-page] [data-marks]')).to_have_count(0); page.keyboard.press('Enter'); expect(page.locator('[data-page] [data-marks]')).to_have_count(4)
    page.keyboard.press('n'); bar.get_by_role('spinbutton').fill('5'); bar.get_by_role('button', name='형식').click(); page.get_by_role('menuitemradio', name='1 / 12').click(); bar.get_by_role('button', name='적용').click(); expect(bar).to_have_count(0); page.wait_for_timeout(500); shot(page, 'marks')
    said = [q.extract_text() for q in PdfReader(io.BytesIO(save()), strict=True).pages]; assert all('대외비 X' in q and f'{5 + i} / 8' in q for i, q in enumerate(said)), said
    only(1); page.keyboard.press('Delete'); page.wait_for_timeout(500); esc(); assert [e.text_content()[-5:] for e in page.locator('[data-page] [data-marks]').all() if '/' in e.text_content()] == ['5 / 7', '6 / 7', '7 / 7']; page.keyboard.press('Control+z'); page.wait_for_timeout(400)

    # an image as the watermark, SVG too; taken off again
    esc(); page.keyboard.press('w'); bar.get_by_role('radio', name='이미지').evaluate('e => e.click()'); page.locator('[data-watermark-file]').set_input_files(file('로고.svg', b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#1155cc"/></svg>', 'image/svg+xml'))
    expect(page.locator('[data-preview] [data-marks] image').first).to_be_attached(); bar.get_by_role('button', name='적용').click(); page.wait_for_timeout(500); shot(page, 'marks-image')
    found = [x for q in PdfReader(io.BytesIO(save()), strict=True).pages for x in q['/Resources']['/XObject'].values() if x.get_object()['/Subtype'] == '/Image']; assert len(found) == 4 and found[0].get_object()['/Width'] >= 2000, found
    page.keyboard.press('w'); bar.get_by_role('button', name='이 페이지들에서 지우기').click(); page.wait_for_timeout(400); assert page.locator('[data-page] [data-marks] image').count() == 0

    # marked up: on text, drawn, written; each a step, and an annotation in the file, on a page that's turned too
    page.keyboard.press('h'); bar = page.locator('[data-markup-bar]'); expect(bar).to_be_visible(); page.wait_for_timeout(500); first = page.locator('[data-preview]').first
    def tool(name): which = bar.get_by_role('radio', name=name, exact=True); which.get_attribute('aria-checked') == 'true' or which.click(); page.wait_for_timeout(250)  # (once more, it's put away)
    def pull_on(x0, y0, x1, y1): page.mouse.move(x0, y0); page.mouse.down(); page.mouse.move(x1, y1, steps=6); page.mouse.up(); page.wait_for_timeout(300)
    marks = first.locator('[data-markup]:not([data-markup=field])'); b = first.locator('[data-text] span', has_text='Page-A').bounding_box(); w = first.locator('[data-whole]').bounding_box()
    bar.get_by_role('button', name='마그넷').click()  # (how far things are moved is looked at here: see test_arranging.py)
    tool('형광펜'); pull_on(b['x'] + 2, b['y'] + b['height'] / 2, b['x'] + b['width'] - 2, b['y'] + b['height'] / 2); expect(marks).to_have_count(1); assert page.evaluate('getSelection().toString()') == ''
    tool('사각형'); pull_on(w['x'] + 30, w['y'] + 30, w['x'] + 90, w['y'] + 70); tool('펜'); pull_on(w['x'] + 100, w['y'] + 30, w['x'] + 160, w['y'] + 70); expect(marks).to_have_count(3)
    bar.get_by_role('button', name='색').click(); palette = page.locator('[data-palette]'); palette.get_by_role('button', name='#2459a8').click(); tool('메모'); page.mouse.click(w['x'] + 180, w['y'] + 40); page.keyboard.type('여기 확인'); page.keyboard.press('Control+Enter'); expect(marks).to_have_count(4)
    tool('글상자'); page.mouse.click(w['x'] + 40, w['y'] + 100); page.keyboard.type('덧붙임'); page.keyboard.press('Control+Enter'); expect(marks).to_have_count(5); shot(page, 'markup')
    tool('선택하고 옮기기'); box = first.locator('[data-markup=rect]'); r = box.bounding_box(); pull_on(r['x'] + 1, r['y'] + 20, r['x'] + 21, r['y'] + 30); q = box.bounding_box(); assert abs(q['x'] - r['x'] - 20) < 2, (r, q)
    page.keyboard.press('Delete'); expect(marks).to_have_count(4); page.keyboard.press('Control+z'); expect(marks).to_have_count(5); esc(); expect(bar).to_have_count(0)
    notes = [x.get_object() for x in PdfReader(io.BytesIO(save()), strict=True).pages[0]['/Annots']]; said = {x['/Subtype']: x.get('/Contents') for x in notes}
    assert {'/Highlight', '/Square', '/Ink', '/Text', '/FreeText'} <= set(said) and said['/Text'] == '여기 확인' and said['/FreeText'] == '덧붙임' and all('/AP' in x for x in notes if x['/Subtype'] in ('/Highlight', '/Ink')), said
    page.get_by_role('radio', name='워크스페이스와 페이지 보기').click(); page.wait_for_timeout(600)
    first.locator('[data-note]').click(); expect(page.get_by_role('dialog', name='메모').get_by_role('textbox')).to_have_value('여기 확인'); esc(); page.wait_for_timeout(300)

    # a file's own annotations are changed and taken away like those made here, and stay the same annotations; text and notes are written in again by a double click
    mine = PdfReader(io.BytesIO(save())); theirs = PdfWriter(); theirs.add_page(mine.pages[0])
    for x in theirs.pages[0]['/Annots']: x.get_object()[NameObject('/T')] = TextStringObject('Someone')
    out = io.BytesIO(); theirs.write(out); picker.set_input_files(file('주석.pdf', out.getvalue())); expect(page.locator('[data-page]')).to_have_count(1); page.wait_for_timeout(800); page.keyboard.press('h'); expect(bar).to_be_visible(); page.keyboard.press('v'); expect(marks).to_have_count(5)
    r = None
    while r != (now := first.locator('[data-markup=text]').bounding_box()): r = now; page.wait_for_timeout(200)  # (the bar comes up over the page, which goes down for it)
    page.mouse.dblclick(r['x'] + 8, r['y'] + 8); expect(page.locator('[data-writer] textarea')).to_have_value('덧붙임'); page.keyboard.press('End'); page.keyboard.type(' 고침'); esc(); expect(first.locator('[data-markup=text]')).to_contain_text('고침'); expect(page.locator('[data-writer]')).to_have_count(0)
    page.wait_for_timeout(500); r = first.locator('[data-markup=note]').bounding_box(); page.mouse.dblclick(r['x'] + 8, r['y'] + 8); page.get_by_role('dialog', name='메모').get_by_role('textbox').fill('다시 확인'); page.wait_for_timeout(300); page.mouse.click(r['x'] + 8, r['y'] + 260); expect(page.get_by_role('dialog', name='메모')).to_have_count(0)
    r = first.locator('[data-markup=ink]').bounding_box(); page.mouse.click(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2); page.keyboard.press('Delete'); expect(marks).to_have_count(4)
    # in this mode keys are its own (W is no watermark, Delete no page); two shapes are made one, and changed by their points
    page.keyboard.press('w'); expect(page.locator('[data-mark-bar]')).to_have_count(0); page.keyboard.press('Delete'); expect(page.locator('[data-page]')).to_have_count(1)
    w = first.locator('[data-whole]').bounding_box(); page.keyboard.press('r'); pull_on(w['x'] + 150, w['y'] + 200, w['x'] + 200, w['y'] + 240); b = bar.get_by_role('radio', name='사각형', exact=True).bounding_box(); page.mouse.move(b['x'] + 10, b['y'] + 10); page.mouse.down(); page.mouse.move(b['x'] + 12, b['y'] + 30, steps=4); page.wait_for_timeout(300); k = page.locator('[data-kind=ellipse]').bounding_box(); page.mouse.move(k['x'] + 10, k['y'] + 10, steps=4); page.mouse.up(); page.wait_for_timeout(300); pull_on(w['x'] + 180, w['y'] + 220, w['x'] + 240, w['y'] + 260)
    r = first.locator('[data-markup=rect]').last.bounding_box(); page.keyboard.down('Shift'); page.mouse.click(r['x'] + 1, r['y'] + 15); page.keyboard.up('Shift'); bar.get_by_role('button', name='도형 합치기').click(); expect(first.locator('[data-markup=path]')).to_have_count(1); expect(marks).to_have_count(5)
    page.keyboard.press('Enter'); points = first.locator('[data-path-point]'); count = points.count(); points.first.click(); page.keyboard.press('Delete'); expect(points).to_have_count(count - 1); shot(page, 'markup-path'); esc(); esc(); esc(); expect(bar).to_have_count(0)
    # a line bent point by point, with a head; several picked by dragging around them, and cut into pieces; text that's turned
    page.keyboard.press('h'); page.keyboard.press('a'); page.keyboard.press('Shift+a'); page.keyboard.press('Shift+a'); page.wait_for_timeout(300)
    for x, y in ((20, 290), (60, 320), (100, 290)): page.mouse.click(w['x'] + x, w['y'] + y); page.wait_for_timeout(100)
    page.keyboard.press('Enter'); page.wait_for_timeout(300); expect(first.locator('[data-markup=path]')).to_have_count(2); esc()
    page.keyboard.press('r'); pull_on(w['x'] + 150, w['y'] + 290, w['x'] + 200, w['y'] + 330); esc(); page.keyboard.press('r'); pull_on(w['x'] + 180, w['y'] + 310, w['x'] + 230, w['y'] + 350); esc(); before = marks.count(); page.mouse.move(w['x'] + 140, w['y'] + 283); page.mouse.down(); page.mouse.move(w['x'] + 240, w['y'] + 358, steps=6); page.mouse.up(); expect(first.locator('[data-picked]')).to_have_count(2)
    bar.get_by_role('button', name='조각내기').click(); expect(marks).to_have_count(before + 1); esc(); r = first.locator('[data-markup=text]').bounding_box(); page.mouse.click(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2); bar.get_by_role('slider', name='각도').fill('30'); page.wait_for_timeout(600); esc(); esc(); expect(bar).to_have_count(0)
    said = {(x['/Subtype'], x.get('/T'), x.get('/Contents')) for x in (o.get_object() for o in PdfReader(io.BytesIO(save()), strict=True).pages[0]['/Annots']) if x['/Subtype'] != '/Widget' and x['/Subtype'] != '/Link'}
    assert {('/FreeText', 'Someone', '덧붙임 고침'), ('/Text', 'Someone', '다시 확인')} <= said and {'/Highlight', '/Square', '/Polygon', '/PolyLine'} <= {k for k, *_ in said} and '/Ink' not in {k for k, *_ in said}, said
    button('주석.pdf 닫기').click(); page.wait_for_timeout(400)

    # the watermark is dragged, and put back; a picture takes on a tint. Cropping goes on from what's cropped. The layout chosen stays, though a tool needs the page view.
    tabs.locator('[data-name]').last.click(); page.wait_for_timeout(500); page.keyboard.press('w'); bar = page.locator('[data-mark-bar]'); hold = page.locator('[data-hold]').first; page.wait_for_timeout(400); r = hold.bounding_box(); x, y = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
    pull_on(x, y, x - 30, y - 40); q = hold.bounding_box(); assert abs(q['x'] - r['x'] + 30) < 2 and abs(q['y'] - r['y'] + 40) < 2, (r, q)
    bar.get_by_role('button', name='기본값으로').click(); esc(); expect(bar).to_have_count(0)
    page.keyboard.press('c'); bar = page.locator('[data-crop-bar]'); page.wait_for_timeout(800); f = page.locator('[data-frame]').first.bounding_box(); pull_on(f['x'] + 20, f['y'] + 20, f['x'] + 120, f['y'] + 160); page.keyboard.press('Enter'); page.wait_for_timeout(700); page.keyboard.press('c'); page.wait_for_timeout(900)
    f = page.locator('[data-frame]').first.bounding_box(); g = page.locator('[data-frame] [role=group]').first.bounding_box(); assert abs(g['width'] / f['width'] - 100 / f['width']) < 0.05 and abs(g['x'] - f['x'] - 20) < 3, (f, g); esc(); page.keyboard.press('Control+z')
    # gone to another tool, what was changed with one is done, in a step; what it only started with isn't
    page.wait_for_timeout(500); pages_marked = page.locator('[data-page] [data-marks=watermark]').count(); page.keyboard.press('w'); page.wait_for_timeout(500); page.evaluate('document.activeElement.blur()'); page.keyboard.press('c'); page.wait_for_timeout(800); assert page.locator('[data-page] [data-marks=watermark]').count() == pages_marked
    f = page.locator('[data-frame]').first.bounding_box(); pull_on(f['x'] + 20, f['y'] + 20, f['x'] + 120, f['y'] + 80); page.keyboard.press('n'); expect(page.get_by_text('적용했습니다: 페이지 자르기')).to_be_visible(); page.wait_for_timeout(700); r = page.locator('[data-page] [data-sheet]').first.bounding_box(); assert r['width'] / r['height'] > 1.4, r; esc(); page.keyboard.press('Control+z'); page.wait_for_timeout(600)
    # the space bar held, the page view is moved by hand
    view = page.locator('[data-preview]').first; r = view.bounding_box(); before = view.evaluate("e => e.closest('[data-scroller]').scrollTop"); page.mouse.move(r['x'] + 80, r['y'] + 200); page.keyboard.down(' '); page.mouse.down(); page.mouse.move(r['x'] + 80, r['y'] + 120, steps=5); page.mouse.up(); page.keyboard.up(' ')
    assert abs(view.evaluate("e => e.closest('[data-scroller]').scrollTop") - before - 80) < 3 and page.evaluate('getSelection().toString()') == ''
    page.get_by_role('radio', name='워크스페이스만').click(); page.wait_for_timeout(500); page.keyboard.press('n'); expect(page.locator('[data-mark-bar]')).to_be_visible(); page.keyboard.press('Escape'); expect(page.locator('[data-preview]')).to_have_count(0); page.reload(); expect(page.get_by_role('radio', name='워크스페이스만')).to_be_checked(); page.get_by_role('radio', name='워크스페이스와 페이지 보기').click(); page.wait_for_timeout(600)

    # addresses that are only written are links too, as far as they go; one to a work is looked at like a citation, and nothing is sent before that's allowed
    w = PdfWriter(); q = w.add_blank_page(420, 300); c = DecodedStreamObject(); c.set_data(b'BT /F1 11 Tf 30 250 Td (See https://example.com/a_b, \\(www.example.org/x\\) or doi:10.1234/xyz.5.) Tj ET'); q[NameObject('/Contents')] = w._add_object(c)
    q[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})}); out = io.BytesIO(); w.write(out)
    picker.set_input_files(file('주소.pdf', out.getvalue())); written = page.locator('[data-preview] [data-url]'); expect(written).to_have_count(3); assert [e.get_attribute('data-url') for e in written.all()] == ['https://example.com/a_b', 'https://www.example.org/x', 'https://doi.org/10.1234/xyz.5']
    asked = []; page.on('request', lambda r: asked.append(r.url) if 'localhost' not in r.url and r.url.startswith('http') else None); written.nth(2).click(); popup = page.locator('[data-reference]'); expect(popup).to_contain_text('https://doi.org/10.1234/xyz.5'); expect(popup.get_by_role('button', name='링크 열기').or_(popup.get_by_role('button').last)).to_be_visible(); assert not asked, asked; esc(); expect(popup).to_have_count(0); button('주소.pdf 닫기').click(); page.wait_for_timeout(400)
