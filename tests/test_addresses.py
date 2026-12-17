"""What comes in a file from someone else can't run in pdfcat, nor open anything but a site (http, https) or a mail: the links of a PDF
(javascript:, data: and others, with capitals, spaces, line breaks), its outline, its form's buttons and its own JavaScript; addresses
written in its text; names and titles with markup; and an HTML or Markdown file made into a PDF, which calls nowhere either.
Run: uv run python tests/test_addresses.py"""
import html, io, json, pathlib, re, urllib.parse, zipfile
from editor import ROOT, DecodedStreamObject, DictionaryObject, NameObject, PdfWriter, TextStringObject, editor, expect, file
from pypdf import PdfReader
from pypdf.generic import ArrayObject, ByteStringObject, FloatObject

N, RUN = NameObject, 'window.ran=(window.ran||0)+1'
BAD = [f'javascript:{RUN}', f'JaVaScRiPt:{RUN}', f'  javascript:{RUN}', f'java\nscript:{RUN}', f'java\tscript:{RUN}', f'\x01javascript:{RUN}', f'javascript://example.com/%0a{RUN}',
       f'data:text/html,<script>{RUN}</script>', f'DATA:text/html,<script>{RUN}</script>', f'vbscript:{RUN}', 'blob:https://example.com/1', 'file:///etc/passwd', 'chrome://settings',
       'ftp://example.com/a', 'tel:+8210', 'ms-word:ofe|u|https://example.com/a.docx', 'view-source:https://example.com', 'intent://example.com#Intent;end', '//example.com/a', 'filesystem:https://example.com/a']
GOOD = ['https://example.com/ok', 'HTTP://example.com/OK', 'mailto:someone@example.com']
MARKUP = f'<img src=x onerror={RUN}>'


def action(kind, **more): return DictionaryObject({N('/S'): N(kind), **{N('/' + k): v for k, v in more.items()}})


def trap():
    """One page with all of it"""
    w = PdfWriter(); page = w.add_blank_page(400, 800); annots = ArrayObject()
    def put(i, act, **more):
        annots.append(w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Link'), N('/Rect'): ArrayObject(map(FloatObject, (20 + 180 * (i % 2), 760 - 24 * (i // 2), 180 + 180 * (i % 2), 776 - 24 * (i // 2)))), N('/A'): act, **{N('/' + k): v for k, v in more.items()}})))
    for i, address in enumerate(BAD + GOOD): put(i, action('/URI', URI=ByteStringObject(address.encode())))
    put(40, action('/JavaScript', JS=TextStringObject(f"app.launchURL('javascript:{RUN}')")))
    put(41, action('/JavaScript', JS=TextStringObject(f"window.open('javascript:{RUN}')")))
    put(42, action('/Launch', F=TextStringObject(f'javascript:{RUN}')))
    put(43, action('/GoToR', F=TextStringObject(f'javascript:{RUN}'), D=ArrayObject([FloatObject(0), N('/Fit')])))
    button = w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Widget'), N('/FT'): N('/Btn'), N('/Ff'): FloatObject(65536), N('/T'): TextStringObject(MARKUP), N('/P'): page.indirect_reference,
        N('/Rect'): ArrayObject(map(FloatObject, (20, 40, 120, 60))), N('/A'): action('/SubmitForm', F=TextStringObject(f'javascript:{RUN}')), N('/AA'): DictionaryObject({N('/E'): action('/JavaScript', JS=TextStringObject(RUN))})}))
    annots.append(button); page[N('/Annots')] = annots
    code = DecodedStreamObject(); code.set_data(f'BT /F1 8 Tf 20 120 Td (see javascript:{RUN} and data:text/html,x and doi:10.1234/"><img/src=x/onerror=1> here) Tj ET'.encode())
    font = DictionaryObject({N('/Type'): N('/Font'), N('/Subtype'): N('/Type1'), N('/BaseFont'): N('/Helvetica')})
    page[N('/Resources')] = DictionaryObject({N('/Font'): DictionaryObject({N('/F1'): font})}); page[N('/Contents')] = w._add_object(code)
    w.add_outline_item(title=MARKUP, page_number=0); item = w.add_outline_item(title='an address', page_number=0).get_object(); item.pop('/Dest', None); item[N('/A')] = action('/URI', URI=TextStringObject(f'javascript:{RUN}'))
    w.root_object[N('/AcroForm')] = DictionaryObject({N('/Fields'): ArrayObject([button])})
    w.root_object[N('/OpenAction')] = action('/JavaScript', JS=TextStringObject(RUN))
    w.root_object[N('/Names')] = DictionaryObject({N('/JavaScript'): DictionaryObject({N('/Names'): ArrayObject([TextStringObject('a'), action('/JavaScript', JS=TextStringObject(RUN))])})})
    w.add_metadata({'/Title': MARKUP, '/Author': MARKUP, '/Subject': MARKUP})
    out = io.BytesIO(); w.write(out); return out.getvalue()


PAGE = f'''<title>{MARKUP}</title><meta http-equiv="refresh" content="0;url=https://elsewhere.example/refresh"><link rel="stylesheet" href="https://elsewhere.example/style.css">
<base href="https://elsewhere.example/"><script>{RUN.replace('window', 'top')}</script><img src="https://elsewhere.example/a.png" onerror="{RUN.replace('window', 'top')}"><svg onload="{RUN.replace('window', 'top')}"></svg>
<iframe src="https://elsewhere.example/frame"></iframe><iframe srcdoc="<script>{RUN.replace('window', 'top')}</script>"></iframe><object data="https://elsewhere.example/object"></object>
<p>Words of it</p><p><a href="javascript:{RUN}">one</a> <a href=" JaVa&#10;Script:{RUN}">two</a> <a href="data:text/html,x">three</a> <a href="ftp://example.com/">four</a> <a href="https://example.com/ok">five</a></p>'''


XML, O, R = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', 'http://schemas.openxmlformats.org', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
LINKS = ''.join(f'<Relationship Id="rId{i}" Type="{R}/hyperlink" Target="{u}" TargetMode="External"/>' for i, u in enumerate((f'javascript:{RUN}', 'ftp://example.com/', 'https://example.com/ok'), 10))
def word():
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        z.writestr('[Content_Types].xml', f'{XML}<Types xmlns="{O}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('_rels/.rels', f'{XML}<Relationships xmlns="{O}/package/2006/relationships"><Relationship Id="rId1" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/_rels/document.xml.rels', f'{XML}<Relationships xmlns="{O}/package/2006/relationships">{LINKS}</Relationships>')
        z.writestr('word/document.xml', f'{XML}<w:document xmlns:w="{O}/wordprocessingml/2006/main" xmlns:r="{R}"><w:body>' + ''.join(f'<w:p><w:hyperlink r:id="rId{i}"><w:r><w:t>link {i}</w:t></w:r></w:hyperlink></w:p>' for i in (10, 11, 12)) + f'<w:p><w:r><w:t>{html.escape(MARKUP)}</w:t></w:r></w:p></w:body></w:document>')
    return out.getvalue()


OK = {'https://example.com/ok', 'http://example.com/OK', 'mailto:someone@example.com'}
with editor() as ed:
    page, ctx, seen, said = ed.page, ed.ctx, [], []
    ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(('http://localhost', 'blob:', 'data:', 'chrome-extension:', 'chrome:')) else (seen.append(r.request.url), r.fulfill(status=200, content_type='text/html', body='<p>elsewhere</p>'))[1])
    page.on('dialog', lambda d: (said.append(d.message), d.dismiss()))
    def still(): assert not page.evaluate('window.ran ?? 0') and not seen and not said and page.url.startswith('http://localhost'), (page.evaluate('window.ran'), seen, said, page.url)
    addresses = lambda data: {str(a.get_object()['/A'].get('/URI')) for p in PdfReader(io.BytesIO(data)).pages for a in p.get('/Annots', []) if '/A' in a.get_object()}

    # a PDF's links: only those to a site or a mail are links at all (the last, a DOI written in the text, with markup after it)
    ed.picker.set_input_files([file(f'{MARKUP}.pdf', trap())]); expect(page.locator('[data-page]')).to_have_count(1)
    links = page.locator('[data-preview] [data-url]'); expect(links).to_have_count(4); page.wait_for_timeout(500)
    got = links.evaluate_all('all => all.map((e) => e.dataset.url)'); assert set(got) == OK | {'https://doi.org/10.1234/'}, got
    # each followed: in a new tab, which can't reach this one
    with ctx.expect_page() as new: links.nth(0).click(); page.get_by_role('dialog').get_by_role('button', name='열기').click()
    tab = new.value; tab.wait_for_load_state(); assert tab.url == 'https://example.com/ok' and tab.evaluate('window.opener') is None, tab.url; tab.close(); seen.clear(); page.wait_for_timeout(400)
    page.evaluate('() => { window.real = window.open; window.opened = []; window.open = (...a) => { opened.push(a); return null } }')
    for i in (1, 2): links.nth(i).click(); page.get_by_role('dialog').get_by_role('button', name='열기').click(); page.wait_for_timeout(400)
    opened = page.evaluate('opened'); assert [o[0] for o in opened] == ['http://example.com/OK', 'mailto:someone@example.com'] and all('noopener' in o[2] for o in opened), opened
    still()

    # printed, by the browser's own viewer: the document's JavaScript isn't in what that's given (it'd run there); the file itself keeps it
    # (the call itself is stood in for, as in test_files.py)
    page.evaluate("""() => { window.printed = 0; const real = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow').get
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get() { return 'print' in this.dataset ? { focus() {}, print() { printed++ } } : real.call(this) } }) }""")
    page.keyboard.press('Control+p'); page.wait_for_timeout(2500); assert page.evaluate('printed') == 1; still()
    paper = bytes(page.evaluate("async () => [...new Uint8Array(await (await fetch(document.querySelector('iframe[data-print]').src)).arrayBuffer())]"))
    r = PdfReader(io.BytesIO(paper)); left = [k for o in range(1, len(r.xref[0]) + len(r.xref_objStm) + 1) for d in [r.get_object(o)] if isinstance(d, dict) for k in d if k in ('/JS', '/JavaScript', '/AA', '/OpenAction')]
    assert len(r.pages) == 1 and not left, left
    assert '/OpenAction' in PdfReader(io.BytesIO(ed.save())).trailer['/Root']

    # files made into PDFs: nothing in them runs, or is fetched, and of their links only those to a site or a mail are left
    for name, data in (('page.html', PAGE.encode()), ('notes.md', f'# Words\n\n{PAGE}\n\n[six](javascript:{RUN}) [seven](https://example.com/ok)'.encode()), ('letter.docx', word())):
        n = page.locator('[data-tab]').count(); ed.picker.set_input_files([file(name, data, '')]); expect(page.locator('[data-tab]')).to_have_count(n + 1, timeout=20_000); page.wait_for_timeout(800)
        kept = addresses(ed.save()); assert kept == {'https://example.com/ok'}, (name, kept); still()
    # what a service says of a reference, were it not what it should be: shown, and written in the report, as words
    page.evaluate('() => { window.open = (...a) => { opened.push(a); return null }; opened.length = 0 }')
    known = json.loads((ROOT / 'tests/files/references.json').read_text())
    def worse(o, key=''):
        if isinstance(o, dict): return {k: worse(v, k) for k, v in o.items()}
        if isinstance(o, list): return [worse(v, key) for v in o]
        return f'{o}"{MARKUP}' if isinstance(o, str) and key.lower() in ('doi', 'container-title', 'family', 'given', 'familyname', 'publisher', 'venue', 'name', 'id') else o
    def service(route):
        said = known.get(route.request.url); route.fulfill(status=200 if said else 404, headers={'access-control-allow-origin': '*', 'content-type': 'application/json'}, body=json.dumps(worse(said or {})))
    ctx.route(re.compile(r'https://api\..*'), service)
    n = page.locator('[data-tab]').count(); ed.picker.set_input_files(str(ROOT / 'tests/files/references.pdf')); expect(page.locator('[data-tab]')).to_have_count(n + 1); page.wait_for_timeout(800)
    page.keyboard.press('r'); box = page.get_by_role('dialog').first; items = box.locator('[data-ref]'); expect(items).to_have_count(9); box.get_by_role('checkbox', name='전체').click(); items.nth(3).get_by_role('checkbox').click()
    box.get_by_role('button', name='1개 검증').click(); export = box.get_by_role('button', name='보고서 내보내기'); expect(export).to_be_enabled(timeout=40_000); expect(box).to_contain_text('onerror', timeout=5000); still()
    export.click(); menu = page.get_by_role('dialog', name='보고서 내보내기'); menu.get_by_role('radio', name='HTML').click()
    with page.expect_download() as d: menu.get_by_role('button', name='내보내기', exact=True).click()
    report = pathlib.Path(d.value.path()).read_text(); assert 'onerror' in report and '&lt;img' in report and '<img' not in report, report[-3000:]
    other = ctx.new_page(); other.set_content(report); other.wait_for_timeout(500); assert not other.evaluate('window.ran ?? 0') and other.locator('img, script').count() == 0; hrefs = other.locator('a').evaluate_all('all => all.map((a) => a.href)'); assert all(h.startswith('https://') for h in hrefs) and other.locator('[onerror], [onclick]').count() == 0, hrefs; other.close()
    # (the browser says in the console what it refused: that's what's wanted)
    ed.problems[:] = [p for p in ed.problems if not re.search('Content Security Policy|sandboxed', p)]
