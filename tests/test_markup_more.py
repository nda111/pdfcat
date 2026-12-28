"""Marking up, more: a check mark among the shapes (a line drawn as ✓ is, never filled, saved as a PolyLine); the image tool (images
asked for, several at once, put on the page in one step that one Undo takes back); images dropped on a page, where they're dropped;
those picked moved with the arrow keys: 2 pt, finely with Ctrl (¼ pt), further with Shift (10 pt); a text box's size typed in, chosen from
its list, or a step up and down with Ctrl+Shift+> and < (as it's written, and picked), and its ✓ saved in the font of symbols; a signature from an image that's see-through
already (a PNG without paper: it was all taken off before, as if paper), tinted blue, shown and put on the page. Made-up files only.
Build first (npm run build), then: uv run python tests/test_markup_more.py [folder for screenshots]"""
import io, os, pathlib
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file

def blank():
    w = PdfWriter(); w.add_blank_page(400, 500); out = io.BytesIO(); w.write(out); return out.getvalue()

# (images made in the page: a red and a blue square, and a wide green one)
MAKE = """async ([name, w, h, color]) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
  return new File([await c.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' }) }"""

with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save')
    picker.set_input_files([file('그림판.pdf', blank())]); page.wait_for_timeout(900)
    first = page.locator('[data-preview]').first; whole = lambda: first.locator('[data-whole]').bounding_box(); bar = page.locator('[data-markup-bar]')
    page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(500)
    # a check mark: the shape after the heart
    page.keyboard.press('r')
    for _ in range(14):
        if bar.get_by_role('radio', name='체크 표시').count(): break
        page.keyboard.press('Shift+r')
    expect(bar.get_by_role('radio', name='체크 표시')).to_be_visible()
    s = whole(); pt = s['width'] / 400
    page.mouse.move(s['x'] + 40 * pt, s['y'] + 40 * pt); page.mouse.down(); page.mouse.move(s['x'] + 100 * pt, s['y'] + 90 * pt, steps=4); page.mouse.up()
    check = first.locator('[data-markup=check]'); expect(check).to_have_count(1)
    d = check.locator('path').first.get_attribute('d'); assert d and 'Z' not in d.upper(), d  # (open: a line)
    # the image tool: two images asked for at once, put in one step, both picked; one Undo takes both
    page.evaluate(f"""async () => {{ const make = {MAKE}; const files = [await make(['red.png', 120, 120, '#d31510']), await make(['blue.png', 80, 80, '#1d5fbf'])];
      window.showOpenFilePicker = async () => files.map((f) => ({{ getFile: async () => f }})) }}""")
    pictures = first.locator('[data-markup=picture]')
    bar.get_by_role('radio', name='이미지').click(); expect(pictures).to_have_count(2)
    a, b = pictures.nth(0).bounding_box(), pictures.nth(1).bounding_box(); assert abs((b['x'] - a['x']) - (b['y'] - a['y'])) < 2 and b['x'] != a['x'], (a, b)  # (the second a little further down and right)
    expect(bar.get_by_role('radio', name='선택하고 옮기기')).to_be_checked()
    page.keyboard.press('Control+z'); expect(pictures).to_have_count(0); page.keyboard.press('Control+Shift+z'); expect(pictures).to_have_count(2); shot(page, 'markup-images')
    # dropped on the page: where they're dropped (the first's middle there), and not opened as documents
    docs = page.locator('[data-doc-tab], [data-tab]').count()
    at = (s['x'] + 300 * pt, s['y'] + 400 * pt)
    page.evaluate(f"""async ([x, y]) => {{ const make = {MAKE}; const t = new DataTransfer(); t.items.add(await make(['green.png', 200, 50, '#17703a'])); t.items.add(await make(['red2.png', 60, 60, '#d31510']));
      const on = document.elementFromPoint(x, y); for (const type of ['dragenter', 'dragover', 'drop']) on.dispatchEvent(new DragEvent(type, {{ dataTransfer: t, clientX: x, clientY: y, bubbles: true, cancelable: true }})) }}""", list(at))
    expect(pictures).to_have_count(4); g = pictures.nth(2).bounding_box()
    assert abs(g['x'] + g['width'] / 2 - at[0]) < 3 and abs(g['y'] + g['height'] / 2 - at[1]) < 3 and g['width'] > g['height'] * 3.5, (g, at)
    page.wait_for_timeout(400); assert page.locator('[data-doc-tab], [data-tab]').count() == docs
    # arrows: the two just dropped (picked) moved 2 pt, ¼ pt with Ctrl, 10 pt with Shift
    def x_now(): return pictures.nth(2).bounding_box()['x']
    start = [pictures.nth(i).bounding_box() for i in (2, 3)]
    for key, by in (('ArrowRight', 2), ('Control+ArrowRight', 0.25), ('Shift+ArrowRight', 10), ('Control+ArrowLeft', -0.25)):
        was = x_now(); page.keyboard.press(key); page.wait_for_timeout(250); moved = (x_now() - was) / pt
        assert abs(moved - by) < 0.15, (key, moved, by)
    was = pictures.nth(2).bounding_box()['y']; page.keyboard.press('ArrowDown'); page.wait_for_timeout(250); assert abs((pictures.nth(2).bounding_box()['y'] - was) / pt - 2) < 0.15
    end = [pictures.nth(i).bounding_box() for i in (2, 3)]; assert abs((end[0]['x'] - start[0]['x']) - (end[1]['x'] - start[1]['x'])) < 0.3 and abs((end[0]['x'] - start[0]['x']) / pt - 12) < 0.3, (start, end)  # (both moved together)
    shot(page, 'markup-dropped')
    def hit(e): r = e.bounding_box(); page.mouse.click(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2)
    # a text box's size: a step up as it's written (Ctrl+Shift+>), typed in, from the list, a step down (Ctrl+Shift+<) once picked
    page.keyboard.press('Escape'); page.keyboard.press('t'); size = bar.get_by_role('textbox', name='크기'); expect(size).to_have_value('14')
    page.mouse.click(s['x'] + 40 * pt, s['y'] + 200 * pt); expect(page.locator('[data-writer] textarea')).to_be_visible(); page.keyboard.type('size ✓ ok')
    page.keyboard.press('Control+Shift+Period'); expect(size).to_have_value('16'); page.keyboard.press('Control+Shift+Period'); expect(size).to_have_value('18')
    page.keyboard.press('Control+Enter'); text = first.locator('[data-markup=text]'); expect(text).to_have_count(1); page.wait_for_timeout(400); hit(text); expect(size).to_have_value('18')
    size.fill('13.5'); size.press('Enter'); expect(size).to_have_value('13.5'); size.fill('abc'); size.press('Enter'); expect(size).to_have_value('13.5')
    bar.locator('[data-size-box] button').click(); page.get_by_role('menuitemradio', name='24', exact=True).click(); expect(size).to_have_value('24')
    hit(text); page.keyboard.press('Control+Shift+Comma'); expect(size).to_have_value('20'); shot(page, 'markup-text-size')
    # a signature from a see-through PNG (black ink, no paper): shown, and put where the page is clicked
    page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.keyboard.press('g'); dialog = page.get_by_role('dialog'); expect(dialog).to_be_visible(); dialog.get_by_role('radio', name='이미지').click()
    ink = bytes(page.evaluate("""async () => { const c = new OffscreenCanvas(600, 220), g = c.getContext('2d'); g.strokeStyle = '#111'; g.lineWidth = 8; g.beginPath(); g.moveTo(40, 160); g.bezierCurveTo(150, 20, 300, 200, 560, 60); g.stroke();
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())] }"""))
    dialog.locator('[data-sign-file]').set_input_files({'name': 'sign.png', 'mimeType': 'image/png', 'buffer': ink}); expect(dialog.locator('canvas')).to_be_visible(); page.wait_for_timeout(500)
    # (tinted: blue, its ink's shape kept)
    expect(dialog.get_by_role('radio', name='원래 색')).to_be_checked(); dialog.get_by_role('radio', name='#1b3f9c').click(); page.wait_for_timeout(600)
    ink_is = page.evaluate("() => { const c = document.querySelector('[role=dialog] canvas'), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 250) return [d[i - 3], d[i - 2], d[i - 1]]; return null }")
    assert ink_is and abs(ink_is[0] - 0x1b) < 6 and abs(ink_is[1] - 0x3f) < 6 and abs(ink_is[2] - 0x9c) < 6, ink_is
    dialog.get_by_role('button', name='페이지에 넣기').click(); expect(dialog).to_have_count(0); expect(page.get_by_text('아직 아무것도 없습니다')).to_have_count(0)
    page.mouse.click(s['x'] + 200 * pt, s['y'] + 120 * pt); expect(pictures).to_have_count(5)
    # saved: the check a PolyLine (no fill), the four images stamps
    ed.esc(); ed.esc(); ed.esc(); made = save()
    if os.environ.get('PDFCAT_KEEP'): pathlib.Path(os.environ['PDFCAT_KEEP']).write_bytes(made)
    r = PdfReader(io.BytesIO(made), strict=True); annots = [a.get_object() for a in r.pages[0].get('/Annots', [])]
    kinds = sorted(a['/Subtype'] for a in annots); assert kinds == ['/FreeText', '/PolyLine', '/Stamp', '/Stamp', '/Stamp', '/Stamp', '/Stamp'], kinds
    assert '/IC' not in next(a for a in annots if a['/Subtype'] == '/PolyLine'), 'a check mark is never filled'
    box = next(a for a in annots if a['/Subtype'] == '/FreeText'); assert ' 20 Tf' in box['/DA'], box['/DA']
    # (its ✓, which its own font hasn't, drawn in the font of symbols: two fonts in how it looks, for other programs too)
    faces = box['/AP']['/N']['/Resources']['/Font']; assert len(faces) == 2 and any('Symbols' in str(f.get_object().get('/BaseFont', '')) for f in faces.values()), {k: f.get_object().get('/BaseFont') for k, f in faces.items()}
print('all passed')
