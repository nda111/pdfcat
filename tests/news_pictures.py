"""Pictures for pdfcat 2.3.0's "What's new" (apps/web/public/news), of papers made up here (titles, people, numbers: none real). Nothing is asked
outside: the catalogs are stood in for, and so is bibcat, with the server and the hub that test_hub.py starts. Build first (npm run build), then:
uv run python tests/news_pictures.py <folder>. It leaves where, published and venue there as 800x500 webp; look at them, then put them in public/news."""
import functools, http.server, io, json, pathlib, re, sys, threading
from PIL import Image
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from playwright.sync_api import expect, sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)


def pdf(name, lines, info=None):
    w = PdfWriter(); pg = w.add_blank_page(612, 792); c = DecodedStreamObject(); c.set_data('\n'.join(f'BT /F1 {s} Tf {x} {y} Td ({t}) Tj ET' for s, t, x, y in lines).encode('latin-1'))
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Times-Roman')})
    pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})}); pg[NameObject('/Contents')] = w._add_object(c)
    if info: w.add_metadata(info)
    w.write(OUT / name); return OUT / name


def cut(page, box, name, pad=20):
    """What's in the box and a little around it, 16:10"""
    b = box.bounding_box(); w, h = b['width'] + 2 * pad, b['height'] + 2 * pad; w, h = max(w, h * 1.6), max(h, w / 1.6); seen = page.viewport_size
    x, y = (min(max(0, a + d / 2 - n / 2), m - n) for a, d, n, m in ((b['x'], b['width'], w, seen['width']), (b['y'], b['height'], h, seen['height'])))
    assert x >= 0 and y >= 0, (name, b, seen)
    im = Image.open(io.BytesIO(page.screenshot(clip={'x': x, 'y': y, 'width': w, 'height': h}))).convert('RGB').resize((800, 500), Image.LANCZOS); im.save(OUT / f'{name}.webp', quality=86, method=6)


# ---- the reference check
REFS = ['[1] M. Kestrel, T. Rowan, and Y. Seo. Listening to purrs in the wild. arXiv preprint arXiv:2699.00042, 2025.', '[2] I. Marrow and D. Kol. Counting whiskers at scale. In CVPR, 2024.', '[3] S. Park and O. Vale. Tails tell: reading posture in housecats. Journal of Feline Studies, 12(3), 2021.']
who = lambda *names: [{'given': g, 'family': f} for g, f in names]
WORKS = [{'DOI': '10.5555/purrs.42', 'title': ['Listening to Purrs in the Wild'], 'author': who(('Mira', 'Kestrel'), ('Tomas', 'Rowan'), ('Yuna', 'Seo')), 'issued': {'date-parts': [[2026]]}, 'container-title': ['Conference on Cat Audio (CatAudio)'], 'type': 'proceedings-article'},
         {'DOI': '10.5555/whiskers.7', 'title': ['Counting Whiskers at Scale'], 'author': who(('Ilse', 'Marrow'), ('Dev', 'Kol')), 'issued': {'date-parts': [[2024]]}, 'container-title': ['CVPR Workshops'], 'type': 'proceedings-article'},
         {'DOI': '10.5555/tails.3', 'title': ['Tails Tell: Reading Posture in Housecats'], 'author': who(('Sun-hee', 'Park'), ('Oren', 'Vale')), 'issued': {'date-parts': [[2021]]}, 'container-title': ['Journal of Feline Studies'], 'type': 'journal-article'}]
EARLY = {'data': {'attributes': {'doi': '10.48550/arxiv.2699.00042', 'titles': [{'title': 'Listening to Purrs in the Wild'}], 'publicationYear': 2025, 'publisher': 'arXiv', 'types': {'resourceTypeGeneral': 'Preprint'}, 'creators': [{'name': 'Kestrel, Mira'}, {'name': 'Rowan, Tomas'}, {'name': 'Seo, Yuna'}]}}}
def told(r):
    u = r.request.url; body = EARLY if 'datacite.org/dois/10' in u else {'message': {'items': WORKS}} if 'crossref' in u else {'data': []}
    r.fulfill(status=200, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps(body))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=str(ROOT / 'apps/web/dist'))); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', headless=True); ctx = b.new_context(locale='en-US', viewport={'width': 760, 'height': 900}, device_scale_factor=2, color_scheme='light')
    ctx.add_init_script("try { localStorage.setItem('pdfcat:extension-asked', '1') } catch {}"); ctx.route(re.compile(r'https://.*'), told)
    page = ctx.new_page(); page.goto(f'http://localhost:{srv.server_port}/'); page.locator('input[type=file]').first.set_input_files(pdf('refs.pdf', [(14, 'References', 60, 700)] + [(9, t, 60, 670 - 26 * i) for i, t in enumerate(REFS)]))
    page.locator('[data-page]').first.wait_for(); page.keyboard.press('r'); d = page.get_by_role('dialog').first; expect(d.locator('[data-ref]')).to_have_count(3)
    d.get_by_role('button', name=re.compile(r'\b3\b')).last.click(); expect(d.get_by_role('button', name=re.compile('report', re.I))).to_be_enabled(timeout=60_000); page.wait_for_timeout(800); page.mouse.move(1, 1)
    print([r.get_attribute('data-verdict-of') for r in d.locator('[data-verdict-of]').all()])
    cut(page, d.locator('[data-ref]', has_text='arXiv:2699.00042'), 'published', 12); cut(page, d.locator('[data-ref]', has_text='In CVPR'), 'venue', 12); b.close()

# ---- Add to bibcat: connected as test_hub.py does it (its own code, up to its first paper), then in English
head = (ROOT / 'tests/test_hub.py').read_text().split("        # a paper to bibcat: through the server")[0].replace('with editor() as ed:', "with editor({'viewport': {'width': 1280, 'height': 800}, 'device_scale_factor': 2, 'color_scheme': 'light'}) as ed:")
paper = pdf('Purr-3.pdf', [(20, 'Purr-3', 262, 690), (11, 'Mira Kestrel    Tomas Rowan    Yuna Seo', 190, 655)], {'/Title': 'Purr-3: telling a content purr from a hungry one', '/Author': 'Mira Kestrel; Tomas Rowan; Yuna Seo'})
tail = f'''
        page.context.unroute(NO_STORE); page.evaluate("localStorage.setItem('pdfcat:lang', 'en')"); page.reload(); expect(account).to_have_attribute('aria-label', 'boss', timeout=15_000)
        page.locator('input[type=file]').first.set_input_files({str(paper)!r}); expect(page.locator('[data-page]').first).to_be_visible(timeout=15_000)
        page.locator('[data-tab] [data-name]').first.click(button='right'); page.get_by_role('menuitem', name='Paper', exact=True).click(); page.get_by_role('menuitem', name='Add to bibcat').click()
        place = page.locator('[data-add-to]'); expect(place.locator('[data-to-row]')).to_have_count(4); expect(place.locator('[data-to-pdf]')).to_be_visible(); place.locator('[data-to-row=c-purr]').click(); page.mouse.move(1, 1); page.wait_for_timeout(900)
        cut(page, place, 'where'); ed.problems.clear()
finally:
    server.terminate(); server.wait(10); hub_srv.shutdown(); or_srv.shutdown()
'''
exec(compile(head + tail, 'where', 'exec'), {'__name__': 'where', 'cut': cut})
