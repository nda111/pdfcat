"""Photos of sheets laid flat as they're made a PDF: found by itself, and set by hand. Build first (npm run build), then: uv run python tests/test_scan.py [folder for screenshots]"""
import io, math
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import editor, file

# A sheet with a curved top and bottom, half in shadow, on something dark; on it a grid of dots, whose places are known
PHOTO = """() => { const W = 900, H = 1200, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#4a3a30'; g.fillRect(0, 0, W, H)
  const at = (u, v) => [140 + u * 600 + v * 30, 160 + v * 840 + Math.sin(u * Math.PI) * 46 * (v < .5 ? 1 : 1) + u * 30], lit = (u) => Math.round(225 * (u > .5 ? .62 : 1 - u * .1))
  for (let i = 0; i < 300; i++) { const a = i / 300, b = (i + 1.4) / 300, l = lit(a); g.fillStyle = `rgb(${l},${l - 4},${l - 16})`; g.beginPath(); for (const [u, v] of [[a, 0], [b, 0], [b, 1], [a, 1]]) g.lineTo(...at(u, v)); g.fill() }
  g.fillStyle = '#1a1a1a'; for (let i = 1; i < 6; i++) for (let j = 1; j < 8; j++) { g.beginPath(); g.arc(...at(i / 6, j / 8), 9, 0, 7); g.fill() }
  return c.toDataURL('image/png') }"""
# The dots' places (parts of the page), how light the paper is in each half
LOOK = """async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'); c.width = 600; c.height = 840; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 600, 840); const d = g.getImageData(0, 0, 600, 840).data, dots = []
  for (let y = 1; y < 8; y++) for (let x = 1; x < 6; x++) { let sx = 0, sy = 0, n = 0; for (let j = -40; j <= 40; j++) for (let k = -40; k <= 40; k++) { const px = x * 100 + k, py = y * 105 + j, v = d[(py * 600 + px) * 4]; if (v < 110) { sx += k; sy += j; n++ } } dots.push(n ? [sx / n / 600, sy / n / 840] : [1, 1]) }
  const paper = [150, 450].map((x) => d[(52 * 600 + x) * 4]); return { dots, paper } }"""

with editor() as ed:
    import base64
    page, picker, dialog, shot = ed.use('page picker dialog shot')
    photo = base64.b64decode(page.evaluate(PHOTO).split(',')[1]); picker.set_input_files([file('종이.png', photo, 'image/png')]); expect(dialog).to_be_visible(); dialog.get_by_role('checkbox', name='스캔').click()
    dialog.get_by_role('button', name='조정: 종이.png').click(); result = dialog.locator('[data-scanned]'); expect(result).to_be_visible(timeout=20_000); page.wait_for_timeout(700); shot(page, 'scan')
    seen = page.evaluate(LOOK, result.get_attribute('src')); off = [math.hypot(*d) for d in seen['dots']]; assert max(off) < 0.025, (max(off), seen['dots']); assert min(seen['paper']) > 240, seen['paper']
    # a corner dragged away: it's another then; found again, it's as it was
    b = dialog.locator('[data-point="top 0"]').bounding_box(); x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2; page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 60, y + 60, steps=5); page.mouse.up(); page.wait_for_timeout(1500)
    worse = max(math.hypot(*d) for d in page.evaluate(LOOK, result.get_attribute('src'))['dots']); assert worse > 0.03, worse; dialog.get_by_role('button', name='다시 찾기').click(); page.wait_for_timeout(2000); assert max(math.hypot(*d) for d in page.evaluate(LOOK, result.get_attribute('src'))['dots']) < 0.025; dialog.get_by_role('button', name='적용').click()
    dialog.get_by_role('button', name='이미지 1개로 PDF 만들기').click(); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', '종이.pdf', timeout=20_000); made = PdfReader(io.BytesIO(ed.save())).pages[0]; ratio = float(made.mediabox.height / made.mediabox.width); assert len(made.images) == 1 and 1.2 < ratio < 1.6, ratio
