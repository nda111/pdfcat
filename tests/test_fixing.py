"""Scans made better (light, slant, which way up), and pages turned by any angle. Build first (npm run build), then: uv run python tests/test_fixing.py [folder for screenshots]"""
import base64, io, math
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import editor, file, scans

# A page of text as a scanner has it: turned, its paper grey and darker to the right, its ink pale
SCAN = """([turn, korean]) => { const W = 1240, H = 1754, aside = Math.abs(turn) > 45 && Math.abs(turn) < 135, c = document.createElement('canvas'); c.width = aside ? H : W; c.height = aside ? W : H; const g = c.getContext('2d'), light = g.createLinearGradient(0, 0, c.width, 0)
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.save(); g.translate(c.width / 2, c.height / 2); g.rotate(turn * Math.PI / 180); g.translate(-W / 2, -H / 2); g.fillStyle = '#000'; g.font = '30px "Noto Sans KR", "Noto Sans CJK KR", sans-serif'
  const en = 'The quick brown fox jumps over the lazy dog while several people read this page.', ko = '이 문서는 스캔한 페이지가 어느 쪽으로 놓였는지 알아보려고 만든 글입니다. 모두 읽을 수 있습니다.'
  for (let i = 0; i < 24; i++) g.fillText(((s) => s.slice(i * 7 % 40) + ' ' + s.slice(0, i * 7 % 40))(korean ? ko : en).slice(0, i % 6 === 5 ? 30 : korean ? 33 : 64), 140, 240 + i * 54); g.restore()
  g.globalCompositeOperation = 'lighten'; g.fillStyle = '#707070'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'multiply'; light.addColorStop(0, 'rgb(226,222,208)'); light.addColorStop(1, 'rgb(160,156,146)'); g.fillStyle = light; g.fillRect(0, 0, c.width, c.height); return [c.toDataURL('image/jpeg', .9), c.width, c.height] }"""

# How light the paper is at the left and right, how dark its darkest is, and how even the lines of writing are at its left
LOOK = """(of) => { const [sx, sy, sw, sh] = of.dataset.sheet.split(' ').map(Number), c = new OffscreenCanvas(Math.round(of.width * sw), Math.round(of.height * sh)), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(of, -of.width * sx, -of.height * sy); const { width: w, height: h } = c, d = g.getImageData(0, 0, w, h).data, at = (x, y) => d[(Math.round(y * h) * w + Math.round(x * w)) * 4]; let dark = 255; const rows = []
  for (let y = 0; y < h; y++) { let n = 0; for (let x = Math.round(w * .12); x < w * .6; x++) { const v = d[(y * w + x) * 4]; dark = Math.min(dark, v); if (v < 150) n++ } rows.push(n) } return { left: at(.05, .5), right: at(.95, .5), dark, empty: rows.slice(Math.round(h * .12), Math.round(h * .75)).filter((n) => n < 3).length / (h * .63), top: rows.findIndex((n) => n > 9) / h, w, h } }"""

with editor() as ed:
    page, picker, dialog, shot = ed.use('page picker dialog shot')
    turns = [(3.2, False), (178, False), (90, True), (-2.4, True)]; pictures = []
    for turn in turns: url, w, h = page.evaluate(SCAN, list(turn)); pictures.append((base64.b64decode(url.split(',')[1]), w, h))
    given = scans(pictures); picker.set_input_files([file('스캔.pdf', given)]); form = dialog.locator('[data-fixing]')
    # it's told about as it's opened, and nothing's done to it unasked
    offer = page.locator('[data-sonner-toast]').filter(has_text='기울었거나 어두운 스캔본'); expect(offer).to_be_visible(timeout=20_000); expect(page.get_by_role('button', name='실행 취소', exact=True)).to_be_disabled()
    offer.get_by_role('button', name='스캔 보정').click(); expect(form).to_be_visible(); after = form.get_by_role('img', name='보정 후'); expect(form.get_by_text('스캔한 페이지 (4)')).to_be_visible(); expect(form.locator('[data-spinner]')).to_have_count(0, timeout=40_000); expect(after).to_have_attribute('aria-busy', 'false', timeout=60_000); page.wait_for_timeout(1200); shot(page, 'fix-scan')
    before, now = form.get_by_role('img', name='보정 전').evaluate(LOOK), after.evaluate(LOOK); assert before['right'] < 170 and before['empty'] < 0.3, before; assert min(now['left'], now['right']) > 245 and now['dark'] < 100 and now['empty'] > before['empty'] + 0.15, (before, now)
    # switched off, its sliders stay where they are, and the light goes out smoothly; the pointer on the page is a lens; what's found can be set by hand
    tall = form.bounding_box()['height']; tick = form.get_by_role('checkbox', name='밝기와 대비'); tick.click(); page.wait_for_timeout(120); half = after.evaluate(LOOK)['right']; page.wait_for_timeout(700); assert after.evaluate(LOOK)['right'] < 170 < half + 1, half; expect(form.get_by_role('slider', name='대비')).to_be_disabled(); assert form.bounding_box()['height'] == tall; tick.click(); page.wait_for_timeout(700)
    b = after.bounding_box(); page.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 3); expect(page.locator('[data-loupe]')).to_be_visible(); shot(page, 'fix-lens'); page.mouse.move(b['x'] + 100, b['y'] - 60); expect(page.locator('[data-loupe]')).to_have_count(0)
    own = form.get_by_role('slider', name='각도'); assert abs(float(own.input_value()) + 3.2) < 0.15, own.input_value()
    form.get_by_role('slider', name='대비').fill('-50'); page.wait_for_timeout(200); assert after.evaluate(LOOK)['dark'] > now['dark'] + 20; form.get_by_role('slider', name='대비').fill('0')
    form.get_by_role('button', name='적용').click(); expect(page.get_by_text('4 페이지를 바로잡았습니다.')).to_be_visible(timeout=90_000); page.wait_for_timeout(1500); shot(page, 'fix-done')
    # all of them are upright, the pictures in the file the same, and the link where it was on the page
    saved = ed.save(); made = PdfReader(io.BytesIO(saved)); assert [p.rotation % 360 for p in made.pages] == [0, 180, 270, 0], [p.rotation for p in made.pages]; assert len(saved) < len(given) * 1.25, (len(given), len(saved)); assert all(jpeg in saved for jpeg, _, _ in pictures)
    rect = [float(v) for v in made.pages[0]['/Annots'][0].get_object()['/Rect']]; w, h = (float(v) for v in made.pages[0].mediabox[2:]); a = math.radians(3.2); x, y = w / 2 - 50, 0; assert abs((rect[0] + rect[2]) / 2 - (w / 2 + x * math.cos(a))) < 1 and abs((rect[1] + rect[3]) / 2 - (h / 2 + x * math.sin(a))) < 1.5, rect
    # as it was with one undo, and the other way round
    page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert [p.rotation % 360 for p in PdfReader(io.BytesIO(ed.save())).pages] == [0, 0, 0, 0]; page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(400)

    # by any angle: one page, which becomes bigger for it, then the size it had
    page.keyboard.press('t'); expect(form).to_be_visible(); page.wait_for_timeout(1500); slider = form.get_by_role('slider', name='각도'); b = slider.bounding_box(); page.mouse.move(b['x'] + b['width'] / 2, b['y'] + 10); page.mouse.down(); seen = []
    for i in range(1, 30): page.mouse.move(b['x'] + b['width'] * (0.5 + i / 50), b['y'] + 10); seen.append(float(slider.input_value()))
    page.mouse.up(); assert seen == sorted(seen) and seen[-1] == 45, seen; form.get_by_role('button', name='취소').click(); expect(form).to_have_count(0); page.keyboard.press('t'); expect(form).to_be_visible(); angle = form.get_by_role('spinbutton', name='각도(도)'); assert abs(float(angle.input_value()) + 3.2) < 0.15, angle.input_value()
    angle.fill('30'); form.get_by_role('radio', name='잘리지 않게 늘리기').click(); page.wait_for_timeout(900); shot(page, 'fix-tilt'); form.get_by_role('button', name='적용').click(); expect(page.get_by_text('1 페이지를 바로잡았습니다.')).to_be_visible(timeout=20_000)
    size = [float(v) for v in PdfReader(io.BytesIO(ed.save())).pages[0].mediabox]; wide, high = size[2] - size[0], size[3] - size[1]; a = math.radians(30); assert abs(wide - (w * math.cos(a) + h * math.sin(a))) < 0.5 and abs(high - (w * math.sin(a) + h * math.cos(a))) < 0.5, size
    page.keyboard.press('t'); expect(angle).to_have_value('30'); form.get_by_role('button', name='자동으로 맞추기').click(); expect(slider).to_be_disabled(); page.wait_for_function("() => Math.abs(document.querySelector('[data-fixing] [role=spinbutton]').value) < 5", timeout=30_000); form.get_by_role('button', name='보정 없애기').click(); page.wait_for_timeout(1500)
    size = [float(v) for v in PdfReader(io.BytesIO(ed.save())).pages[0].mediabox]; assert abs(size[2] - size[0] - w) < 0.1, size

    # with its empty corners cut off; and one far more askew, found as well
    page.keyboard.press('t'); expect(form).to_be_visible(); angle.fill('10'); form.get_by_role('radio', name='빈 부분 잘라내기').click(); page.wait_for_timeout(700); shot(page, 'fix-cut'); form.get_by_role('button', name='적용').click(); page.wait_for_timeout(2500); size = [float(v) for v in PdfReader(io.BytesIO(ed.save())).pages[0].mediabox]; wide, high = size[2] - size[0], size[3] - size[1]
    c, d = math.cos(math.radians(10)), math.sin(math.radians(10)); assert abs(wide - (w * c - h * d) / (c * c - d * d)) < 0.5 and abs(high - (h * c - w * d) / (c * c - d * d)) < 0.5, size; page.keyboard.press('Control+z'); page.wait_for_timeout(500)
    for far in (37, -28):
        url, sw, sh = page.evaluate(SCAN, [far, False]); other = ed.ctx.new_page(); other.goto(page.url); other.close(); picker.set_input_files([file(f'많이 {far}.pdf', scans([(base64.b64decode(url.split(',')[1]), sw, sh)]))]); page.wait_for_timeout(1500); page.keyboard.press('t'); expect(form).to_be_visible(); form.get_by_role('button', name='자동으로 맞추기').click(); page.wait_for_function(f"() => Math.abs(+document.querySelector('[data-fixing] [role=spinbutton]').value + {far}) < 0.5", timeout=30_000); ed.esc(); expect(form).to_have_count(0)
    ed.tab('스캔.pdf').click(); page.wait_for_timeout(500)

    # what's read on a page, and marked on it, goes along
    cells = page.locator('[data-page]'); cells.nth(3).click(); page.keyboard.press('o'); expect(page.get_by_text('1 페이지의 글자를 인식했습니다')).to_be_visible(timeout=90_000); preview = page.locator('[data-preview]').first; page.keyboard.press('h'); page.get_by_role('radio', name='사각형', exact=True).click(); page.wait_for_timeout(700)
    b = preview.locator('[data-whole]').bounding_box(); ends = (b['x'] + b['width'] * 0.10, b['y'] + b['height'] * 0.11), (b['x'] + b['width'] * 0.6, b['y'] + b['height'] * 0.17); page.mouse.move(*ends[0]); page.mouse.down(); page.mouse.move(*ends[1], steps=6); page.mouse.up(); page.keyboard.press('Escape'); page.keyboard.press('Escape'); page.wait_for_timeout(600)
    page.keyboard.press('t'); expect(form).to_be_visible(); start = float(angle.input_value()); angle.fill(str(start + 12)); form.get_by_role('button', name='적용').click(); expect(form).to_have_count(0); page.wait_for_timeout(3000); shot(page, 'fix-marked')
    last = PdfReader(io.BytesIO(ed.save())).pages[3]; ways = []
    def seen(text, cm, tm, *_):
        if text.strip(): a, b = tm[0] * cm[0] + tm[1] * cm[2], tm[0] * cm[1] + tm[1] * cm[3]; ways.append(math.degrees(math.atan2(b, a)))
    words = last.extract_text(visitor_text=seen); assert '페이지' in words.replace(' ', ''), words[:200]; ways.sort(); assert abs(ways[len(ways) // 2] + 12) < 1, ways[:5]
    marks = [a.get_object() for a in last['/Annots'] if a.get_object()['/Subtype'] != '/Link']; r = [float(v) for v in marks[0]['/Rect']]; w, h = (float(v) for v in last.mediabox[2:]); a = math.radians(12); x, y = -0.15 * w, 0.36 * h; assert len(marks) == 1 and abs((r[0] + r[2]) / 2 - (w / 2 + x * math.cos(a) + y * math.sin(a))) < 4 and abs((r[1] + r[3]) / 2 - (h / 2 - x * math.sin(a) + y * math.cos(a))) < 4, (r, w, h)

    # as a pipeline's step: the scans among them, read after that
    page.evaluate("() => localStorage.clear()"); page.keyboard.press('Escape'); page.keyboard.press('q'); expect(dialog.locator('[data-pipeline]')).to_be_visible(); dialog.locator('[data-add="scan"]').click(); page.wait_for_timeout(500); dialog.get_by_role('radio', name='여기서 열기').check(); shot(page, 'fix-pipeline'); dialog.get_by_role('button', name='실행', exact=True).click(); expect(page.locator('[data-tab]')).to_have_count(4, timeout=90_000)
    ed.problems[:] = [p for p in ed.problems if 'diacritics' not in p] # (what the engine that reads says to itself)
