"""Marks put in line, spaced, over and under each other, held by what's near; a tool put away with its own button; a signature made anew. Build first (npm run build), then: uv run python tests/test_arranging.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file


def blank():
    w = PdfWriter(); w.add_blank_page(400, 500); out = io.BytesIO(); w.write(out); return out.getvalue()


with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save'); button = lambda name: page.get_by_role('button', name=name, exact=True)
    picker.set_input_files([file('정렬.pdf', blank())]); page.wait_for_timeout(900); first = page.locator('[data-preview]').first; bar = page.locator('[data-markup-bar]'); marks = first.locator('[data-markup=rect]')
    # a tool's own button puts it away again
    for name, up in (('페이지 자르기', '[data-crop-bar]'), ('마크업', '[data-markup-bar]'), ('워터마크', '[data-mark-bar]')): button(name).click(); expect(page.locator(up)).to_be_visible(); expect(button(name)).to_have_attribute('aria-pressed', 'true'); button(name).click(); expect(page.locator(up)).to_have_count(0)
    page.keyboard.press('h'); page.wait_for_timeout(600); tool = lambda name: bar.get_by_role('radio', name=name, exact=True); tool('펜').click(); expect(tool('펜')).to_be_checked(); tool('펜').click(); expect(tool('선택하고 옮기기')).to_be_checked(); tool('사각형').click(); expect(tool('사각형')).to_be_checked(); tool('사각형').click(); expect(tool('선택하고 옮기기')).to_be_checked()

    s = first.locator('[data-whole]').bounding_box(); pt = s['width'] / 400; at = lambda x, y: (s['x'] + x * pt, s['y'] + y * pt)
    def drag(x0, y0, x1, y1, up=True): page.mouse.move(*at(x0, y0)); page.mouse.down(); page.mouse.move(*at((x0 + x1) / 2, (y0 + y1) / 2)); page.mouse.move(*at(x1, y1)); page.wait_for_timeout(60); up and page.mouse.up(); page.wait_for_timeout(150)
    def boxes(): return [[round(v / pt) for v in (b['x'] - s['x'], b['y'] - s['y'], b['width'], b['height'])] for b in (marks.nth(i).bounding_box() for i in range(marks.count()))]
    button_in = lambda name: page.locator('[data-arrange]').get_by_role('button', name=name, exact=True).click()
    page.keyboard.down('Alt')
    for x, y, w, h in ((40, 40, 60, 30), (120, 91, 80, 40), (270, 200, 50, 50)): page.keyboard.up('Alt'); page.keyboard.press('r'); page.keyboard.down('Alt'); drag(x, y, x + w, y + h)
    page.keyboard.up('Alt'); expect(marks).to_have_count(3); page.keyboard.press('v'); drag(20, 20, 380, 300); bar.get_by_role('button', name='정렬과 순서').click(); near = lambda a, b, by=1: abs(a - b) <= by
    was_at = boxes(); button_in('위쪽 맞춤'); page.wait_for_timeout(90); on_way = boxes(); page.wait_for_timeout(400); b = boxes(); assert b[1][1] < on_way[1][1] < was_at[1][1] or b[2][1] < on_way[2][1] < was_at[2][1], (was_at, on_way, b); assert near(b[0][1], b[1][1]) and near(b[1][1], b[2][1]), b
    button_in('가로 간격을 같게'); page.wait_for_timeout(500); b = boxes(); assert near(b[1][0] - b[0][0] - b[0][2], b[2][0] - b[1][0] - b[1][2], 2), b; shot(page, 'arranging')
    button_in('오른쪽 맞춤'); page.wait_for_timeout(500); b = boxes(); right = [x + w for x, _, w, _ in b]; assert max(right) - min(right) <= 1, b
    # they're over each other now: which is on top
    order = lambda: marks.evaluate_all('all => all.map((e) => e.dataset.mark)'); was = order(); page.keyboard.press('Escape'); expect(page.locator('[data-arrange]')).to_have_count(0); expect(bar).to_be_visible(); page.mouse.click(*at(b[1][0] + 1, b[1][1] + 20)); page.wait_for_timeout(200); page.keyboard.press('Control+Shift+BracketRight'); page.wait_for_timeout(400); top = order(); assert top[2] == was[1], (was, top); page.keyboard.press('Control+BracketLeft'); page.wait_for_timeout(400); assert order()[1] == was[1], order(); page.keyboard.press('Control+Shift+BracketLeft'); page.wait_for_timeout(400); assert order()[0] == was[1], order()
    # the magnet: held by the page's middle when it's close, and not with Alt
    box = lambda: first.locator(f'[data-mark="{was[1]}"]').bounding_box(); b = box(); middle = lambda b: (b['x'] + b['width'] / 2 - s['x']) / pt; x, y = (b['x'] + b['width'] * 0.25 - s['x']) / pt, (b['y'] - s['y']) / pt + 1; off = 200 - middle(b)
    drag(x, y, x + off + 4, y + 150, up=False); expect(first.locator('[data-guides]')).to_have_count(1); shot(page, 'magnet'); page.mouse.up(); page.wait_for_timeout(300); expect(first.locator('[data-guides]')).to_have_count(0); assert abs(middle(box()) - 200) < 0.6, middle(box())
    x, y = x + off, y + 150; page.mouse.move(*at(x, y)); page.mouse.down(); page.keyboard.down('Alt'); page.mouse.move(*at(x + 2, y + 3)); page.mouse.move(*at(x + 4, y + 5)); page.mouse.up(); page.keyboard.up('Alt'); page.wait_for_timeout(300); assert abs(middle(box()) - 204) < 0.8, middle(box())
    # dragged with Ctrl, a copy goes there and the mark stays; with Shift too, the copy goes only across
    many = marks.count(); b = box(); x, y = (b['x'] + b['width'] / 2 - s['x']) / pt, (b['y'] + b['height'] / 2 - s['y']) / pt
    page.mouse.move(*at(x, y)); page.mouse.down(); page.keyboard.down('Control'); page.mouse.move(*at(x + 30, y + 40), steps=4); page.mouse.move(*at(x + 60, y + 80), steps=4); page.mouse.up(); page.keyboard.up('Control'); page.wait_for_timeout(300)
    expect(marks).to_have_count(many + 1); after = box(); assert abs(after['x'] - b['x']) < 1 and abs(after['y'] - b['y']) < 1, (b, after)
    # (by its edge: the copies are what's picked now, and a rectangle is held by its line)
    ex, ey = b['x'] + 1.5, b['y'] + b['height'] / 2; page.mouse.move(ex, ey); page.mouse.down(); page.keyboard.down('Control'); page.keyboard.down('Shift'); page.mouse.move(ex + 70 * pt, ey + 20 * pt, steps=4); page.mouse.move(ex + 90 * pt, ey + 25 * pt, steps=4); page.mouse.up(); page.keyboard.up('Shift'); page.keyboard.up('Control'); page.wait_for_timeout(300)
    expect(marks).to_have_count(many + 2); ys = sorted({round((marks.nth(i).bounding_box()['y'] - s['y']) / pt) for i in range(marks.count())}); assert round((b['y'] - s['y']) / pt) in ys and sum(1 for i in range(marks.count()) if abs(marks.nth(i).bounding_box()['y'] - b['y']) < 1.5) >= 2, ys
    page.keyboard.press('Control+z'); page.keyboard.press('Control+z'); expect(marks).to_have_count(many); page.mouse.click(ex, ey); page.wait_for_timeout(200)  # (picked again, as before)
    # Ctrl+A: all the marks on the page, picked; and a kind of shape pulled down for has no tooltip over it meanwhile
    page.keyboard.press('Control+a'); expect(first.locator('[data-picked]')).to_have_count(many); assert page.evaluate('getSelection().toString()') == ''; page.mouse.click(ex, ey); page.wait_for_timeout(200)
    kinds = bar.locator('[data-pulled]').first; k = kinds.bounding_box(); page.mouse.move(k['x'] + k['width'] / 2, k['y'] + k['height'] / 2); page.wait_for_timeout(400); page.mouse.down(); page.mouse.move(k['x'] + k['width'] / 2, k['y'] + k['height'] + 30, steps=5); page.wait_for_timeout(500)
    assert not page.evaluate("document.querySelector('[data-tooltip]').matches(':popover-open')"); page.mouse.move(k['x'] + k['width'] / 2, k['y'] + k['height'] / 2, steps=5); page.mouse.up(); kinds.click(); expect(page.locator('[data-kind]')).to_have_count(0); page.wait_for_timeout(300); page.mouse.click(ex, ey); page.wait_for_timeout(200)

    # a rounded rectangle: how round, by a handle in its corner; as round when it's made bigger
    page.keyboard.press('Escape'); page.keyboard.press('r'); page.keyboard.press('Shift+R'); page.keyboard.down('Alt'); drag(60, 280, 160, 360); page.keyboard.up('Alt'); rounded = first.locator('[data-markup=round]'); expect(rounded).to_have_count(1); shape = lambda: rounded.locator('path').last.get_attribute('d'); grip = first.locator('[data-handle=round]'); before = shape(); g = grip.bounding_box(); gx, gy = (g['x'] + g['width'] / 2 - s['x']) / pt, (g['y'] + g['height'] / 2 - s['y']) / pt; drag(gx, gy, gx + 20, gy + 20); after = shape(); assert after != before; g = grip.bounding_box(); assert abs((g['x'] + g['width'] / 2 - s['x']) / pt - 60 - 36) < 4, (g, gx); shot(page, 'round'); page.keyboard.press('Delete'); expect(rounded).to_have_count(0)

    # a triangle's top, held at a right triangle; a star thinner; a bubble's tail longer
    centre = lambda loc: (lambda g: ((g['x'] + g['width'] / 2 - s['x']) / pt, (g['y'] + g['height'] / 2 - s['y']) / pt))(loc.bounding_box())
    def shape_named(name):
        page.keyboard.press('r')
        for _ in range(12):
            if bar.get_by_role('radio', name=name, exact=True).count(): break
            page.keyboard.press('Shift+R')
        page.keyboard.down('Alt'); drag(60, 280, 160, 360); page.keyboard.up('Alt'); return first.locator('[data-handle=knob]')
    knob = shape_named('삼각형'); expect(knob).to_have_count(1); kx, ky = centre(knob); assert abs(kx - 110) < 3 and abs(ky - 280) < 3, (kx, ky)
    drag(kx, ky, 62, ky); kx, ky = centre(knob); assert abs(kx - 60) < 1.5, kx; page.keyboard.press('Delete')
    knob = shape_named('별'); kx, ky = centre(knob); star = first.locator('[data-markup=star] path').last; before = star.get_attribute('d'); drag(kx, ky, 110 + (kx - 110) * 0.4, 320 + (ky - 320) * 0.4); assert star.get_attribute('d') != before; nx, ny = centre(knob); assert abs(nx - 110) < abs(kx - 110) - 3, (kx, nx); page.keyboard.press('Delete')
    knob = shape_named('말풍선'); kx, ky = centre(knob); assert abs(ky - 360) < 3, ky; drag(kx, ky, 150, 390); kx, ky = centre(knob); assert abs(kx - 150) < 3 and abs(ky - 390) < 3, (kx, ky); shot(page, 'knob'); page.keyboard.press('Delete')
    # the pen: clicked, corners; dragged, curves; its first point again, a shape. Then the pen's arrow: a shape's points at once
    paths = first.locator('[data-markup=path]'); were = paths.count(); page.keyboard.press('b'); expect(bar.get_by_role('radio', name='패스 그리기', exact=True)).to_be_checked()
    page.mouse.click(*at(220, 280)); page.wait_for_timeout(80); drag(320, 290, 340, 330); page.mouse.click(*at(250, 360)); page.wait_for_timeout(80)
    # (while it's drawn, all its handles are seen; with Ctrl, a point is moved, not added; let go, it draws on)
    expect(first.locator('[data-path-handle]')).to_have_count(2); expect(first.locator('[data-path-point]')).to_have_count(3)
    page.keyboard.down('Control'); page.mouse.move(*at(240, 340)); page.wait_for_timeout(100); px_, py_ = centre(first.locator('[data-path-point="0 2"]')); drag(px_, py_, px_ + 10, py_ + 8); page.keyboard.up('Control'); page.mouse.move(*at(230, 300)); page.wait_for_timeout(100)
    expect(first.locator('[data-path-point]')).to_have_count(3); qx, qy = centre(first.locator('[data-path-point="0 2"]')); assert abs(qx - px_ - 10) < 1.5 and abs(qy - py_ - 8) < 1.5, (px_, py_, qx, qy)
    # (near where it began, it's held there: clicked, closed)
    sx_, sy_ = at(220, 280); page.mouse.move(sx_ + 6, sy_ + 4); page.wait_for_timeout(100); page.mouse.click(sx_ + 6, sy_ + 4); page.wait_for_timeout(200)
    expect(paths).to_have_count(were + 1); made = paths.last.locator('path').first.get_attribute('d'); assert 'C' in made and made.strip().endswith('Z'), made
    page.keyboard.press('Escape'); page.keyboard.press('Shift+B'); expect(bar.get_by_role('radio', name='점 고치기', exact=True)).to_be_checked()
    page.mouse.click(*at(250, 360)); expect(first.locator('[data-path-point]')).to_have_count(3); px_, py_ = centre(first.locator('[data-path-point="0 2"]')); drag(px_, py_, px_ - 20, py_ + 10); assert paths.last.locator('path').first.get_attribute('d') != made; shot(page, 'pen')
    for _ in range(2):
        if first.locator('[data-path-point]').count(): page.keyboard.press('Escape'); page.wait_for_timeout(100)
    page.keyboard.press('Delete'); expect(paths).to_have_count(were); page.keyboard.press('v')

    # a place for a signature: signed, and twice, signed anew; also where it's a file's already
    page.keyboard.press('f'); [page.keyboard.press('Shift+F') for _ in range(5)]; page.mouse.click(*at(60, 400)); page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.keyboard.press('Escape'); expect(bar).to_have_count(0); asks = page.get_by_role('dialog'); pictures = lambda p: p.locator('[data-markup=picture]')
    def sign(name): asks.get_by_role('radio', name='글자').click(); asks.get_by_role('textbox', name='이름').fill(name); asks.get_by_role('button', name='페이지에 넣기').click(); expect(asks).to_have_count(0); page.wait_for_timeout(400)
    page.locator('[data-field="서명 1"]').click(); sign('홍길동'); expect(pictures(first)).to_have_count(1); wide = pictures(first).bounding_box()['width']; again = page.locator('[data-signed="서명 1"]'); again.dblclick(); sign('김'); expect(pictures(first)).to_have_count(1); assert pictures(first).bounding_box()['width'] < wide - 5
    data = save(); stamps = lambda d: [a.get_object() for a in PdfReader(io.BytesIO(d)).pages[0]['/Annots'] if a.get_object()['/Subtype'] == '/Stamp']; assert len(stamps(data)) == 1; picker.set_input_files([file('다시.pdf', data)]); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', '다시.pdf'); page.wait_for_timeout(1500); again.dblclick(); sign('박문수'); data = save(); assert len(stamps(data)) == 1, stamps(data)
    # a dropdown says what's chosen while it still has the focus
    page.keyboard.press('h'); page.wait_for_timeout(600); page.keyboard.press('f'); [page.keyboard.press('Shift+F') for _ in range(4)]; s = first.locator('[data-whole]').bounding_box(); page.mouse.click(*at(200, 440)); page.wait_for_timeout(300); name = bar.get_by_role('textbox', name='이름').input_value(); [page.keyboard.press('Escape') for _ in range(3)]; f = page.locator(f'[data-field="{name}"]'); f.click(); page.get_by_role('menuitemradio', name='항목 2').click(); page.wait_for_timeout(500); assert f.evaluate('e => getComputedStyle(e).backgroundColor') == 'rgba(0, 0, 0, 0)' and name.startswith('드롭다운'), (name, f.evaluate('e => getComputedStyle(e).backgroundColor'))
