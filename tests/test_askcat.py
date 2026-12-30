"""pdfcat's tools for askcat (corecat 1.10): list_files, the bookshelf as a tool sees it (the PDFs pdfcat reads for the account: its
names, pages and sizes), and read_page, a PDF's pages handed over as the file itself, for askcat to read; search, outline, info and
annotations, read by PDFium in a process of its own; render_page, pages drawn as pictures there; and the changes, each a new version of the file (annotate, rotate, delete_pages,
reorder, crop, edit_annotations, flatten) or new files beside it (extract, merge, split, extract_images, save_copy); the pages a card
would change marked for the page's preview. A few cases each. Invented files only. Run: uv run python tests/test_askcat.py"""
import io, os, re, tempfile
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
import pypdfium2 as pdfium
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from fastapi.testclient import TestClient
from PIL import Image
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
# (each change says it can be undone at once: its card says so, corecat 1.12's step)
PAGE_STEPS = ['watermark', 'page_numbers', 'add_text', 'ocr', 'improve_scan', 'compress', 'make_pdfa', 'trim_margins', 'fill_form', 'sign', 'protect']  # (done by pdfcat's open page: test_page_tools.py)
assert {s.name for s in tools.list(boss, apps=['pdfcat']) if s.public().get('step')} == {'open', 'annotate', 'rotate', 'delete_pages', 'reorder', 'extract', 'merge', 'split', 'crop', 'edit_annotations', 'flatten', 'extract_images', 'save_copy', *PAGE_STEPS}
assert kinds == {**dict.fromkeys(['list_files', 'read_page', 'search', 'outline', 'info', 'annotations', 'render_page', 'find_passages', 'hidden_prompts', 'bibtex', 'references', 'compare', 'form_fields'], 'read'), 'look_up_bibtex': 'lasting', 'check_references': 'lasting', **dict.fromkeys(PAGE_STEPS, 'change'), **dict.fromkeys(['open', 'annotate', 'rotate', 'delete_pages', 'reorder', 'extract', 'merge', 'split', 'crop', 'edit_annotations', 'flatten', 'extract_images', 'save_copy', 'undo'], 'change')}, kinds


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
store.move(drive, alone['id'], store.root(boss['id'], 'files')['id'])  # (uploaded in dbcat: in My files, as dbcat's are)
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
assert 'opened in pdfcat' in (m := fails('not-found', file='안 연 것.pdf', pages='1')) and "pdfcat's open tool" in m and 'pdfcat_' not in m  # (not opened in pdfcat: not its to read)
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
assert 'Search the PDF’s text' in (m := no('annotate', 'bad-args', file='tale.pdf', page=1, kind='highlight', text='elephants')) and 'pdfcat_' not in m
assert '2 times' in no('annotate', 'bad-args', file='tale.pdf', page=3, kind='highlight', text='cats nap')
card = tools.card(boss, 'pdfcat', 'annotate', {'file': 'tale.pdf', 'page': 2, 'kind': 'highlight', 'text': 'low hum', 'note': '소리'}, 'ko'); assert '"tale.pdf" 2쪽에 “low hum”에 형광펜을' in card and '소리' in card, card
# (a file that isn't there: no card, nobody asked; the model is told, to look; one said as people say it is found, by its own name)
def no_card(code, **args):
    try: tools.card(boss, 'pdfcat', 'annotate', {'page': 2, 'kind': 'highlight', 'text': 'low hum', **args}, 'ko')
    except ToolError as e: assert e.code == code, (e, code); return e.message
    raise AssertionError(f'a card: {args}')
assert 'List the PDFs' in no_card('not-found', file='2106.09685.pdf (LoRA)')
for said_as in ('tale.pdf (the cat story)', 'tale', 'TALE (cats)'):
    assert '"tale.pdf" 2쪽에' in tools.card(boss, 'pdfcat', 'annotate', {'file': said_as, 'page': 2, 'kind': 'highlight', 'text': 'low hum'}, 'ko'), said_as
# (words not on the page asked: no card for a change that would fail; the model is told the pages they are on, nearest first)
assert 'is not on page 3. It is on page 2: “The purring of cats is a low hum”' in (m := no_card('bad-args', file='tale.pdf', page=3)), m
assert 'page 1: “Whiskers grow at night”; page 3: “Cats nap; whiskers rest' in (m := no_card('bad-args', file='tale.pdf', text='WHISKERS')), m
assert 'nor on any other page' in no_card('bad-args', file='tale.pdf', text='elephants') and 'more than once' in no_card('bad-args', file='tale.pdf', page=3, text='cats nap')
assert 'It has 3 pages' in no_card('bad-args', file='tale.pdf', page=9)
assert '메모를' in tools.card(boss, 'pdfcat', 'annotate', {'file': 'tale.pdf', 'page': 3, 'kind': 'note', 'note': '나중에'}, 'ko')
got = ok('annotate', file='tale.pdf', page=2, kind='highlight', text='low hum', note='How low?', color='green'); assert got['marked'] == 'low hum' and versions(tale) == 1, got
ok('annotate', file='tale.pdf', page=1, kind='note', text='grow at night', note='When exactly?'); assert versions(tale) == 2
got = ok('annotations', file='tale.pdf')['annotations']
assert got == [{'id': '1:0', 'page': 1, 'kind': 'note', 'note': 'When exactly?', 'by': 'askcat', 'color': '#ffd600'}, {'id': '2:0', 'page': 2, 'kind': 'highlight', 'note': 'How low?', 'by': 'askcat', 'color': '#5ed666', 'text': 'low hum'}], got
assert ok('annotations', file='tale.pdf', pages='2')['total'] == 1
# render_page: pages drawn as pictures (PNG), whole or a part, the highlight drawn too; never more than 4, nor a locked one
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
# each change one step (corecat 1.12): undone at once and done again; one changed since is left as it is
def stepped(tool, **args):
    with call(boss, tool, **args) as r:
        assert r.undo is not None and r.undo.saved, (tool, r.text); return r.undo.id, r.data
step = lambda id, way: core.steps.apply(boss, 'pdfcat', id, way)
now = lambda: store.node(tale['id'])['object']
was = now(); id, _ = stepped('rotate', file='tale.pdf', pages='1', degrees='180'); turned = now(); assert turned != was
assert step(id, 'undo') == {'done': 1, 'skipped': [], 'state': 'undone'} and now() == was
assert step(id, 'redo')['done'] == 1 and now() == turned
assert step(id, 'undo')['done'] == 1 and now() == was
assert step(id, 'redo')['done'] == 1 and now() == turned
a, _ = stepped('annotate', file='tale.pdf', page=1, kind='note', note='Later.'); b, _ = stepped('reorder', file='tale.pdf', order='2,1')
assert step(a, 'undo') == {'done': 0, 'skipped': [{'id': tale['id'], 'why': 'changed since'}], 'state': 'done'}  # (nothing undone: it stays done, corecat 1.13) and now() != turned
assert step(b, 'undo')['done'] == 1 and any(x['page'] == 1 and x['kind'] == 'note' for x in ok('annotations', file='tale.pdf')['annotations'])  # (its order as it was, the note there)
for tool, args in (('extract', {'file': 'tale.pdf', 'pages': '1'}), ('merge', {'files': ['tale.pdf', mine['id']], 'name': '둘'}), ('delete_pages', {'file': 'tale.pdf', 'pages': '1'})):
    id, got = stepped(tool, **args)
    if tool == 'delete_pages': assert ok('info', file='tale.pdf')['pages'] == 1 and step(id, 'undo')['done'] == 1 and ok('info', file='tale.pdf')['pages'] == 2; continue
    assert step(id, 'undo')['done'] == 1 and store.in_trash(store.node(got['file'])), tool
    assert step(id, 'redo')['done'] == 1 and not store.in_trash(store.node(got['file'])), tool
# (the model is told it can be undone, in plain words: no tool's name for it to say to the person; corecat tells it the step)
with call(boss, 'rotate', file='tale.pdf', pages='1', degrees='90') as r: assert 'Undo puts it back' in r.text and 'pdfcat_' not in r.text and r.undo is not None, r.text
# (the tools' words, in Korean too, for askcat to choose them by)
words = {s.name: s.what for s in tools.list(boss, apps=['pdfcat'])}
assert all(w in words[n] for n, w in (('annotate', '형광펜'), ('annotate', '메모'), ('annotate', '밑줄'), ('rotate', '회전'), ('delete_pages', '쪽 지우기'), ('reorder', '순서'), ('extract', '추출'), ('merge', '합치기'))), words
# words matched loosely when they aren't there as written: hyphens, spaces, case, a word broken over two lines, a ligature (ﬁ)
w = PdfWriter(); pg = w.add_blank_page(400, 500); content = DecodedStreamObject()
content.set_data(b'BT /F1 14 Tf 40 440 Td (We use pretrained weights of the) Tj 0 -20 Td (model, fine-tuned with low-) Tj 0 -20 Td (rank updates.) Tj ET')
pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})})
pg[NameObject('/Contents')] = w._add_object(content); b = io.BytesIO(); w.write(b)
store.ingest(boss['id'], 'pdfcat', b.getvalue(), 'loose.pdf', type='application/pdf')
bare = lambda t: re.sub(r'[\W_]', '', t).casefold().replace('ﬁ', 'fi')
for asked, marked in (('pre-trained weights', 'pretrained weights'), ('LOW-RANK updates', 'lowrank updates'), ('ﬁne tuned', 'fine-tuned'), ('use  pre trained', 'use pretrained')):
    assert '"loose.pdf" 1쪽에' in tools.card(boss, 'pdfcat', 'annotate', {'file': 'loose.pdf', 'page': 1, 'kind': 'highlight', 'text': asked}, 'ko'), asked
    got = ok('annotate', file='loose.pdf', page=1, kind='highlight', text=asked); assert bare(got['marked']) == bare(marked), (asked, got)
assert 'nor on any other page' in no_card('bad-args', file='loose.pdf', page=1, text='pre-trained models')
assert len(ok('annotations', file='loose.pdf')['annotations']) == 4
got = ok('search', words='pre-trained', file='loose.pdf'); assert got['total'] == 1 and 'pretrained weights' in got['hits'][0]['text'], got
assert ok('search', words='pre-trained', file='loose.pdf', match_case=True)['total'] == 0 and ok('search', words='low rank', file='loose.pdf')['total'] == 1
# a PDF only in dbcat, never opened in pdfcat (the user, 2026-12-29): not read; a change's card says it gives it to pdfcat, and the
# change, approved, does (as opening it in pdfcat would); then it's on the bookshelf. Not the other account's
assert 'opened in pdfcat' in no('read_page', 'not-found', file='안 연 것.pdf', pages='1') and 'opened in pdfcat' in no('info', 'not-found', file=alone['id'])
assert '안 연 것.pdf' not in listed(boss)
card = tools.card(boss, 'pdfcat', 'rotate', {'file': '안 연 것.pdf', 'pages': '1', 'degrees': '90'}, 'ko'); assert '"안 연 것.pdf"은(는) dbcat에만 있고' in card and '맡깁니다' in card, card
assert 'gives it to pdfcat' in tools.card(boss, 'pdfcat', 'rotate', {'file': alone['id'], 'pages': '1', 'degrees': '90'}, 'en')
assert '맡깁니다' not in tools.card(boss, 'pdfcat', 'rotate', {'file': 'tale.pdf', 'pages': '1', 'degrees': '90'}, 'ko')
card = tools.card(boss, 'pdfcat', 'merge', {'files': ['tale.pdf', '안 연 것']}, 'ko'); assert card.count('맡깁니다') == 1 and '"안 연 것.pdf"은(는)' in card, card
try: tools.card(cat, 'pdfcat', 'rotate', {'file': alone['id'], 'pages': '1', 'degrees': '90'}, 'ko'); raise AssertionError('a card for another account')
except ToolError as e: assert e.code == 'not-found' and 'opened in pdfcat' not in e.message
ok('rotate', file='안 연 것.pdf', pages='1', degrees='90'); assert versions(alone) == 1 and '안 연 것.pdf' in listed(boss)
assert ok('info', file='안 연 것.pdf')['pages'] == 2 and '맡깁니다' not in tools.card(boss, 'pdfcat', 'rotate', {'file': alone['id'], 'pages': '1', 'degrees': '90'}, 'ko')
# open (the user, 2026-12-29): a PDF only in dbcat, given to pdfcat by a card the person approves, as opening it there would; read
# then; Undo takes it back (not read again), and Redo gives it again. One open already: no card (the model is told), and nothing done
shut = store.ingest(boss['id'], 'dbcat', pdf(4, 230), '닫힌 것.pdf', type='application/pdf'); store.move(drive, shut['id'], store.root(boss['id'], 'files')['id'])
assert "pdfcat's open tool" in no('read_page', 'not-found', file='닫힌 것.pdf', pages='1')
card = tools.card(boss, 'pdfcat', 'open', {'file': '닫힌 것'}, 'ko'); assert card.startswith('"닫힌 것.pdf"을(를) pdfcat에서 엽니다') and '맡겨' in card, card
assert 'is given to pdfcat' in tools.card(boss, 'pdfcat', 'open', {'file': shut['id']}, 'en')
try: tools.card(boss, 'pdfcat', 'open', {'file': 'tale.pdf'}, 'ko'); raise AssertionError('a card for one open already')
except ToolError as e: assert e.code == 'bad-args' and 'open in pdfcat already' in e.message, e
try: tools.card(cat, 'pdfcat', 'open', {'file': shut['id']}, 'ko'); raise AssertionError("a card for another account's")
except ToolError as e: assert e.code == 'not-found'
id, got = stepped('open', file='닫힌 것.pdf'); assert got['file'] == shut['id'] and '닫힌 것.pdf' in listed(boss) and versions(shut) == 0
with call(boss, 'read_page', file='닫힌 것.pdf', pages='2') as r: assert r.files[0].pages == [2] and 'of 4. Its text follows.' in r.text, r.text
assert step(id, 'undo') == {'done': 1, 'skipped': [], 'state': 'undone'} and '닫힌 것.pdf' not in listed(boss)
no('read_page', 'not-found', file='닫힌 것.pdf', pages='1')
assert step(id, 'redo')['done'] == 1 and ok('info', file='닫힌 것.pdf')['pages'] == 4
ok('rotate', file='닫힌 것.pdf', pages='1', degrees='90'); assert versions(shut) == 1  # (given to write: changed as it is)
assert step(id, 'undo')['done'] == 1 and '닫힌 것.pdf' not in listed(boss) and versions(shut) == 1  # (taken back; its new version stays, in dbcat)
# the cards' marks (corecat 1.13): the pages each would change, "<file>/p<n>", for pdfcat's page to mark where they're shown
view = lambda tool, **args: tools.card_view(boss, 'pdfcat', tool, args, 'en')
assert view('rotate', file='tale.pdf', pages='2', degrees='90')['marks'] == [f"{tale['id']}/p2"]
assert view('rotate', file='tale.pdf', pages='all', degrees='90')['marks'] == [f"{tale['id']}/p1", f"{tale['id']}/p2"]
assert view('annotate', file='tale.pdf', page=1, kind='note', note='Hm')['marks'] == [f"{tale['id']}/p1"]
assert view('delete_pages', file='tale.pdf', pages='x')['marks'] == []  # (pages that can't be read: none; the run says why)
# split: parts beside it, at pages or every so many; one step, undone together
paper = store.ingest(boss['id'], 'pdfcat', text_pdf([f'Page {n} of the paper' for n in range(1, 8)]), 'paper.pdf', type='application/pdf')
assert 'into 3 PDFs, p. 1-2, p. 3-5, p. 6-7' in tools.card(boss, 'pdfcat', 'split', {'file': 'paper.pdf', 'at': '3,6'}, 'en')
assert '3개로 나눠' in tools.card(boss, 'pdfcat', 'split', {'file': 'paper.pdf', 'every': 3}, 'ko')
assert 'one part' in no('split', 'bad-args', file='paper.pdf', at='1') and 'Say where' in no('split', 'bad-args', file='paper.pdf') and 'start at page 9' in no('split', 'bad-args', file='paper.pdf', at='9')
id, got = stepped('split', file='paper.pdf', at='3,6')
assert [(f['name'], f['pages']) for f in got['files']] == [('paper (p. 1-2).pdf', 2), ('paper (p. 3-5).pdf', 3), ('paper (p. 6-7).pdf', 2)], got
assert ok('search', words='Page 4 of', file=got['files'][1]['file'])['total'] == 1 and ok('info', file='paper.pdf')['pages'] == 7
assert step(id, 'undo')['done'] == 3 and all(store.in_trash(store.node(f['file'])) for f in got['files'])
# crop: margins of the page as shown, a new version; its card marks the pages
assert 'Crops pages 2 of "paper.pdf": 10% off the top, 5% off the left' in tools.card(boss, 'pdfcat', 'crop', {'file': 'paper.pdf', 'pages': '2', 'top': 10, 'left': 5}, 'en')
assert '위 10%' in tools.card(boss, 'pdfcat', 'crop', {'file': 'paper.pdf', 'pages': '2', 'top': 10}, 'ko')
assert 'how much' in no('crop', 'bad-args', file='paper.pdf', pages='1') and '0 to 45' in no('crop', 'bad-args', file='paper.pdf', pages='1', top=60)
ok('crop', file='paper.pdf', pages='2', top=10, left=5); assert versions(paper) == 1
sizes = ok('info', file='paper.pdf')['page_sizes']; assert {'pages': '2', 'width_pt': 380, 'height_pt': 450} in sizes, sizes
# edit_annotations: by their ids, many at once, ticked on the card (only those ticked done); undone as one step
ok('annotate', file='paper.pdf', page=1, kind='highlight', text='Page 1'); ok('annotate', file='paper.pdf', page=3, kind='note', note='Look')
ok('annotate', file='paper.pdf', page=3, kind='highlight', text='the paper')
marks = ok('annotations', file='paper.pdf')['annotations']; ids = [m['id'] for m in marks]; assert ids == ['1:0', '3:0', '3:1'], marks
card = view('edit_annotations', file='paper.pdf', ids=['1:0', '3:1'], action='color', color='blue')
assert card['text'] == 'In "paper.pdf", changes 2 annotations, saved as a new version.' and card['marks'] == [f"{paper['id']}/p1", f"{paper['id']}/p3"], card
assert [(r['id'], r['detail']) for r in card['view']['blocks'][0]['rows']] == [('1:0', 'color → blue'), ('3:1', 'color → blue')], card['view']
with tools.call(boss, 'pdfcat', 'edit_annotations', {'file': 'paper.pdf', 'ids': ['1:0', '3:1'], 'action': 'color', 'color': 'blue'}, by='askcat', view=card['view'], answer={'edits': ['3:1']}) as r:
    assert r.data['changed'] == 1, r.data
assert [m.get('color') for m in ok('annotations', file='paper.pdf')['annotations']] == ['#ffd600', '#ffd600', '#5ca8ff']
assert '주석 1개를 바꾸고' in tools.card(boss, 'pdfcat', 'edit_annotations', {'file': 'paper.pdf', 'ids': ['3:0'], 'action': 'note', 'note': 'Later'}, 'ko')
try: tools.card(boss, 'pdfcat', 'edit_annotations', {'file': 'paper.pdf', 'ids': ['3:7'], 'action': 'remove'}, 'en'); raise AssertionError('a card for one not there')
except ToolError as e: assert e.code == 'not-found' and '3:7' in e.message, e
assert 'twice' in no('edit_annotations', 'bad-args', file='paper.pdf', ids=['1:0', '1:0'], action='remove') and 'needs color' in no('edit_annotations', 'bad-args', file='paper.pdf', ids=['1:0'], action='color')
ok('edit_annotations', file='paper.pdf', ids=['3:0'], action='note', note='Look again'); assert ok('annotations', file='paper.pdf')['annotations'][1]['note'] == 'Look again'
id, got = stepped('edit_annotations', file='paper.pdf', ids=['1:0', '3:1'], action='remove'); assert got['removed'] == 2
assert [m['id'] for m in ok('annotations', file='paper.pdf')['annotations']] == ['3:0']
assert step(id, 'undo')['done'] == 1 and len(ok('annotations', file='paper.pdf')['annotations']) == 3
# flatten: drawn into the pages, no longer annotations
assert '평탄화' in tools.card(boss, 'pdfcat', 'flatten', {'file': 'paper.pdf'}, 'ko')
ok('flatten', file='paper.pdf'); assert ok('annotations', file='paper.pdf')['annotations'] == []
# extract_images: the pictures as files beside it, JPEG as kept, else PNG; ticked on the card; none there: no card
pic = pdfium.PdfDocument.new(); pg = pic.new_page(400, 500); j = io.BytesIO(); Image.new('RGB', (120, 80), (200, 30, 30)).save(j, 'JPEG'); jpg = tempfile.mktemp(suffix='.jpg'); open(jpg, 'wb').write(j.getvalue())
im = pdfium.PdfImage.new(pic); im.load_jpeg(jpg, inline=False); im.set_matrix(pdfium.PdfMatrix().scale(120, 80).translate(40, 300)); pg.insert_obj(im)
im2 = pdfium.PdfImage.new(pic); im2.set_bitmap(pdfium.PdfBitmap.from_pil(Image.new('RGB', (64, 64), (0, 0, 200)))); im2.set_matrix(pdfium.PdfMatrix().scale(64, 64).translate(200, 300)); pg.insert_obj(im2)
im3 = pdfium.PdfImage.new(pic); im3.set_bitmap(pdfium.PdfBitmap.from_pil(Image.new('RGB', (8, 8), (0, 0, 0)))); im3.set_matrix(pdfium.PdfMatrix().scale(8, 8).translate(300, 300)); pg.insert_obj(im3)
pg.gen_content(); pic.new_page(400, 500); b = io.BytesIO(); pic.save(b)
figs = store.ingest(boss['id'], 'pdfcat', b.getvalue(), 'figures.pdf', type='application/pdf')
card = view('extract_images', file='figures.pdf')
assert 'Takes 2 pictures out of "figures.pdf"' in card['text'] and [r['text'] for r in card['view']['blocks'][0]['rows']] == ['p. 1: 120×80 JPG', 'p. 1: 64×64 PNG'] and card['marks'] == [f"{figs['id']}/p1"], card
try: tools.card(boss, 'pdfcat', 'extract_images', {'file': 'figures.pdf', 'pages': '2'}, 'en'); raise AssertionError('a card with no pictures')
except ToolError as e: assert e.code == 'not-found' and 'no pictures' in e.message
id, got = stepped('extract_images', file='figures.pdf')
assert [(f['name'], f['page']) for f in got['files']] == [('figures p1 picture 1.jpg', 1), ('figures p1 picture 2.png', 1)], got
first = store.node(got['files'][0]['file']); assert first['parent'] == figs['parent'] and store.db.one('select type from store_objects where id = ?', first['object'])['type'] == 'image/jpeg'
assert Image.open(io.BytesIO(b''.join(store.read(store.db.one('select * from store_objects where id = ?', first['object']))))).size == (120, 80)
with tools.call(boss, 'pdfcat', 'extract_images', {'file': 'figures.pdf'}, by='askcat', view=card['view'], answer={'images': ['img1']}) as r: assert [(f['page'], f['width']) for f in r.data['files']] == [(1, 64)], r.data  # (the second only; its name made unique beside the first's)
assert step(id, 'undo')['done'] == 2
# save_copy: the same bytes, a new file beside it
assert 'Makes a copy of "figures.pdf", “figures (copy).pdf”' in tools.card(boss, 'pdfcat', 'save_copy', {'file': 'figures.pdf'}, 'en')
got = ok('save_copy', file='figures.pdf', name='그림 사본'); assert got['name'] == '그림 사본.pdf' and got['pages'] == 2, got
assert b''.join(store.read(store.db.one('select * from store_objects where id = ?', store.node(got['file'])['object']))) == b.getvalue()
words = {s.name: s.what for s in tools.list(boss, apps=['pdfcat'])}
assert all(w in words[n] for n, w in (('split', '나누기'), ('crop', '자르기'), ('edit_annotations', '주석 지우기'), ('flatten', '평탄화'), ('extract_images', '이미지 추출'), ('save_copy', '사본'))), words
# the other account: none of it
no('search', 'not-found', user=cat, words='whiskers', file=tale['id']); no('rotate', 'not-found', user=cat, file=tale['id'], pages='1', degrees='90')
print('all passed')
