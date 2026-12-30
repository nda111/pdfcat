"""Pictures for pdfcat 2.4.0's "What's new" (apps/web/public/news), of pages made up here (no real papers, people or photos): an image in
Markup with its colours being changed, text in several scripts kept in a saved PDF, as another program (poppler) shows it, a figure
taken out of a made-up paper (the images tool), and askcat's window pinned beside that paper in the viewer (on a server of its own, with a
stand-in for askcat that answers as askcat would, as tests/test_ask_panel.py does).
Build first (npm run build), then: uv run python tests/news_pictures.py <folder>. It leaves images, scripts, extract and ask there as
800x500 webp; look at them, then put them in public/news."""
import functools, hashlib, http.server, io, json, os, pathlib, socket, subprocess, sys, tempfile, threading, time
import httpx
from PIL import Image
from playwright.sync_api import expect
from pypdf import PdfWriter
from editor import editor, file, ROOT
OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)


def blank(w=400, h=300):
    d = PdfWriter(); d.add_blank_page(w, h); out = io.BytesIO(); d.write(out); return out.getvalue()


def cut(page, box, name, pad=20):
    """What's in the box and a little around it, 16:10"""
    b = box if isinstance(box, dict) else box.bounding_box(); w, h = b['width'] + 2 * pad, b['height'] + 2 * pad; w, h = max(w, h * 1.6), max(h, w / 1.6); seen = page.viewport_size
    x, y = (min(max(0, a + d / 2 - n / 2), m - n) for a, d, n, m in ((b['x'], b['width'], w, seen['width']), (b['y'], b['height'], h, seen['height'])))
    im = Image.open(io.BytesIO(page.screenshot(clip={'x': x, 'y': y, 'width': w, 'height': h}))).convert('RGB').resize((800, 500), Image.LANCZOS); im.save(OUT / f'{name}.webp', quality=86, method=6)


# (a made-up picture: a sunset over hills, drawn in the page)
MAKE = """async () => { const c = new OffscreenCanvas(480, 320), g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, 320)
  sky.addColorStop(0, '#2b4c8c'); sky.addColorStop(0.55, '#f08a4b'); sky.addColorStop(1, '#ffd27a'); g.fillStyle = sky; g.fillRect(0, 0, 480, 320)
  g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(300, 200, 46, 0, 7); g.fill()
  g.fillStyle = '#3f6b3a'; g.beginPath(); g.moveTo(0, 260); g.quadraticCurveTo(140, 170, 280, 250); g.quadraticCurveTo(390, 300, 480, 230); g.lineTo(480, 320); g.lineTo(0, 320); g.fill()
  g.fillStyle = '#28472a'; g.beginPath(); g.moveTo(0, 300); g.quadraticCurveTo(200, 240, 480, 300); g.lineTo(480, 320); g.lineTo(0, 320); g.fill()
  const f = new File([await c.convertToBlob({ type: 'image/png' })], 'hills.png', { type: 'image/png' }); window.showOpenFilePicker = async () => [{ getFile: async () => f }] }"""

def pdfstr(s: str) -> bytes:
    return s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)').encode('latin-1')


def figure() -> bytes:
    """A made-up figure (a JPEG): whisker length over 30 nights, two cats, as a plot drawn in pixels"""
    from PIL import ImageDraw
    im = Image.new('RGB', (1200, 720), (255, 255, 255)); g = ImageDraw.Draw(im)
    for i in range(6): y = 620 - i * 100; g.line([(110, y), (1150, y)], fill=(228, 228, 232), width=2)
    g.line([(110, 40), (110, 620), (1150, 620)], fill=(60, 60, 60), width=4)
    import math
    for colour, base, wob in (((211, 21, 16), 300, 1.0), ((29, 95, 191), 230, 0.6)):
        pts = [(110 + n * 34, 620 - (base * (1 - math.exp(-n / 9)) + 18 * wob * math.sin(n * 1.3))) for n in range(31)]
        g.line(pts, fill=colour, width=7, joint='curve')
        for x, y in pts[::3]: g.ellipse([x - 11, y - 11, x + 11, y + 11], fill=colour)
    for i in range(30): g.rectangle([116 + i * 34, 620 - (40 + 25 * (i % 5)), 140 + i * 34, 620], fill=(246, 200, 95))
    o = io.BytesIO(); im.save(o, 'JPEG', quality=92); return o.getvalue()


PAPER = [
    [('B', 17, 'Whiskers at Night: How Cats Grow While We Sleep'), ('R', 11, 'A. Tabby and B. Calico  -  Institute of Imaginary Cats'), ('', 6, ''),
     ('B', 11, 'Abstract'), ('R', 10, 'We follow the whiskers of two made-up cats over thirty nights and find that they grow'),
     ('R', 10, 'mostly in the dark, between two and four in the morning. Growth slows after the second'), ('R', 10, 'week and stops when the cat is fed late. All the data here are invented.'),
     ('FIG', 0, ''), ('R', 9, 'Figure 1: Whisker length over 30 nights for two cats (lines) and hours of darkness (bars).'), ('', 6, ''),
     ('B', 11, '1  Introduction'), ('R', 10, 'Whiskers are a cat\'s finest instrument, yet little is known of when they grow. We ask'),
     ('R', 10, 'whether growth follows the night, and whether a late meal changes it.')],
    [('B', 11, '2  Method'), ('R', 10, 'Each night at midnight, two and four, a sleepy observer measured the longest whisker of'),
     ('R', 10, 'each cat with a soft ruler. Meals were given at six, or late at eleven, on alternate weeks.'), ('', 6, ''),
     ('B', 11, '3  Results'), ('R', 10, 'Whiskers grew 0.4 mm a night in the first week and 0.1 mm by the fourth (Figure 1). Most'),
     ('R', 10, 'growth fell between two and four in the morning. After a late meal, growth stopped for a night.')],
    [('B', 11, '4  Limitations'), ('R', 10, 'Two cats are few, the observer was often asleep, and the cats are not real.'), ('', 6, ''),
     ('B', 11, '5  Conclusion'), ('R', 10, 'Cats grow their whiskers at night, and an early dinner helps. We suggest bedtime at ten.')]]


def paper() -> bytes:
    """A made-up paper of three pages (title, abstract, a figure on the first; sections after), Helvetica, an outline-free PDF"""
    pic = figure(); objs = {1: b'<</Type/Catalog/Pages 2 0 R>>', 2: f'<</Type/Pages/Count {len(PAPER)}/Kids[{" ".join(f"{3 + i} 0 R" for i in range(len(PAPER)))}]>>'.encode(),
                            10: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>', 11: b'<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>',
                            12: f'<</Type/XObject/Subtype/Image/Width 1200/Height 720/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length {len(pic)}>>stream\n'.encode() + pic + b'\nendstream'}
    for i, lines in enumerate(PAPER):
        y, body = 770, b''
        for kind, size, words in lines:
            if kind == 'FIG':
                body += b'q 400 0 0 240 97.5 ' + f'{y - 250}'.encode() + b' cm /I Do Q '; y -= 266; continue
            if kind:
                body += b'BT /' + (b'F2' if kind == 'B' else b'F1') + f' {size} Tf 72 {y} Td ('.encode() + pdfstr(words) + b') Tj ET '
            y -= size + (9 if kind == 'B' else 5)
        objs[3 + i] = f'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 10 0 R/F2 11 0 R>>/XObject<</I 12 0 R>>>>/Contents {6 + i} 0 R>>'.encode()
        objs[6 + i] = f'<</Length {len(body)}>>stream\n'.encode() + body + b'\nendstream'
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k in sorted(objs): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + objs[k] + b'\nendobj\n'
    n = max(objs) + 1; start = len(out)
    out += f'xref\n0 {n}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() if k in at else b'0000000000 65535 f \n' for k in range(1, n))
    out += f'trailer<</Size {n}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n'.encode(); return bytes(out)


def side_by_side(left, right, name, gap=60):
    """Two parts of the screen beside each other on a light grey, 16:10, 800x500"""
    W = left.width + right.width + 3 * gap; H = max(left.height, right.height) + 2 * gap; W, H = max(W, round(H * 1.6)), max(H, round(W / 1.6))
    back = Image.new('RGB', (W, H), (242, 240, 236)); x = (W - left.width - right.width - gap) // 2
    back.paste(left, (x, (H - left.height) // 2)); back.paste(right, (x + left.width + gap, (H - right.height) // 2))
    back.resize((800, 500), Image.LANCZOS).save(OUT / f'{name}.webp', quality=86, method=6)


LINES = ['Hello, world', '안녕하세요', 'こんにちは世界', '你好，世界', 'مرحبا بالعالم', 'नमस्ते दुनिया', 'Done ✓  ★  🐱 🎉']

with editor({'viewport': {'width': 1280, 'height': 800}, 'device_scale_factor': 2, 'color_scheme': 'light'}) as ed:
    page, picker = ed.use('page picker')
    page.evaluate("localStorage.setItem('pdfcat:lang', 'en')"); page.reload(); page.wait_for_timeout(800)

    # ---- an image in Markup, its colours being changed
    picker.set_input_files([file('Hills.pdf', blank())]); page.wait_for_timeout(900)
    first = page.locator('[data-preview]').first; bar = page.locator('[data-markup-bar]')
    page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(500); page.evaluate(MAKE)
    bar.get_by_role('radio', name='Image').click(); expect(first.locator('[data-markup=picture]')).to_have_count(1); page.wait_for_timeout(400)
    edits = bar.locator('[data-picture-edit]'); edits.get_by_role('button', name='Adjust colours').click(); panel = page.locator('[data-adjust-panel]'); expect(panel).to_be_visible()
    for key, value in (('brightness', '12'), ('contrast', '25'), ('hue', '-20')):
        field = panel.locator(f'[data-adjust={key}] input:not([type=range])').first; field.fill(value); field.press('Enter'); page.wait_for_timeout(200)
    curve = panel.locator('[data-tone-curve]'); c = curve.bounding_box()
    page.mouse.move(c['x'] + c['width'] * 0.3, c['y'] + c['height'] * 0.7); page.mouse.down(); page.mouse.move(c['x'] + c['width'] * 0.3, c['y'] + c['height'] * 0.6, steps=4); page.mouse.up()
    page.mouse.move(1, 1); page.wait_for_timeout(900)
    # (the page, as the list of pages shows it changed, beside the panel, which covers it where it's marked up)
    shown = lambda el: Image.open(io.BytesIO(page.screenshot(clip=el.bounding_box()))).convert('RGB')
    side_by_side(shown(page.locator('[data-page]').first), shown(panel), 'images')
    ed.esc(); ed.esc(); ed.esc()

    # ---- text in several scripts, saved, as another program shows it
    picker.set_input_files([file('Hello.pdf', blank(400, 250))]); page.wait_for_timeout(900)
    first = page.locator('[data-preview]').first; page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(500)
    s = first.locator('[data-whole]').bounding_box(); pt = s['width'] / 400
    for i, text in enumerate(LINES):
        page.keyboard.press('t'); page.wait_for_timeout(300); s = first.locator('[data-whole]').bounding_box()
        page.mouse.click(s['x'] + 30 * pt, s['y'] + (22 + 31 * i) * pt); expect(page.locator('[data-writer] textarea')).to_be_visible()
        page.keyboard.insert_text(text); page.keyboard.press('Control+Enter'); expect(first.locator('[data-markup=text]')).to_have_count(i + 1)
    with page.expect_download() as d: page.get_by_role('button', name='Save', exact=True).click()
    made = pathlib.Path(d.value.path()).read_bytes()
    with tempfile.TemporaryDirectory() as tmp:
        pdf = pathlib.Path(tmp) / 'made.pdf'; pdf.write_bytes(made)
        subprocess.run(['pdftoppm', '-r', '200', '-png', '-singlefile', str(pdf), str(pathlib.Path(tmp) / 'p')], check=True)
        shown = Image.open(pathlib.Path(tmp) / 'p.png').convert('RGB')
    # (the page as poppler draws it, on a light grey, 16:10)
    w, h = shown.size; W = max(w + 80, round((h + 80) * 1.6)); H = round(W / 1.6); back = Image.new('RGB', (W, H), (242, 240, 236)); back.paste(shown, ((W - w) // 2, (H - h) // 2))
    back.resize((800, 500), Image.LANCZOS).save(OUT / 'scripts.webp', quality=86, method=6)

    # ---- a figure taken out of a made-up paper: pointed at (framed) on the page, and shown on its own
    ed.esc(); ed.esc(); ed.esc(); picker.set_input_files([file('Whiskers at Night.pdf', paper())]); expect(page.locator('[data-page]')).to_have_count(3); page.wait_for_timeout(900)
    page.locator('[data-preview]').first.click(); page.keyboard.press('x'); expect(page.locator('[data-images-bar]')).to_be_visible()
    fig = page.locator('[data-figures]').first.locator('[data-figure]'); expect(fig).to_have_count(1)
    fig.scroll_into_view_if_needed(); fig.hover(); page.wait_for_timeout(700)
    # (the page around the figure, its title above, as the page view draws it)
    f = fig.bounding_box(); seen = page.viewport_size
    x0, x1 = max(f['x'] - f['width'] * 0.2, 0), min(f['x'] + f['width'] * 1.2, seen['width']); y0, y1 = max(f['y'] - f['height'] * 0.75, 0), min(f['y'] + f['height'] * 1.2, seen['height'])
    left = Image.open(io.BytesIO(page.screenshot(clip={'x': x0, 'y': y0, 'width': x1 - x0, 'height': y1 - y0}))).convert('RGB')
    fig.click(); d = page.locator('[data-figure-dialog]'); expect(d.locator('img')).to_be_visible(); page.mouse.move(1, 1); page.wait_for_timeout(700)
    right = Image.open(io.BytesIO(page.screenshot(clip=d.bounding_box()))).convert('RGB')
    k = right.height / left.height; left = left.resize((round(left.width * k), round(left.height * k)), Image.LANCZOS)
    side_by_side(left, right, 'extract')
    page.keyboard.press('Escape'); page.wait_for_timeout(300)


# ---- askcat's window, pinned beside the made-up paper in the viewer: a server of its own (pdfcat's plugin, and askcat's stand-in), through corecat's test hub
def free():
    with socket.socket() as so:
        so.bind(('127.0.0.1', 0)); return so.getsockname()[1]
SERVER, HUB_PORT = free(), free()
SRV, HUB, PASSWORD = f'http://127.0.0.1:{SERVER}', f'http://hub.csw.localhost:{HUB_PORT}', 'correct horse'
ANSWER = ("It's a made-up study of **when cats’ whiskers grow**. Over thirty nights, two cats’ whiskers grew mostly between two and four "
          "in the morning (p. 2), fast in the first week and slower by the fourth (Figure 1, p. 1). A late meal stopped growth for a night (p. 2).\n\n"
          "- **Method**: the longest whisker measured at midnight, two and four, with meals early or late on alternate weeks (p. 2).\n"
          "- **Limits**: only two cats, a sleepy observer, and invented data (p. 3).")
hub_out = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-hub-'))
subprocess.run(['node', 'node_modules/@corecat/client/test-hub/build.mjs', '--app', 'pdfcat', '--out', str(hub_out)], cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
               env={**os.environ, 'PATH': f"{ROOT / '.venv/bin'}:{os.environ['PATH']}"})
(hub_out / '_corecat').mkdir(); (hub_out / '_corecat/site.json').write_text('{}')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
hub_srv = http.server.ThreadingHTTPServer(('127.0.0.1', HUB_PORT), functools.partial(Quiet, directory=str(hub_out)))
threading.Thread(target=hub_srv.serve_forever, daemon=True).start()
data = tempfile.mkdtemp(prefix='pdfcat-srv-')
SERVE = f"""
from corecat import App, config as C
from corecat.server import create_app
import pdfcat_server.plugin as pdfcat
import uvicorn
askcat = App(name='askcat', version='1.0.0', provides=['ask'])
class StandIn:
    def ready(self, user): return {{'ready': True, 'model': ''}}  # (no model's name in the picture)
    def picture(self, user, app, data, type): return {{'file': 'p'}}
    def start(self, asking):
        if asking.lent is not None: asking.lent.close()
        return {{'run': 'r1', 'chat': asking.chat or 'c1'}}
    def state(self, user, app, run, after, tafter): return {{'at': after, 'text': {ANSWER!r}[after:], 'done': True}}
    def stop(self, user, app, run): pass
    def approve(self, user, app, run, card, say, words): pass
@askcat.provide('ask')
def provide(core): return StandIn()
cfg = C.load({data!r}, port={SERVER}, hub_origins={HUB!r})
uvicorn.run(create_app(cfg, apps=[pdfcat.app, askcat]), host='127.0.0.1', port={SERVER}, log_level='warning')
"""
server = subprocess.Popen([str(ROOT / '.venv/bin/python'), '-c', SERVE], cwd=str(ROOT), env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', 'CORECAT_NO_DIALOG': '1'})
try:
    for _ in range(150):
        try:
            if httpx.get(f'{SRV}/api/core/hello').status_code == 200: break
        except httpx.HTTPError: pass
        time.sleep(0.2)
    httpx.post(f'{SRV}/api/core/setup', json={'username': 'cat', 'password': PASSWORD}).raise_for_status()
    me = httpx.Client(base_url=SRV); me.post('/api/core/login', json={'username': 'cat', 'password': PASSWORD}).raise_for_status()
    home = next(x['root']['id'] for x in me.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    pdf = paper(); h = hashlib.sha256(pdf).hexdigest(); name = 'Whiskers at Night.pdf'
    u = me.post('/api/pdfcat/store/uploads', json={'parent': home, 'name': name, 'size': len(pdf), 'type': 'application/pdf', 'blocks': [[h, len(pdf)]], 'sha256': h}).json()
    for blk in u['missing']: me.put(f"/api/pdfcat/store/uploads/{u['upload']}/blocks/{blk}", content=pdf).raise_for_status()
    me.post(f"/api/pdfcat/store/uploads/{u['upload']}/done", json={}).raise_for_status()
    node = next(n['id'] for n in me.get(f'/api/pdfcat/store?folder={home}').json()['nodes'] if n['name'] == name)
    with editor({'viewport': {'width': 1400, 'height': 700}, 'device_scale_factor': 2, 'color_scheme': 'light'}) as ed:
        page, ctx = ed.use('page ctx'); start = page.url
        ctx.add_init_script(f"localStorage.setItem('pdfcat:hub', {json.dumps(HUB)}); localStorage.setItem('pdfcat:lang', 'en')"); page.reload()
        account = page.locator('#btn-account'); expect(account).to_have_text('Account', timeout=15_000)
        account.click(); page.click('#account-connect'); page.wait_for_url(lambda u: u.startswith(f'{HUB}/connect/')); page.wait_for_load_state('load')
        page.fill('#server', SRV); page.click('button')
        page.wait_for_url(lambda u: u.startswith(f'{SRV}/login')); page.wait_for_selector('#username', state='visible')
        page.fill('#username', 'cat'); page.fill('#password', PASSWORD); page.keyboard.press('Enter')
        page.wait_for_url(lambda u: u.startswith(f'{SRV}/connect?')); page.wait_for_selector('#go', state='visible'); page.click('#go')
        page.wait_for_url(lambda u: u.startswith(start.split('#')[0]), timeout=15_000); expect(account).to_have_attribute('aria-label', 'cat', timeout=15_000)
        page.click('#shelf-empty'); drive = page.locator('#drive'); expect(drive).to_be_visible()
        drive.get_by_text(name).dblclick(); expect(drive).to_have_count(0); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000); page.wait_for_timeout(1000)
        with page.expect_popup(timeout=30_000) as pop: page.get_by_role('button', name='Open in viewer (new tab)').click()
        v = pop.value; v.wait_for_load_state('load'); expect(v.locator('[data-page]').first).to_be_visible(timeout=20_000)
        v.get_by_role('radio', name='Fit to width').click(); v.wait_for_timeout(500)
        v.get_by_role('button', name='askcat panel').click(); box = v.locator('[data-command-box]'); expect(box).to_be_visible(timeout=15_000)
        box.locator('[data-command-field]').fill('What is this paper about?'); v.keyboard.press('Enter')
        expect(box.locator('[data-command-answer] strong').first).to_have_text('when cats’ whiskers grow', timeout=15_000)
        # (the window runs the screen's height, its field at the bottom: the screen made as low as a 16:10 picture of it, whole)
        v.set_viewport_size({'width': v.viewport_size['width'], 'height': 560}); v.wait_for_timeout(800)
        pb = box.bounding_box(); v.mouse.move(pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] * 0.5); v.wait_for_timeout(1500)
        # (from the window's right, 16:10 of the whole height: the page beside it, the sidebar and the sections left out)
        ch = v.viewport_size['height']; cw = ch * 1.6; x1 = min(v.viewport_size['width'], pb['x'] + pb['width'] + 12); x0 = max(0, x1 - cw)
        im = Image.open(io.BytesIO(v.screenshot(clip={'x': x0, 'y': 0, 'width': x1 - x0, 'height': ch}))).convert('RGB')
        im.resize((800, 500), Image.LANCZOS).save(OUT / 'ask.webp', quality=86, method=6)
        ed.problems[:] = [m for m in ed.problems if not m.startswith('Failed to load resource: the server responded with a status of 404')]  # (as test_ask_panel: the test hub's missing files)
finally:
    server.terminate(); server.wait(10); hub_srv.shutdown()
print('made', sorted(p.name for p in OUT.glob('*.webp')))
