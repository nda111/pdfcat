"""pdfcat's tools for askcat (corecat 1.10): list_files, the bookshelf as a tool sees it (the PDFs pdfcat reads for the account: its
names, pages and sizes), and read_page, a PDF's pages handed over as the file itself, for askcat to read; search, outline, info and
annotations, read by PDFium in a process of its own; render_page, pages drawn as pictures there; and the changes, each a new version of the file (annotate, rotate, delete_pages,
reorder) or a new file beside it (extract, merge). A few cases each. Invented files only. Run: uv run python tests/test_askcat.py"""
import io, os, tempfile
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
import pypdfium2 as pdfium
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from fastapi.testclient import TestClient
from corecat import ToolError, config as C
from corecat.server import create_app
from corecat.storage.store import Who
import pdfcat_server.plugin as plugin


def pdf(pages: int, size=200) -> bytes:
    d = pdfium.PdfDocument.new()
    for _ in range(pages):
        d.new_page(size, size)
    b = io.BytesIO(); d.save(b); return b.getvalue()


c = TestClient(create_app(C.load(tempfile.mkdtemp())), follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
assert c.post('/api/core/admin/users', json={'username': 'cat', 'password': 'correct horse'}).status_code == 200
core = plugin.app.core; db, store, tools = core.db, core.store, core.tools
boss, cat = (db.one('select * from users where username = ?', u) for u in ('boss', 'cat'))
kinds = {s.name: s.kind for s in tools.list(boss, apps=['pdfcat'])}
assert kinds == {**dict.fromkeys(['list_files', 'read_page', 'search', 'outline', 'info', 'annotations', 'render_page', 'find_passages'], 'read'), **dict.fromkeys(['annotate', 'rotate', 'delete_pages', 'reorder', 'extract', 'merge'], 'change')}, kinds


def call(user, tool, **args):
    return tools.call(user, 'pdfcat', tool, args, by='askcat')


def listed(user):
    with call(user, 'list_files') as r:
        return {f['name']: f for f in r.data['files']}


# empty: said so
with call(boss, 'list_files') as r: assert r.data['files'] == [] and 'empty' in r.data['note'], r.data
# pdfcat's own (opened in it: in its AppData), one in My files picked for it, one locked, one of dbcat's alone, one trashed, the other
# account's: only the first three are pdfcat's bookshelf
mine = store.ingest(boss['id'], 'pdfcat', pdf(3), '고양이 논문.pdf', type='application/pdf')
drive = Who(boss, 'dbcat', drive=True)
picked = store.ingest(boss['id'], 'dbcat', pdf(12, 300), 'Whiskers.pdf', type='application/pdf')
alone = store.ingest(boss['id'], 'dbcat', pdf(2, 250), '안 연 것.pdf', type='application/pdf')
store.grant(drive, picked['id'], 'pdfcat', 'write')
locked = store.ingest(boss['id'], 'pdfcat', b'CCVAULT1' + os.urandom(300), '잠긴.pdf', type='application/pdf', locked=True)
gone = store.ingest(boss['id'], 'pdfcat', pdf(1, 210), '버린.pdf', type='application/pdf'); store.trash(Who(boss, 'pdfcat', picks=True), gone['id'])
store.ingest(cat['id'], 'pdfcat', pdf(5, 220), '남의 것.pdf', type='application/pdf')
seen = listed(boss)
assert sorted(seen) == ['Whiskers.pdf', '고양이 논문.pdf', '잠긴.pdf'], seen
assert seen['고양이 논문.pdf']['pages'] == 3 and seen['Whiskers.pdf']['pages'] == 12 and seen['잠긴.pdf']['pages'] is None and seen['잠긴.pdf']['locked']
assert seen['고양이 논문.pdf']['file'] == mine['id'] and seen['고양이 논문.pdf']['bytes'] == mine['size']
assert list(listed(cat)) == ['남의 것.pdf']

# read_page: by id or by name; the file itself, its pages said, read through the result as pdfcat may read it
with call(boss, 'read_page', file='whiskers.PDF', pages='2-4') as r:
    assert r.files[0].node == picked['id'] and r.files[0].pages == [2, 3, 4] and 'of 12' in r.text, (r.text, r.files[0].public())
    assert r.open(r.files[0]).read()[:5] == b'%PDF-'
with call(boss, 'read_page', file=mine['id'], pages='3') as r: assert r.files[0].pages == [3]
with call(boss, 'read_page', file=mine['id'], pages='1, 3,2') as r: assert r.files[0].pages == [1, 2, 3]


def fails(code, user=boss, **args):
    try:
        call(user, 'read_page', **args).close()
    except ToolError as e:
        assert e.code == code, (e, code); return e.message
    raise AssertionError(f'no {code}: {args}')


assert 'open it in pdfcat' in fails('locked', file='잠긴.pdf', pages='1')
assert 'pdfcat_list_files' in fails('not-found', file='안 연 것.pdf', pages='1')  # (not opened in pdfcat: not its to read)
fails('not-found', file='버린.pdf', pages='1'); fails('not-found', user=cat, file=mine['id'], pages='1')
assert '3 pages' in fails('bad-args', file=mine['id'], pages='4')
fails('too-big', file='Whiskers.pdf', pages='1-11'); fails('bad-args', file=mine['id'], pages='three'); fails('bad-args', file=mine['id'], pages='3-1')
# two of the same name: the id asked for
store.ingest(boss['id'], 'pdfcat', pdf(4, 230), 'Whiskers.pdf', type='application/pdf')
assert picked['id'] in fails('bad-args', file='Whiskers.pdf', pages='1')


# ---------- the wider tools ----------
def text_pdf(pages: list[str], title='', password=None) -> bytes:
    """Pages saying these words (Helvetica), each with an outline entry; and a title"""
    w = PdfWriter()
    for i, words in enumerate(pages):
        page = w.add_blank_page(400, 500)
        content = DecodedStreamObject()
        content.set_data(f'BT /F1 14 Tf 40 440 Td ({words}) Tj ET'.encode())
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        page[NameObject('/Contents')] = w._add_object(content)
        w.add_outline_item(title=f'Part {i + 1}', page_number=i)
    if title: w.add_metadata({'/Title': title, '/Author': 'Ilse Marrow'})
    if password: w.encrypt(password)
    b = io.BytesIO(); w.write(b); return b.getvalue()


def ok(tool, user=boss, **args):
    with call(user, tool, **args) as r: return r.data if r.data is not None else r.text


def said(tool, user=boss, **args):
    with call(user, tool, **args) as r: return r.text


def no(tool, code, user=boss, **args):
    try: call(user, tool, **args).close()
    except ToolError as e: assert e.code == code, (tool, e, code); return e.message
    raise AssertionError(f'{tool}: no {code}: {args}')


def versions(n): return db.one('select count(*) n from store_versions where node = ?', n['id'])['n']


tale = store.ingest(boss['id'], 'pdfcat', text_pdf(['Whiskers grow at night', 'The purring of cats is a low hum', 'Cats nap; whiskers rest; cats nap'], title='A tale of whiskers'), 'tale.pdf', type='application/pdf')
store.ingest(boss['id'], 'pdfcat', text_pdf(['Nothing of that here'], password='cat'), 'secret.pdf', type='application/pdf')
# info, outline
got = ok('info', file='tale.pdf'); assert got['pages'] == 3 and got['metadata']['Title'] == 'A tale of whiskers' and got['page_sizes'] == [{'pages': '1-3', 'width_pt': 400, 'height_pt': 500}] and got['versions'] == 1, got
got = ok('outline', file=tale['id']); assert [(o['title'], o['page'], o['level']) for o in got['outline']] == [('Part 1', 1, 1), ('Part 2', 2, 1), ('Part 3', 3, 1)], got
assert 'password' in no('info', 'locked', file='secret.pdf') and 'vault' in no('outline', 'locked', file='잠긴.pdf')
# search: in one, in pages, and the whole bookshelf (the locked ones and the password's left out, said nothing of)
got = ok('search', words='WHISKERS', file='tale.pdf'); assert [(h['page'], h['name']) for h in got['hits']] == [(1, 'tale.pdf'), (3, 'tale.pdf')] and got['total'] == 2 and 'Whiskers grow at night' in got['hits'][0]['text'], got
assert ok('search', words='whiskers', file='tale.pdf', match_case=True)['total'] == 1 and ok('search', words='cats nap', file='tale.pdf', pages='3')['total'] == 2
got = ok('search', words='purring'); assert [h['file'] for h in got['hits']] == [tale['id']] and got['searched'] >= 3, got
assert ok('search', words='elephants', file='tale.pdf') == {'hits': [], 'total': 0, 'searched': 1}
# annotate: a highlight over words there once, then a note; each a new version, and read back by annotations
assert ok('annotations', file='tale.pdf')['annotations'] == []
assert 'pdfcat_search' in no('annotate', 'bad-args', file='tale.pdf', page=1, kind='highlight', text='elephants')
assert '2 times' in no('annotate', 'bad-args', file='tale.pdf', page=3, kind='highlight', text='cats nap')
card = tools.card(boss, 'pdfcat', 'annotate', {'file': 'tale.pdf', 'page': 2, 'kind': 'highlight', 'text': 'low hum', 'note': '소리'}, 'ko'); assert '"tale.pdf" 2쪽에 “low hum”에 형광펜을' in card and '소리' in card, card
got = ok('annotate', file='tale.pdf', page=2, kind='highlight', text='low hum', note='How low?', color='green'); assert got['marked'] == 'low hum' and versions(tale) == 1, got
ok('annotate', file='tale.pdf', page=1, kind='note', text='grow at night', note='When exactly?'); assert versions(tale) == 2
got = ok('annotations', file='tale.pdf')['annotations']
assert got == [{'page': 1, 'kind': 'note', 'note': 'When exactly?', 'by': 'askcat', 'color': '#ffd600'}, {'page': 2, 'kind': 'highlight', 'note': 'How low?', 'by': 'askcat', 'color': '#5ed666', 'text': 'low hum'}], got
assert ok('annotations', file='tale.pdf', pages='2')['total'] == 1
# render_page: pages drawn as pictures (PNG), whole or a part, the highlight drawn too; never more than 4, nor a locked one
from PIL import Image  # noqa: E402
def drawn(**args):
    with call(boss, 'render_page', **args) as r:
        assert all(p.data[:8] == b'\x89PNG\r\n\x1a\n' and p.type == 'image/png' for p in r.pictures)
        return r.text, [(p.label, Image.open(io.BytesIO(p.data))) for p in r.pictures]
text, got = drawn(file='tale.pdf', pages='2'); assert [(l, i.size) for l, i in got] == [('Page 2 of tale.pdf', (1024, 1280))] and '1024×1280 px' in text, text
assert any(g > r + 60 and g > b + 60 for r, g, b in got[0][1].convert('RGB').getdata()), 'the green highlight is drawn'
text, got = drawn(file=tale['id'], pages='1-3', region='0, 0.5, 1, 1', width=400); assert [(l, i.size) for l, i in got] == [(f'Part of page {n} of tale.pdf', (400, 250)) for n in (1, 2, 3)], got
assert 'region is' in no('render_page', 'bad-args', file='tale.pdf', pages='1', region='0,0,2,1') and 'width' in no('render_page', 'bad-args', file='tale.pdf', pages='1', width=5000)
no('render_page', 'too-big', file='tale.pdf', pages='1-5'); no('render_page', 'bad-args', file='tale.pdf', pages='9')
no('render_page', 'locked', file='secret.pdf', pages='1'); no('render_page', 'locked', file='잠긴.pdf', pages='1'); no('render_page', 'not-found', user=cat, file=tale['id'], pages='1')
# rotate, reorder, delete_pages: each a new version, what's in it kept (the notes, the outline)
assert 'Turned pages 2-3 90°' in said('rotate', file='tale.pdf', pages='2-3', degrees='90') and versions(tale) == 3
assert [s['rotated'] if 'rotated' in s else 0 for s in ok('info', file='tale.pdf')['page_sizes']] == [0, 90]
assert [i.size for _, i in drawn(file='tale.pdf', pages='2', width=500)[1]] == [(500, 400)]  # (drawn as it's seen, turned)
assert 'every one of its 3 pages' in no('reorder', 'bad-args', file='tale.pdf', order='3,1')
ok('reorder', file='tale.pdf', order='3,1,2'); assert [h['page'] for h in ok('search', words='grow at night', file='tale.pdf')['hits']] == [2]
assert [(a['page'], a['kind']) for a in ok('annotations', file='tale.pdf')['annotations']] == [(2, 'note'), (3, 'highlight')]
assert 'one at least' in no('delete_pages', 'bad-args', file='tale.pdf', pages='1-3') and 'page 4' in no('delete_pages', 'bad-args', file='tale.pdf', pages='4')
assert '(3 → 2 pages)' in said('delete_pages', file='tale.pdf', pages='1'); assert ok('info', file='tale.pdf')['pages'] == 2 and versions(tale) == 5
assert ok('list_files')['files'][0]['pages'] == 2  # (its new version's pages)
# extract, merge: new files beside it, it as it was
got = ok('extract', file='tale.pdf', pages='2'); assert got['name'] == 'tale (p. 2).pdf' and got['pages'] == 1 and versions(tale) == 5, got
assert store.node(got['file'])['parent'] == tale['parent'] and ok('search', words='low hum', file=got['file'])['total'] == 1
got = ok('merge', files=['tale.pdf', mine['id'], 'tale (p. 2).pdf'], name='모두'); assert got['name'] == '모두.pdf' and got['pages'] == 2 + 3 + 1, got
assert 'Makes a new PDF of "tale.pdf", "고양이 논문.pdf"' in tools.card(boss, 'pdfcat', 'merge', {'files': ['tale.pdf', mine['id']]}, 'en')
no('merge', 'bad-args', files=['tale.pdf']); no('merge', 'locked', files=['tale.pdf', '잠긴.pdf'])
# the other account: none of it
no('search', 'not-found', user=cat, words='whiskers', file=tale['id']); no('rotate', 'not-found', user=cat, file=tale['id'], pages='1', degrees='90')
print('all passed')
