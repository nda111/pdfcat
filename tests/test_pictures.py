"""Taking pictures out (the images tool): on the pages, each picture framed as it's pointed at (a photo, and a plot drawn in lines, without
its caption); clicked, shown on its own at its own size (the photo's pixels as they are; the plot drawn finely), cut down by a handle,
saved as a PNG; all the document's images at once in a ZIP, each as it is in the file. Made-up pictures only.
Build first (npm run build), then: uv run python tests/test_pictures.py"""
import io, zipfile
from playwright.sync_api import expect
from editor import editor, file
from PIL import Image

def jpeg(w, h, c):
    im = Image.new('RGB', (w, h), c); [im.putpixel((x, x * h // w), (0, 0, 0)) for x in range(w)]; o = io.BytesIO(); im.save(o, 'JPEG', quality=90); return o.getvalue()
def doc():
    pic = jpeg(900, 600, (40, 120, 200))
    plot = b'0 0 1 RG 2 w 100 500 m 160 560 l 220 530 l 280 640 l 340 600 l 400 680 l S 0 g 1 w 100 480 m 420 480 l S 100 480 m 100 700 l S ' + b''.join(f'0.8 0.2 0.2 rg {120 + 60 * i} 480 30 {40 + 30 * i} re f '.encode() for i in range(5)) + b'BT /F1 10 Tf 100 455 Td (Figure 1: A made-up plot of nothing.) Tj ET BT /F1 11 Tf 72 300 Td (Some words of the page, not a figure.) Tj ET'
    page1 = b'q 360 0 0 240 120 420 cm /I Do Q BT /F1 10 Tf 120 400 Td (Figure 2: A made-up photo.) Tj ET'
    objs = {1: b'<</Type/Catalog/Pages 2 0 R>>', 2: b'<</Type/Pages/Count 2/Kids[3 0 R 4 0 R]>>',
            3: b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I 5 0 R>>/Font<</F1 8 0 R>>>>/Contents 6 0 R>>',
            4: b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 8 0 R>>>>/Contents 7 0 R>>',
            5: f'<</Type/XObject/Subtype/Image/Width 900/Height 600/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length {len(pic)}>>stream\n'.encode() + pic + b'\nendstream',
            6: f'<</Length {len(page1)}>>stream\n'.encode() + page1 + b'\nendstream', 7: f'<</Length {len(plot)}>>stream\n'.encode() + plot + b'\nendstream',
            8: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'}
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k, body in objs.items(): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + body + b'\nendobj\n'
    start = len(out); out += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() for k in sorted(at)) + f'trailer<</Size {len(objs) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n'.encode()
    return bytes(out)

with editor() as ed:
    page, picker, shot = ed.use('page picker shot')
    picker.set_input_files([file('그림.pdf', doc())]); expect(page.locator('[data-page]')).to_have_count(2); page.wait_for_timeout(800)
    page.locator('[data-preview]').first.click(); page.keyboard.press('x'); expect(page.locator('[data-images-bar]')).to_be_visible()
    layers = page.locator('[data-figures]'); expect(layers.first.locator('[data-figure]')).to_have_count(1); expect(layers.nth(1).locator('[data-figure]')).to_have_count(1)
    # (pointed at: framed)
    f = layers.first.locator('[data-figure]'); f.hover(); page.wait_for_timeout(300); assert 'rgb(' in f.evaluate('e => getComputedStyle(e).boxShadow').replace('rgba(0, 0, 0, 0)', ''), f.evaluate('e => getComputedStyle(e).boxShadow'); shot(page, 'images-pointed')
    # the photo: its own pixels; cut down by its corner
    f.click(); d = page.locator('[data-figure-dialog]'); expect(d.locator('img')).to_be_visible(); expect(d).to_contain_text('그림.pdf, 1쪽 · 900 × 600 px')
    page.wait_for_timeout(400); h = d.locator('[data-handle=se]').bounding_box(); page.mouse.move(h['x'] + 6, h['y'] + 6); page.mouse.down(); page.mouse.move(h['x'] - 150, h['y'] - 100, steps=5); page.mouse.up()
    with page.expect_download() as got: d.get_by_role('button', name='PNG로 저장').click()
    size = Image.open(got.value.path()).size; assert got.value.suggested_filename == '그림-p1-figure.png' and 500 < size[0] < 900 and 300 < size[1] < 600, size
    expect(d).to_have_count(0)
    # the plot: drawn finely (about 300 dpi), its caption not in it
    layers.nth(1).locator('[data-figure]').click(); expect(d.locator('img')).to_be_visible(); shot(page, 'images-plot')
    w, h = d.locator('img').evaluate('i => [i.naturalWidth, i.naturalHeight]')
    assert 1300 < w < 1450 and 850 < h < 1000, (w, h); d.get_by_role('button', name='취소').click(); expect(d).to_have_count(0)
    # all of them: each image as it is in the file
    with page.expect_download() as got: page.get_by_role('button', name='모든 이미지 (ZIP)').click()
    z = zipfile.ZipFile(got.value.path()); assert got.value.suggested_filename == '그림-images.zip' and [(n.filename, Image.open(z.open(n)).size) for n in z.infolist()] == [('그림-p1-1.png', (900, 600))]
    page.get_by_role('button', name='완료').click(); expect(page.locator('[data-images-bar]')).to_have_count(0); expect(layers).to_have_count(0)
