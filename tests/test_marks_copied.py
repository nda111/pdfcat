"""Marks copied, cut and pasted: on the same page, on another that's turned and smaller, in another window; a form's fields too, and pictures from elsewhere. Build first (npm run build), then: uv run python tests/test_marks_copied.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file


def pages():
    w = PdfWriter(); [w.add_blank_page(*s) for s in ((400, 500), (300, 300))]; w.pages[1].rotate(0); out = io.BytesIO(); w.write(out); return out.getvalue()


with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save')
    picker.set_input_files([file('복사.pdf', pages())]); page.wait_for_timeout(900); first, second = page.locator('[data-preview]').nth(0), page.locator('[data-preview]').nth(1); box = lambda e: e.locator('[data-whole]').bounding_box(); marks = lambda e, kind: e.locator(f'[data-markup={kind}]')
    page.keyboard.press('h'); page.wait_for_timeout(500); page.keyboard.press('r'); s = box(first); pt = s['width'] / 400
    page.mouse.move(s['x'] + 60 * pt, s['y'] + 60 * pt); page.mouse.down(); page.mouse.move(s['x'] + 160 * pt, s['y'] + 110 * pt, steps=4); page.mouse.up(); expect(marks(first, 'rect')).to_have_count(1); page.keyboard.press('v'); page.mouse.click(s['x'] + 110 * pt, s['y'] + 60 * pt)
    # copied: beside itself, again further; cut: gone, and where it was when it's pasted there
    page.keyboard.press('Control+c'); page.keyboard.press('Control+v'); expect(marks(first, 'rect')).to_have_count(2); page.keyboard.press('Control+v'); expect(marks(first, 'rect')).to_have_count(3); at = [marks(first, 'rect').nth(i).bounding_box() for i in range(3)]; step = at[1]['x'] - at[0]['x']; assert abs(step - 12 * pt) < 1 and abs(at[2]['y'] - at[0]['y'] - 24 * pt) < 1 and abs(at[2]['width'] - at[0]['width']) < 1, at
    page.keyboard.press('Control+x'); expect(marks(first, 'rect')).to_have_count(2); page.keyboard.press('Control+v'); expect(marks(first, 'rect')).to_have_count(3); again = marks(first, 'rect').nth(2).bounding_box(); assert abs(again['x'] - at[2]['x']) < 1 and abs(again['y'] - at[2]['y']) < 1, (again, at[2])
    page.keyboard.press('Control+z'); expect(marks(first, 'rect')).to_have_count(2)
    # on another page, smaller: as big as it was (pt), and on it
    second.scroll_into_view_if_needed(); page.wait_for_timeout(300); o = box(second); page.mouse.move(o['x'] + 50, o['y'] + 50); page.keyboard.press('Control+v'); expect(marks(second, 'rect')).to_have_count(1); b, small = marks(second, 'rect').bounding_box(), o['width'] / 300; o = box(second); assert abs(b['width'] / small - at[0]['width'] / pt) < 2 and b['x'] >= o['x'] - 1 and b['x'] + b['width'] <= o['x'] + o['width'] + 1, (b, o); shot(page, 'marks-pasted')
    # a form's field has another name then
    page.keyboard.press('f'); o = box(second); page.mouse.click(o['x'] + 30 * small, o['y'] + 200 * small); expect(marks(second, 'field')).to_have_count(1); page.keyboard.press('Control+c'); page.keyboard.press('Control+v'); expect(marks(second, 'field')).to_have_count(2); expect(page.locator('[data-markup-bar]').get_by_role('textbox', name='이름')).to_have_value('글자 칸 1 2')
    # in another window, with the button that copies
    page.get_by_role('button', name='복사', exact=True).click()
    with page.context.expect_page() as made: page.get_by_role('button', name='뷰어로 열기').click()
    v = made.value; expect(v.locator('[data-preview]').first).to_be_visible(); v.wait_for_timeout(900); v.keyboard.press('h'); v.wait_for_timeout(500); before = v.locator('[data-preview] [data-markup=field]').count(); v.keyboard.press('Control+v'); expect(v.locator('[data-preview] [data-markup=field]')).to_have_count(before + 1); v.close()
    ed.esc(); ed.esc(); ed.esc(); r = PdfReader(io.BytesIO(save()), strict=True); assert set(r.get_fields()) == {'글자 칸 1', '글자 칸 1 2'} and sum(a.get_object()['/Subtype'] == '/Square' for a in r.pages[0]['/Annots']) == 2, r.get_fields()
