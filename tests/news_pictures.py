"""Pictures for pdfcat 2.2.0's "What's new" (apps/web/public/news), of a paper made up here (its title, people, numbers: none real), and
bibcat's related works answered by a made-up OpenAlex: nothing is asked outside. Needs pdfcat built, and bibcat built beside it
(../bibcat/apps/web/dist). Run: uv run python tests/news_pictures.py <folder>; then crop each to 16:10 and make it an 800x500 webp
(number: the page's menu, title: Cite as BibTeX, related: bibcat's window)."""
import functools, http.server, io, json, pathlib, re, sys, threading, urllib.parse
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; BIB = ROOT.parent / 'bibcat/apps/web/dist'; OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
ID, DOI = '2699.00042', '10.5555/purr.3'
def paper(info):
    w = PdfWriter(); pg = w.add_blank_page(612, 792)
    lines = [(20, 0, 'Purr-3', 262, 690), (11, 0, 'Mira Kestrel    Tomas Rowan    Yuna Seo', 190, 655), (10, 0, 'Institute of Imaginary Cats', 245, 640),
             (11, 0, 'Abstract', 284, 600)] + [(9.5, 0, t, 110, 580 - 13 * i) for i, t in enumerate([
             'We present Purr-3, a model that learns to tell a content purr from a hungry one', 'from a few seconds of sound. Trained on recordings made up for this example, it',
             'matches a cat owner\'s judgement four times in five, and runs on a phone.', '', '1  Introduction', '',
             'A cat says much and explains little. Earlier work counted whiskers [1] or read tails', '[2]; we listen instead, and ask what the purr is for.'])] + [(18, 90, f'arXiv:{ID}v1  [cs.SD]  1 Dec 2026', 40, 230)]
    c = DecodedStreamObject(); c.set_data('\n'.join(f"BT /F1 {s} Tf {'0 1 -1 0' if r else '1 0 0 1'} {x} {y} Tm ({t}) Tj ET" for s, r, t, x, y in lines if t).encode('latin-1'))
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Times-Roman')})
    pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})}); pg[NameObject('/Contents')] = w._add_object(c)
    w.add_metadata(info); o = io.BytesIO(); w.write(o); return o.getvalue()
PDF = paper({'/Title': 'Purr-3', '/Author': 'Mira Kestrel; Tomas Rowan; Yuna Seo', '/DOI': f'https://doi.org/{DOI}', '/arXivID': f'https://arxiv.org/abs/{ID}v1'})
(OUT / 'purr-3.pdf').write_bytes(PDF)

# a made-up OpenAlex
W = lambda n, title, year, cited, who, where='Journal of Feline Studies', refs=(): {'id': f'https://openalex.org/W{n}', 'doi': f'https://doi.org/10.5555/made.{n}', 'display_name': title, 'publication_year': year, 'type': 'article', 'cited_by_count': cited,
    'primary_location': {'landing_page_url': None, 'source': {'display_name': where, 'type': 'journal'}}, 'authorships': [{'author': {'display_name': a}} for a in who],
    'topics': [{'id': 'https://openalex.org/T1', 'display_name': 'Animal sounds', 'field': {'display_name': 'Computer Science'}}], 'keywords': [], 'referenced_works': [f'https://openalex.org/W{r}' for r in refs]}
ME = W(1, 'Purr-3', 2026, 41, ('Mira Kestrel', 'Tomas Rowan', 'Yuna Seo'), 'arXiv', refs=range(10, 18)); ME['doi'] = f'https://doi.org/{DOI}'
CITES = [W(10 + k, t, y, c, who, wh) for k, (t, y, c, who, wh) in enumerate([
    ('Counting Whiskers at Scale', 2019, 812, ('Ilse Marrow', 'Dev Anand Kol'), 'Proceedings of the Cat Vision Conference'), ('Tails Tell: Reading Posture in Housecats', 2021, 534, ('Sun-hee Park', 'Oren Vale'), 'Journal of Feline Studies'),
    ('Meow or Mew? A Large Corpus of Small Voices', 2022, 401, ('Lio Brand', 'Ama Osei', 'Kit Hart'), 'Transactions on Animal Audio'), ('Learning From Few Purrs', 2024, 233, ('Mira Kestrel', 'Jon Pell'), 'Neural Pet Workshop'),
    ('The Sound of Content', 2018, 190, ('Pia Lund',), 'Journal of Feline Studies'), ('Night Calls and What They Mean', 2020, 122, ('Rafe Oduya', 'Nell Crane'), 'Animal Behaviour Letters'),
    ('A Phone in Every Paw', 2023, 87, ('Theo Grant',), 'Mobile Systems for Pets'), ('Why Cats Ignore Us: A Review', 2017, 64, ('Gwen Arlo', 'Sami Toivo'), 'Annual Review of Imaginary Science')])]
CITED = [W(40 + k, t, y, c, who, wh) for k, (t, y, c, who, wh) in enumerate([('Purring Across Breeds', 2027, 12, ('Ada Wren',), 'Journal of Feline Studies'), ('Purr-3 on a Watch', 2027, 9, ('Leo Marsh', 'Ida Fenn'), 'Mobile Systems for Pets'), ('Listening to Shelters', 2027, 5, ('Noor Haddad',), 'Animal Welfare Computing')])]
BY = {w['id'].split('/')[-1]: w for w in [ME, *CITES, *CITED]}
def openalex(route):
    u = urllib.parse.urlsplit(route.request.url); q = dict(urllib.parse.parse_qsl(u.query)); give = lambda b, s=200: route.fulfill(status=s, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps(b))
    if 'filter' not in q:
        doi = urllib.parse.unquote(u.path).split('doi:')[-1].lower(); it = next((w for w in BY.values() if (w['doi'] or '').lower().endswith('/' + doi)), None); return give(it or {'error': 'none'}, 200 if it else 404)
    kind, what = q['filter'].split(':', 1)
    if kind == 'openalex': found = [BY[x] for x in what.split('|') if x in BY]
    elif kind == 'cites': found = CITED if 'W1' in what else []
    elif kind == 'cited_by': found = CITES if 'W1' in what else []
    else: found = []
    found = sorted(found, key=lambda w: -w['cited_by_count']); give({'meta': {'count': len(found)}, 'results': found[:int(q.get('per-page', 25))]})
def bib(route):
    p = route.request.url.split('bibcat.ghyeok.com', 1)[1].split('#')[0].split('?')[0].lstrip('/') or 'index.html'; f = BIB / p
    if not f.is_file(): f = BIB / 'index.html'
    import mimetypes; route.fulfill(status=200, body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('localhost', 0), functools.partial(Quiet, directory=str(ROOT / 'apps/web/dist'))); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(channel='chromium', headless=True)
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800}, device_scale_factor=2, color_scheme='light')
    ctx.add_init_script("try { localStorage.setItem('pdfcat:extension-asked', '1') } catch {}"); ctx.add_init_script('delete window.showSaveFilePicker; delete window.showOpenFilePicker')
    outside = []
    ctx.route(re.compile(r'https://.*'), lambda r: (outside.append(r.request.url), r.abort()))
    ctx.route(re.compile(r'https://api\.openalex\.org/.*'), openalex); ctx.route('https://bibcat.ghyeok.com/**', bib)
    ctx.route(re.compile(r'https://api\.(crossref|datacite|semanticscholar)\.org/.*'), lambda r: r.fulfill(status=404, headers={'access-control-allow-origin': '*'}, body='{}'))
    page = ctx.new_page(); page.goto(f'http://localhost:{srv.server_port}/'); page.wait_for_timeout(1500)
    page.locator('input[type=file]').first.set_input_files(str(OUT / 'purr-3.pdf')); page.locator('[data-page]').first.wait_for(); page.wait_for_timeout(1500)
    # the page's menu: Add to bibcat, Related works
    pg = page.locator('[data-page]').first; box = pg.bounding_box(); page.mouse.click(box['x'] + box['width'] * .55, box['y'] + box['height'] * .35, button='right'); page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / 'menu.png')); page.keyboard.press('Escape'); page.wait_for_timeout(400)
    # BibTeX: its own title, not the stamp
    page.keyboard.press('Shift+R'); page.wait_for_timeout(1200); page.screenshot(path=str(OUT / 'bibtex.png')); page.keyboard.press('Escape'); page.wait_for_timeout(500)
    # Related works, in bibcat
    page.mouse.click(box['x'] + box['width'] * .55, box['y'] + box['height'] * .35, button='right'); page.wait_for_timeout(500)
    page.get_by_role('menuitem', name='Paper', exact=True).click()
    with page.expect_popup() as pop: page.get_by_role('menuitem', name='Related works').click()
    r = pop.value; r.set_viewport_size({'width': 1280, 'height': 800}); r.locator('[data-related]').wait_for(timeout=30000); r.wait_for_timeout(5000); r.screenshot(path=str(OUT / 'related.png'))
    print('outside:', sorted({u.split('?')[0] for u in outside})[:10])
