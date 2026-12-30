"""Editing an image placed in Markup: its brightness, contrast, hue and gamma, each by its slider (a drag one Undo step) and typed in,
back as it was by itself; a tone curve, by a point dragged; cropped by its frame's handles, and cut to an ellipse, the part still shown
staying where it was on the page. The picture itself is kept: the colours taken back, it's as it was. Saved, the image in the PDF is
made anew as it's shown (cropped, the outside of the ellipse see-through, its colours changed), as other programs show it; opened
again, it's there. Made-up files only. Build first (npm run build), then: uv run python tests/test_picture_edit.py [folder for screenshots]"""
import io, subprocess, tempfile, pathlib
from PIL import Image
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file


def blank():
    w = PdfWriter(); w.add_blank_page(400, 500); out = io.BytesIO(); w.write(out); return out.getvalue()


# (an image made in the page: red on its left half, blue on its right)
MAKE = """async () => { const c = new OffscreenCanvas(240, 120), g = c.getContext('2d'); g.fillStyle = '#d31510'; g.fillRect(0, 0, 120, 120); g.fillStyle = '#1d5fbf'; g.fillRect(120, 0, 120, 120);
  const f = new File([await c.convertToBlob({ type: 'image/png' })], 'halves.png', { type: 'image/png' }); window.showOpenFilePicker = async () => [{ getFile: async () => f }] }"""

with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save')
    picker.set_input_files([file('그림.pdf', blank())]); page.wait_for_timeout(900)
    first = page.locator('[data-preview]').first; bar = page.locator('[data-markup-bar]')
    page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(500)
    page.evaluate(MAKE)
    pictures = first.locator('[data-markup=picture]')
    bar.get_by_role('radio', name='이미지').click(); expect(pictures).to_have_count(1); page.wait_for_timeout(300)
    edits = bar.locator('[data-picture-edit]'); expect(edits).to_be_visible()

    # Colours: brightness by its slider's keys (one step once it stops), contrast and hue typed in; each back by itself
    edits.get_by_role('button', name='색 조정').click(); panel = page.locator('[data-adjust-panel]'); expect(panel).to_be_visible()
    bright = panel.get_by_role('slider', name='밝기'); bright.focus()
    for _ in range(10): page.keyboard.press('ArrowRight')
    expect(bright).to_have_value('10'); page.wait_for_timeout(700)
    edited = first.locator('[data-markup=picture] [data-edited]'); expect(edited).to_have_count(1)
    expect(first.locator('[data-markup=picture] feComponentTransfer')).to_have_count(1)
    contrast = panel.locator('[data-adjust=contrast] input[type=text], [data-adjust=contrast] input:not([type=range])').first
    contrast.fill('30'); contrast.press('Enter'); page.wait_for_timeout(300)
    hue = panel.locator('[data-adjust=hue] input:not([type=range])').first; hue.fill('180'); hue.press('Enter'); page.wait_for_timeout(300)
    expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_attribute('values', '180')
    # (the hue's back as it was by itself; the rest stays)
    panel.get_by_role('button', name='색조 원래대로').click(); expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_count(0); expect(panel.get_by_role('slider', name='대비')).to_have_value('30')
    hue.fill('180'); hue.press('Enter'); expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_count(1)
    # the tone curve: its middle pulled up, a point of its own
    curve = panel.locator('[data-tone-curve]'); c = curve.bounding_box()
    page.mouse.move(c['x'] + c['width'] * 0.5, c['y'] + c['height'] * 0.5); page.mouse.down(); page.mouse.move(c['x'] + c['width'] * 0.5, c['y'] + c['height'] * 0.3, steps=5); page.mouse.up()
    expect(curve.locator('[data-curve-point]')).to_have_count(3); page.wait_for_timeout(700)
    shot(page, 'picture-adjust')
    page.keyboard.press('Escape'); expect(panel).to_have_count(0)
    # (undone, a step at a time: the curve, then the hue)
    page.keyboard.press('Control+z'); page.wait_for_timeout(200); expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_count(1)
    page.keyboard.press('Control+z'); page.wait_for_timeout(200); expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_count(0)
    page.keyboard.press('Control+Shift+z'); page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(200); expect(first.locator('[data-markup=picture] feColorMatrix')).to_have_count(1)

    # Cropped: its right half taken off by the frame's right handle, and cut to an ellipse; what's left stays where it was on the page
    hit = lambda e: (lambda r: page.mouse.click(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2))(e.bounding_box())
    hit(pictures.first); expect(edits).to_be_visible()
    # (as it's seen: the picture's own frame, not all of what's in it, cut off or not)
    seen = lambda: pictures.first.locator('svg').first.evaluate("""(s) => { const m = s.parentNode.getScreenCTM(), p = (x, y) => new DOMPoint(x, y).matrixTransform(m), x = +s.getAttribute('x'), y = +s.getAttribute('y'), a = p(x, y), b = p(x + +s.getAttribute('width'), y + +s.getAttribute('height'))
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) } }"""); was = seen()
    edits.get_by_role('button', name='자르기와 모양').click(); dialog = page.locator('[data-crop-dialog]'); expect(dialog).to_be_visible(); page.wait_for_timeout(400)
    area = dialog.locator('[data-crop-area]').bounding_box(); handle = dialog.locator('[data-crop-handle=e]').bounding_box()
    page.mouse.move(handle['x'] + 6, handle['y'] + 6); page.mouse.down(); page.mouse.move(area['x'] + area['width'] * 0.5, handle['y'] + 6, steps=6); page.mouse.up()
    dialog.get_by_role('radio', name='타원').click(); shot(page, 'picture-crop')
    dialog.get_by_role('button', name='자르기', exact=True).click(); expect(dialog).to_have_count(0); page.wait_for_timeout(500)
    now = seen()
    assert abs(now['x'] - was['x']) < 2 and abs(now['y'] - was['y']) < 2 and abs(now['height'] - was['height']) < 2 and abs(now['width'] - was['width'] / 2) < 3, (was, now)
    expect(first.locator('[data-markup=picture] clipPath')).to_have_count(1)
    shot(page, 'picture-cropped')
    # (undone, it's whole again, where it was)
    page.keyboard.press('Control+z'); page.wait_for_timeout(300); assert abs(seen()['width'] - was['width']) < 2
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(300); assert abs(seen()['width'] - was['width'] / 2) < 3

    # Saved: the stamp's image is the left (red) half alone, its hue turned (red to cyan, about), outside the ellipse see-through
    ed.esc(); ed.esc(); ed.esc(); made = save()
    r = PdfReader(io.BytesIO(made), strict=True); annots = [a.get_object() for a in r.pages[0].get('/Annots', [])]
    stamp = next(a for a in annots if a['/Subtype'] == '/Stamp'); im = stamp['/AP']['/N']['/Resources']['/XObject']['/Im'].get_object()
    assert (im['/Width'], im['/Height']) == (120, 120), (im['/Width'], im['/Height'])
    assert '/SMask' in im, 'the outside of the ellipse is see-through'
    with tempfile.TemporaryDirectory() as tmp:
        pdf = pathlib.Path(tmp) / 'made.pdf'; pdf.write_bytes(made)
        subprocess.run(['pdftoppm', '-r', '72', '-png', str(pdf), str(pathlib.Path(tmp) / 'p')], check=True)
        shown = Image.open(next(pathlib.Path(tmp).glob('p*.png'))).convert('RGB')
    rect = [float(v) for v in stamp['/Rect']]; cx, cy = (rect[0] + rect[2]) / 2, 500 - (rect[1] + rect[3]) / 2
    middle = shown.getpixel((round(cx), round(cy))); corner = shown.getpixel((round(rect[0] + 2), round(500 - rect[3] + 2)))
    assert middle[0] < middle[1] and middle[0] < middle[2], ('its red turned towards cyan', middle)
    assert min(corner) > 245, ('outside the ellipse, the page', corner)

    # (what it was made from is kept with it, whole, with how it was changed)
    original = stamp['/PdfcatPicture'].get_object(); assert (original['/Width'], original['/Height']) == (240, 120), (original['/Width'], original['/Height'])

    def reopened(name, data):
        """The file opened again, in Markup, its picture picked"""
        ed.esc(); ed.esc(); ed.esc()
        picker.set_input_files([file(name, data)]); page.wait_for_timeout(1500)
        doc = page.locator('[data-preview]').first; expect(doc).to_be_visible()
        page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(800)
        return doc

    # Opened again: it's there, and it's changed again from what it was made from, as it was changed: the colours, the crop and the shape
    doc = reopened('그림 다시.pdf', made); shot(page, 'picture-reopened')
    rect_px = lambda: doc.locator('canvas').first.bounding_box()
    box = rect_px(); px = lambda x, y: (box['x'] + x / 400 * box['width'], box['y'] + y / 500 * box['height'])
    page.mouse.click(*px(cx, cy)); page.wait_for_timeout(400)
    expect(edits).to_be_visible()
    edits.get_by_role('button', name='색 조정').click(); expect(panel).to_be_visible()
    expect(panel.get_by_role('slider', name='밝기')).to_have_value('10'); expect(panel.get_by_role('slider', name='대비')).to_have_value('30'); expect(panel.get_by_role('slider', name='색조')).to_have_value('180')
    expect(panel.locator('[data-tone-curve] [data-curve-point]')).to_have_count(3)
    page.keyboard.press('Escape'); expect(panel).to_have_count(0)
    hit(doc.locator('[data-markup=picture]').first); expect(edits).to_be_visible()
    edits.get_by_role('button', name='자르기와 모양').click(); expect(dialog).to_be_visible(); page.wait_for_timeout(400)
    expect(dialog.get_by_role('radio', name='타원')).to_be_checked()
    # (the whole picture again, from what it was made from)
    dialog.get_by_role('button', name='이미지 전체').click(); dialog.get_by_role('button', name='자르기', exact=True).click(); expect(dialog).to_have_count(0); page.wait_for_timeout(500)
    again = save(); r = PdfReader(io.BytesIO(again), strict=True); stamps = [a.get_object() for a in r.pages[0].get('/Annots', []) if a.get_object()['/Subtype'] == '/Stamp']
    assert len(stamps) == 1, len(stamps)
    im = stamps[0]['/AP']['/N']['/Resources']['/XObject']['/Im'].get_object(); assert (im['/Width'], im['/Height']) == (240, 120), ('whole again', im['/Width'], im['/Height'])

    # One saved before (or changed elsewhere since), without what it was made from: it's picked and changed from the image it is
    w = PdfWriter(clone_from=io.BytesIO(made)); a = [x.get_object() for x in w.pages[0]['/Annots'] if x.get_object()['/Subtype'] == '/Stamp'][0]
    del a['/PdfcatPicture']; del a['/PdfcatMark']; out = io.BytesIO(); w.write(out)
    doc = reopened('그림 예전.pdf', out.getvalue()); box = rect_px()
    page.mouse.click(*px(cx, cy)); page.wait_for_timeout(400); expect(edits).to_be_visible()
    edits.get_by_role('button', name='색 조정').click(); expect(panel.get_by_role('slider', name='밝기')).to_have_value('0'); page.keyboard.press('Escape')
    picked = doc.locator('[data-markup=picture]').first.bounding_box(); assert abs(picked['width'] - box['width'] * (rect[2] - rect[0] - 2) / 400) < 4, ('where it was, as big', picked, box)
print('all passed')
