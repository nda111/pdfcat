"""Makes the icons from raw/ (temporary ones, till there's a logo): the cat in the theme's red for toolbars and tabs, and for
the store and the list of extensions the same on a sheet of paper. Run after changing raw/: uv run python apps/assets/icons/make.py"""
import pathlib, re
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
EXTENSION = HERE.parents[1] / 'extension/public/icon'
APP = HERE.parents[1] / 'web/public/icons'  # (the installed app's)
RED = '#d31510'  # (--primary in @corecat/ui's themes/pdfcat.css)


def cat(size, color=RED): return (HERE / f'raw/PDFCat-{size}.svg').read_text().replace('#000', color)


# A square sheet with round corners, its top left one folded over; the cat in the middle, clear of the fold
shapes = re.sub(r'^<svg[^>]*>|</svg>\s*$', '', cat(128).strip())
SHEET = f'''<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <path d="M36 8h68a16 16 0 0 1 16 16v80a16 16 0 0 1-16 16H24a16 16 0 0 1-16-16V36z" fill="#fff" stroke="{RED}" stroke-width="7.5" stroke-linejoin="round"/>
  <path d="M36 8v20a8 8 0 0 1-8 8H8z" fill="#f7bdb9" stroke="{RED}" stroke-width="7.5" stroke-linejoin="round"/>
  <svg x="27" y="32" width="80" height="80" viewBox="0 0 1254 1254">{shapes}</svg>
</svg>
'''

made = {f'cat-{n}': cat(n) for n in (16, 24, 32, 48)} | {'logo': cat(24, 'currentColor'), 'sheet-128': SHEET}
for name, svg in made.items(): (HERE / f'{name}.svg').write_text(svg)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    for name, size in [*((f'cat-{n}', n) for n in (16, 24, 32, 48)), ('sheet-128', 48), ('sheet-128', 128)]:
        page.set_viewport_size({'width': size, 'height': size})
        page.set_content(f'<body style="margin:0">{re.sub("width=.[0-9]+. height=.[0-9]+.", f"width={chr(34)}{size}{chr(34)} height={chr(34)}{size}{chr(34)}", made[name], count=1)}')
        page.screenshot(path=EXTENSION / f'{name.split("-")[0]}-{size}.png', omit_background=True)
    # the installed app's: the cat by itself (a phone shows it on the app's colour as it starts, where a sheet would be a square box on
    # it); and one the system cuts to a shape of its own, so with that colour all around (background_color in app.webmanifest: white, as the screen it starts on)
    APP.mkdir(exist_ok=True)
    # (the cat's own bounds, made square, as bibcat's make.py does: so the CSW Studio family's apps start with their pictures the same size)
    page.set_content(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254"><g id="all">{shapes}</g></svg>')
    b = page.evaluate("(() => { const r = document.getElementById('all').getBBox(); return [r.x, r.y, r.width, r.height] })()")
    side = max(b[2], b[3]) * 1.02
    box = f'{b[0] + b[2] / 2 - side / 2:.1f} {b[1] + b[3] / 2 - side / 2:.1f} {side:.1f} {side:.1f}'
    alone = f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><svg x="6" y="6" width="116" height="116" viewBox="{box}">{shapes}</svg></svg>'
    maskable = f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" fill="#fff"/><svg x="24" y="24" width="80" height="80" viewBox="{box}">{shapes}</svg></svg>'
    for name, svg, size in (('app-192', alone, 192), ('app-512', alone, 512), ('app-maskable-512', maskable, 512)):
        page.set_viewport_size({'width': size, 'height': size})
        page.set_content(f'<body style="margin:0">{svg.replace("width=%s128%s height=%s128%s" % ((chr(34),) * 4), f"width={chr(34)}{size}{chr(34)} height={chr(34)}{size}{chr(34)}", 1)}')
        page.screenshot(path=APP / f'{name}.png', omit_background=True)
    browser.close()
