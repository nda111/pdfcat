"""Two documents compared by more than their words: pictures and drawings, and how text is set. Build first (npm run build), then: uv run python tests/test_looks.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject as N
from editor import editor, file, shots


def document(*pages):
    w = PdfWriter(); font = lambda name: DictionaryObject({N('/Type'): N('/Font'), N('/Subtype'): N('/Type1'), N('/BaseFont'): N(name)})
    for code in pages:
        p = w.add_blank_page(400, 500); c = DecodedStreamObject(); c.set_data(code.encode()); p[N('/Resources')] = DictionaryObject({N('/Font'): DictionaryObject({N('/F'): font('/Helvetica'), N('/B'): font('/Helvetica-Bold')})}); p[N('/Contents')] = w._add_object(c)
    out = io.BytesIO(); w.write(out); return out.getvalue()


text = lambda said, y, font='F', size=12: f'BT 0 g /{font} {size} Tf 40 {y} Td ({said}) Tj ET '
chart = lambda third: '0.2 0.4 0.8 rg 60 250 40 60 re f 110 250 40 90 re f ' + f'160 250 40 {third} re f 0 G 50 250 m 210 250 l S '
# the chart's third bar is another, and it's further down; a circle's gone, a triangle came; one line is bold; the square is the same, on the next page
before = document(text('First words here', 450) + text('Plain line', 430) + chart(40) + '0.8 0 0 rg 300 100 50 50 re f ', text('Second page', 450) + '1 0 0 RG 3 w 100 100 80 30 re S ')
after = document(text('First words here', 450) + text('Plain line', 430, 'B') + '1 0 0 1 0 -60 cm ' + chart(70), text('Second page', 450) + '0.8 0 0 rg 300 160 50 50 re f 0 0.6 0 rg 60 300 m 120 300 l 90 360 l f ')

with editor() as ed:
    page, picker, tabs, shot = ed.use('page picker tabs shot')
    picker.set_input_files([file('전.pdf', before), file('후.pdf', after)]); page.wait_for_timeout(1200); names = tabs.locator('[data-name]'); names.nth(0).click(); names.nth(1).click(modifiers=['Control']); page.wait_for_timeout(300); page.keyboard.press('b')
    expect(page.locator('[data-compared="4"]')).to_be_visible(timeout=20_000); items = page.locator('[data-change]'); expect(items).to_have_count(4); said = items.all_text_contents(); assert [s for s in said if s] == ['Plain line (보통 굵기)Plain line (굵게)'], said; assert sorted(items.nth(i).locator('img').count() for i in range(4)) == [0, 1, 1, 2], said
    # of the chart it's the bar that's marked, not all of it
    two = next(i for i in range(4) if items.nth(i).locator('img').count() == 2); items.nth(two).click(); page.wait_for_timeout(600); key = items.nth(two).get_attribute('data-change'); mark = page.locator(f'[data-side="1"] [data-changed="{key}"]'); sheet = page.locator('[data-row-pages="1 1"] [data-side="1"] [data-sheet]').bounding_box(); m = mark.first.bounding_box(); assert mark.count() == 1 and m['width'] / sheet['width'] < 0.14 and abs((m['x'] - sheet['x']) / sheet['width'] - 0.4) < 0.02, (m, sheet); shot(page, 'looks')
    with page.expect_download(timeout=30_000) as d: page.get_by_role('button', name='PDF로 저장').click()
    r = PdfReader(d.value.path()); told = ' '.join(p.extract_text() for p in r.pages); frames = [a.get_object()['/Subtype'] for p in r.pages for a in p.get('/Annots') or []]; assert '모양이 달라졌습니다' in told and '빠졌습니다' in told and '보통 굵기 → 굵게' in told and frames.count('/Square') == 3, (told, frames)
    if shots: d.value.save_as(shots / 'diff.pdf')
