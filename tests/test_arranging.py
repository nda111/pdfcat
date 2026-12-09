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
    page.keyboard.down('Control')
    for x, y, w, h in ((40, 40, 60, 30), (120, 91, 80, 40), (270, 200, 50, 50)): page.keyboard.up('Control'); page.keyboard.press('r'); page.keyboard.down('Control'); drag(x, y, x + w, y + h)
    page.keyboard.up('Control'); expect(marks).to_have_count(3); page.keyboard.press('v'); drag(20, 20, 380, 300); bar.get_by_role('button', name='정렬과 순서').click(); near = lambda a, b, by=1: abs(a - b) <= by
    was_at = boxes(); button_in('위쪽 맞춤'); page.wait_for_timeout(90); on_way = boxes(); page.wait_for_timeout(400); b = boxes(); assert b[1][1] < on_way[1][1] < was_at[1][1] or b[2][1] < on_way[2][1] < was_at[2][1], (was_at, on_way, b); assert near(b[0][1], b[1][1]) and near(b[1][1], b[2][1]), b
    button_in('가로 간격을 같게'); page.wait_for_timeout(500); b = boxes(); assert near(b[1][0] - b[0][0] - b[0][2], b[2][0] - b[1][0] - b[1][2], 2), b; shot(page, 'arranging')
    button_in('오른쪽 맞춤'); page.wait_for_timeout(500); b = boxes(); right = [x + w for x, _, w, _ in b]; assert max(right) - min(right) <= 1, b
    # they're over each other now: which is on top
    order = lambda: marks.evaluate_all('all => all.map((e) => e.dataset.mark)'); was = order(); page.keyboard.press('Escape'); expect(page.locator('[data-arrange]')).to_have_count(0); expect(bar).to_be_visible(); page.mouse.click(*at(b[1][0] + 1, b[1][1] + 20)); page.wait_for_timeout(200); page.keyboard.press('Control+Shift+BracketRight'); page.wait_for_timeout(400); top = order(); assert top[2] == was[1], (was, top); page.keyboard.press('Control+BracketLeft'); page.wait_for_timeout(400); assert order()[1] == was[1], order(); page.keyboard.press('Control+Shift+BracketLeft'); page.wait_for_timeout(400); assert order()[0] == was[1], order()
    # the magnet: held by the page's middle when it's close, and not with Ctrl
    box = lambda: first.locator(f'[data-mark="{was[1]}"]').bounding_box(); b = box(); middle = lambda b: (b['x'] + b['width'] / 2 - s['x']) / pt; x, y = (b['x'] + b['width'] * 0.25 - s['x']) / pt, (b['y'] - s['y']) / pt + 1; off = 200 - middle(b)
    drag(x, y, x + off + 4, y + 150, up=False); expect(first.locator('[data-guides]')).to_have_count(1); shot(page, 'magnet'); page.mouse.up(); page.wait_for_timeout(300); expect(first.locator('[data-guides]')).to_have_count(0); assert abs(middle(box()) - 200) < 0.6, middle(box())
    x, y = x + off, y + 150; page.mouse.move(*at(x, y)); page.mouse.down(); page.keyboard.down('Control'); page.mouse.move(*at(x + 2, y + 3)); page.mouse.move(*at(x + 4, y + 5)); page.mouse.up(); page.keyboard.up('Control'); page.wait_for_timeout(300); assert abs(middle(box()) - 204) < 0.8, middle(box())

    # a rounded rectangle: how round, by a handle in its corner; as round when it's made bigger
    page.keyboard.press('Escape'); page.keyboard.press('r'); page.keyboard.press('Shift+R'); page.keyboard.down('Control'); drag(60, 280, 160, 360); page.keyboard.up('Control'); rounded = first.locator('[data-markup=round]'); expect(rounded).to_have_count(1); shape = lambda: rounded.locator('path').last.get_attribute('d'); grip = first.locator('[data-handle=round]'); before = shape(); g = grip.bounding_box(); gx, gy = (g['x'] + g['width'] / 2 - s['x']) / pt, (g['y'] + g['height'] / 2 - s['y']) / pt; drag(gx, gy, gx + 20, gy + 20); after = shape(); assert after != before; g = grip.bounding_box(); assert abs((g['x'] + g['width'] / 2 - s['x']) / pt - 60 - 36) < 4, (g, gx); shot(page, 'round'); page.keyboard.press('Delete'); expect(rounded).to_have_count(0)

    # a place for a signature: signed, and twice, signed anew; also where it's a file's already
    page.keyboard.press('f'); [page.keyboard.press('Shift+F') for _ in range(5)]; page.mouse.click(*at(60, 400)); page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.keyboard.press('Escape'); expect(bar).to_have_count(0); asks = page.get_by_role('dialog'); pictures = lambda p: p.locator('[data-markup=picture]')
    def sign(name): asks.get_by_role('radio', name='글자').click(); asks.get_by_role('textbox', name='이름').fill(name); asks.get_by_role('button', name='페이지에 넣기').click(); expect(asks).to_have_count(0); page.wait_for_timeout(400)
    page.locator('[data-field="서명 1"]').click(); sign('홍길동'); expect(pictures(first)).to_have_count(1); wide = pictures(first).bounding_box()['width']; again = page.locator('[data-signed="서명 1"]'); again.dblclick(); sign('김'); expect(pictures(first)).to_have_count(1); assert pictures(first).bounding_box()['width'] < wide - 5
    data = save(); stamps = lambda d: [a.get_object() for a in PdfReader(io.BytesIO(d)).pages[0]['/Annots'] if a.get_object()['/Subtype'] == '/Stamp']; assert len(stamps(data)) == 1; picker.set_input_files([file('다시.pdf', data)]); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', '다시.pdf'); page.wait_for_timeout(1500); again.dblclick(); sign('박문수'); data = save(); assert len(stamps(data)) == 1, stamps(data)
    # a dropdown says what's chosen while it still has the focus
    page.keyboard.press('h'); page.wait_for_timeout(600); page.keyboard.press('f'); [page.keyboard.press('Shift+F') for _ in range(4)]; s = first.locator('[data-whole]').bounding_box(); page.mouse.click(*at(200, 440)); page.wait_for_timeout(300); name = bar.get_by_role('textbox', name='이름').input_value(); [page.keyboard.press('Escape') for _ in range(3)]; f = page.locator(f'[data-field="{name}"]'); f.click(); page.get_by_role('menuitemradio', name='항목 2').click(); page.wait_for_timeout(500); assert f.evaluate('e => getComputedStyle(e).backgroundColor') == 'rgba(0, 0, 0, 0)' and name.startswith('드롭다운'), (name, f.evaluate('e => getComputedStyle(e).backgroundColor'))
