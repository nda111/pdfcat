"""What the editor's tests share: the built editor in Chromium, and what's done in it again and again. Each test starts with a browser of its own."""
import contextlib, functools, re, http.server, io, os, pathlib, shutil, sys, tempfile, threading, time
from playwright.sync_api import expect, sync_playwright
from pypdf import PdfWriter
from pypdf.annotations import Link
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, FloatObject, NameObject, NumberObject, TextStringObject

ROOT = pathlib.Path(__file__).resolve().parent.parent
shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def make_pdf(count, password=None):
    """Pages saying "Page-A", "Page-B"..., each with a bookmark and a form field; A links to D, C is on its side"""
    w = PdfWriter()
    fields = ArrayObject()
    for i in range(count):
        letter = chr(65 + i % 26)
        page = w.add_blank_page(300, 400)
        content = DecodedStreamObject()
        content.set_data(f'0.8 0.1 0.1 rg 30 330 60 40 re f BT 0 g /F1 48 Tf 40 200 Td (Page-{letter}) Tj ET'.encode())
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        page[NameObject('/Contents')] = w._add_object(content)
        field = w._add_object(DictionaryObject({
            NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Widget'), NameObject('/FT'): NameObject('/Tx'),
            NameObject('/T'): TextStringObject(f'field-{letter}'), NameObject('/V'): TextStringObject(f'value-{letter}'),
            NameObject('/Rect'): ArrayObject(map(FloatObject, (40, 40, 200, 60))), NameObject('/P'): page.indirect_reference}))
        page[NameObject('/Annots')] = ArrayObject([field])
        fields.append(field)
        w.add_outline_item(title=f'mark-{letter}', page_number=i)
    if count >= 4:
        w.add_annotation(0, Link(rect=(40, 100, 200, 120), target_page_index=3))
        w.add_annotation(1, Link(rect=(40, 100, 200, 120), url='https://example.com/a?b=c'))
        w.pages[2][NameObject('/Rotate')] = NumberObject(90)
    w.root_object[NameObject('/AcroForm')] = DictionaryObject({NameObject('/Fields'): fields})
    w.add_metadata({'/Title': 'A title'})
    if password is not None: w.encrypt(password, 'owner')
    out = io.BytesIO()
    w.write(out)
    return out.getvalue()


def file(name, data, mime='application/pdf'):
    return {'name': name, 'mimeType': mime, 'buffer': data}


def scans(pictures):
    """A PDF with a picture on each page"""
    objects = {1: b'<</Type/Catalog/Pages 2 0 R>>', 2: f'<</Type/Pages/Count {len(pictures)}/Kids[{" ".join(f"{3 + 4 * i} 0 R" for i in range(len(pictures)))}]>>'.encode()}
    for i, (jpeg, w, h) in enumerate(pictures):
        k, pw, ph = 3 + 4 * i, w * 72 / 150, h * 72 / 150; code = f'q {pw} 0 0 {ph} 0 0 cm /I Do Q'.encode()
        objects[k] = f'<</Type/Page/Parent 2 0 R/MediaBox[0 0 {pw} {ph}]/Resources<</XObject<</I {k + 1} 0 R>>>>/Contents {k + 2} 0 R/Annots[{k + 3} 0 R]>>'.encode()
        objects[k + 1] = f'<</Type/XObject/Subtype/Image/Width {w}/Height {h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length {len(jpeg)}>>stream\n'.encode() + jpeg + b'\nendstream'
        objects[k + 2] = f'<</Length {len(code)}>>stream\n'.encode() + code + b'\nendstream'
        objects[k + 3] = f'<</Type/Annot/Subtype/Link/Rect[{pw - 80} {ph / 2 - 10} {pw - 20} {ph / 2 + 10}]/Border[0 0 0]/A<</S/URI/URI(https://example.org/)>>>>'.encode()
    out, at = bytearray(b'%PDF-1.7\n'), {}
    for k, body in objects.items(): at[k] = len(out); out += f'{k} 0 obj\n'.encode() + body + b'\nendobj\n'
    start = len(out); out += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode() + b''.join(f'{at[k]:010} 00000 n \n'.encode() for k in sorted(at)) + f'trailer<</Size {len(objects) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF'.encode()
    return bytes(out)


# What text reading needs is asked about the first time: yes, unless the test itself is to answer (window.asksOcr)
SAY_YES = """try { if (!sessionStorage.getItem("offer")) localStorage.setItem("pdfcat:extension-asked", "1") } catch {} new MutationObserver(() => { if (window.asksOcr) return; const yes = [...document.querySelectorAll('[data-ocr-coming] button')].find((b) => b.textContent.startsWith('받기')); yes?.click() }).observe(document, { childList: true, subtree: true })"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    """As a static site is served: also from a place in a file on (Range); the text reader's files as slowly as `slow` says (seconds for each 256 KB)"""
    slow, asked = 0.0, []
    def log_message(self, *a): pass
    def do_GET(self):
        path, wanted = self.translate_path(self.path), self.headers.get('Range')
        if not path.endswith('.bin') or not os.path.isfile(path): return super().do_GET()
        data = open(path, 'rb').read(); start = int(wanted[6:].split('-')[0]) if wanted and wanted.startswith('bytes=') else 0; Quiet.asked.append((self.path.split('?')[0], start))
        self.send_response(206 if start else 200); self.send_header('Content-Type', 'application/octet-stream'); self.send_header('Content-Length', str(len(data) - start))
        if start: self.send_header('Content-Range', f'bytes {start}-{len(data) - 1}/{len(data)}')
        self.end_headers()
        try:
            for at in range(start, len(data), 262144): self.wfile.write(data[at:at + 262144]); self.wfile.flush(); time.sleep(Quiet.slow)
        except (BrokenPipeError, ConnectionResetError): pass


class Editor:
    def __init__(self, ctx, url):
        self.ctx, self.problems, self.letters = ctx, [], {}
        self.page = page = ctx.new_page()
        page.on('pageerror', lambda e: (self.problems.append(str(e)), print('page error:', str(e)[:600], flush=True)))
        page.on('console', lambda m: (self.problems.append(m.text), print(m.type, m.text[:600], flush=True)) if m.type in ('error', 'warning') else None)
        self.ocr_yes = page.locator('[data-ocr-coming]').get_by_role('button', name=re.compile('^받기'))
        page.goto(url)
        expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
        self.picker = page.locator('input[type=file]')
        self.tabs = page.get_by_role('complementary', name='문서', exact=True)
        self.chosen = page.locator('[aria-selected=true]:not([role=treeitem])')
        self.dialog, self.menu = page.get_by_role('dialog'), page.get_by_role('menu')
        self.area = page.locator('main [data-scroller]')
        self.size = page.get_by_role('group', name='화면에 보이는 페이지 크기'); self.number = self.size.get_by_role('textbox', name='배율')
        # the page view: its pages, its edge, what scrolls in it, its fit and zoom; and the page shown bigger under the pointer
        self.preview, self.edge = page.locator('[data-preview]'), page.get_by_role('separator', name='페이지 보기')
        self.panel = page.get_by_role('complementary', name='페이지 보기'); self.inside = self.panel.locator('[data-scroller]')
        self.fits, self.look = page.get_by_role('radiogroup', name='맞춤'), page.get_by_role('group', name='페이지 보기의 크기')
        self.floating, self.target = page.locator('[data-hover-preview]'), page.locator('[data-drop-target]')

    def use(self, names):
        """Those of these, by name, to be used without it"""
        return [getattr(self, n) for n in names.split()]

    def shot(self, pg, name):
        if shots:
            pg.wait_for_timeout(600)
            pg.screenshot(path=shots / f'{name}.png')
    def esc(self): self.page.keyboard.press('Escape')
    def only(self, n): self.esc(); self.option(n).click()
    def button(self, name): return self.page.get_by_role('button', name=name, exact=True)
    def option(self, n): return self.page.get_by_role('option', name=f'{n} 페이지', exact=True)
    def ids(self): return self.page.eval_on_selector_all('[data-page]', 'els => els.map(e => e.dataset.page)')
    def call(self, letters):
        """The pages there are now, for order()"""
        self.letters = dict(zip(self.ids(), letters))
    def order(self, *want):
        self.page.wait_for_timeout(400)  # (a deleted page shrinks away first)
        got = ''.join(self.letters[i] for i in self.ids())
        assert got == ''.join(want), got
    def save(self):
        with self.page.expect_download() as d: self.button('저장').click()
        return pathlib.Path(d.value.path()).read_bytes()
    def names(self): return self.page.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent)")
    def tab(self, name): return self.tabs.locator(f'[data-name]:has(.block:text-is("{name}"))')
    def chosen_numbers(self): return self.page.eval_on_selector_all('[data-page]', "els => els.flatMap((e, i) => e.ariaSelected === 'true' ? [i + 1] : [])")
    def drag_over(self, kind, mime): self.page.evaluate("""([kind, mime]) => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a', { type: mime })); window.dispatchEvent(new DragEvent(kind, { dataTransfer: d, bubbles: true, cancelable: true })) }""", [kind, mime])

    def edited(self):
        """Two documents open; of the one shown, D is deleted, E is second, A is on its side and C no longer. It's saved."""
        self.picker.set_input_files([file('b.pdf', make_pdf(2)), file('보고서.pdf', make_pdf(5))]); expect(self.page.get_by_role('option')).to_have_count(5); self.call('ABCDE')
        self.only(4); self.page.keyboard.press('Delete'); self.order(*'ABCE')
        self.only(4); self.page.keyboard.press('Alt+ArrowLeft'); self.page.keyboard.press('Alt+ArrowLeft'); self.order(*'AEBC')
        self.only(1); self.page.keyboard.press(']'); self.only(4); self.page.keyboard.press('['); self.esc()
        self.save(); expect(self.tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)


@contextlib.contextmanager
def editor(device=None, args=()):
    """Without trouble in its console, or the test fails. `device`: what the browser is as, instead of a computer's (its viewport, touch...); `args`: what it's started with"""
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        # under /pdfcat/, as on <user>.github.io
        shutil.copytree(ROOT / 'apps/web/dist', f'{tmp}/site/pdfcat')
        srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=f'{tmp}/site'))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        ctx = p.chromium.launch_persistent_context(
            # (its own language, whatever the shell's: the extension's pages and the fonts a canvas falls back on go by it)
            f'{tmp}/profile', channel='chromium', headless=True, locale='ko-KR', args=list(args), **(device or {'viewport': {'width': 1500, 'height': 800}}), permissions=['clipboard-read', 'clipboard-write'],
            env={**os.environ, 'LANG': 'en_US.UTF-8', 'LANGUAGE': '', 'LC_ALL': 'en_US.UTF-8'})
        # (the system's dialogs can't be driven: files come through an input, and saving downloads; the preview as wide as the checks count on)
        ctx.add_init_script(SAY_YES)
        ctx.add_init_script("delete window.showSaveFilePicker; delete window.showOpenFilePicker; try { localStorage['pdfcat:side:preview'] ??= '{\"width\":340,\"open\":true}' } catch {}")
        ed = Editor(ctx, f'http://localhost:{srv.server_port}/pdfcat/')
        yield ed
        ctx.close()
        assert not ed.problems, ed.problems
    print('all passed')
