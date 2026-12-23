"""The bookshelf searched by what it's about (index.py, task 109's 11): find_passages for askcat, and /api/pdfcat/passages for pdfcat's
page. The passages read in pdfwork's process and ranked by their words (BM25); by meaning too with a source of embeddings (here a
stand-in, Ollama's /api/embed, that knows a few ideas); kept current from the change feed (a new version read again, the earlier one
dropped); a file deleted or unshared gone at once. Locked PDFs (the vault, a password), files pdfcat may not read, and another
account's never read. Invented files only. Run: uv run python tests/test_find_passages.py"""
import http.server, io, json, os, re, tempfile, threading, time
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
os.environ['PDFCAT_INDEX'] = 'off'  # (no thread: each run asked for here, so what's read when is known)
for k in ('URL', 'MODEL', 'KIND', 'KEY', 'REMOTE'): os.environ.pop(f'PDFCAT_EMBED_{k}', None)
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from fastapi.testclient import TestClient
from corecat import ToolError, config as C
from corecat.server import create_app
from corecat.storage.store import Who
import pdfcat_server.plugin as plugin
from pdfcat_server import index
from pdfcat_server.passages import pieces


def text_pdf(pages: list[list[str]], password=None) -> bytes:
    """Pages of lines (Helvetica), each line its own"""
    w = PdfWriter()
    for lines in pages:
        page = w.add_blank_page(500, 700)
        content = DecodedStreamObject()
        body = ' '.join(f'({l}) Tj T*' for l in lines)
        content.set_data(f'BT /F1 11 Tf 14 TL 30 660 Td {body} ET'.encode())
        font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        page[NameObject('/Contents')] = w._add_object(content)
    if password: w.encrypt(password)
    b = io.BytesIO(); w.write(b); return b.getvalue()


# (askcat stood in for on the app bus: its 'embed' answer, with no embedding model to begin with, as askcat off or not set up)
from corecat import App
askcat = App(name='askcat', version='1.0.0', caps=['embed'])
askcat_embed = [None]
@askcat.answer('embed')
def _embed(user, body):
    if askcat_embed[0] is None: raise RuntimeError('no embedding model on this server (at most 256 texts, 1000000 characters)')
    return askcat_embed[0](user, body)
c = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=[plugin.app, askcat]), follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
assert c.post('/api/core/admin/users', json={'username': 'cat', 'password': 'correct horse'}).status_code == 200
core = plugin.app.core; db, store, tools = core.db, core.store, core.tools
boss, cat = (db.one('select * from users where username = ?', u) for u in ('boss', 'cat'))
its = Who(boss, 'pdfcat', picks=True)


def call(user, **args):
    with tools.call(user, 'pdfcat', 'find_passages', args, by='askcat') as r: return r.data


def files(found): return [p['name'] for p in found['passages']]


def put(user, data, name, app='pdfcat'): return store.ingest(user['id'], app, data, name, type='application/pdf')


# ---- passages: cut within a page, at a sentence's end, each from a little before the last's end
long = ' '.join(f'Sentence number {i} is about nothing much at all.' for i in range(60))
cut = pieces(long)
assert len(cut) > 2 and all(len(p) <= 900 for p in cut) and all(p.endswith('.') for p in cut[:-1]), [len(p) for p in cut]
assert all(p.split(' ')[0] in q for p, q in zip(cut[1:], cut[:-1])), 'each begins within the one before'
assert pieces('') == [] and pieces('short') == ['short']
# ---- the question as FTS5 asks it: small words off; Korean by its start, its endings off
assert index.match('How do cats purr?') == '"cats" OR "purr"', index.match('How do cats purr?')
assert index.match('고양이의 수염은') == '"고양이"* OR "수염"*', index.match('고양이의 수염은')

# ---- the bookshelf: three of pdfcat's; one locked with the vault, one with a password, one dbcat's alone, the other account's,
# all saying "harbour" too: none of them read
boats = put(boss, text_pdf([['A short note on rivers and lakes.'], ['Sailing boats rest in the harbour at dusk.', 'The harbour master counts every boat.'], ['Nothing more.']]), 'boats.pdf')
cats = put(boss, text_pdf([['Cats purr when they are content.', 'Whiskers help a cat feel its way in the dark.'], ['Kittens sleep most of the day.']]), 'cats.pdf')
soup = put(boss, text_pdf([['Onion soup: slice the onions thin.', 'Simmer them in broth for an hour.']]), 'soup.pdf')
vault = store.ingest(boss['id'], 'pdfcat', b'CCVAULT1' + os.urandom(400), 'vault.pdf', type='application/pdf', locked=True)
secret = put(boss, text_pdf([['The secret harbour of smugglers.']], password='cat'), 'secret.pdf')
alone = put(boss, text_pdf([['A harbour of dbcat alone.']]), 'alone.pdf', app='dbcat')
others = put(cat, text_pdf([['Another harbour, of the other account.']]), 'others.pdf')

got = call(boss, query='sailing boats in a harbour')
assert got['passages'][0]['file'] == boats['id'] and got['passages'][0]['page'] == 2 and 'harbour master' in got['passages'][0]['text'], got
assert files(got) == ['boats.pdf'] and got['by'] == 'words' and 'other words' in got['note'], got
assert got['searched'] == 3 and got['locked'] == 1 and got['unreadable'] == 1, got  # (the vault's said, the password's: not read)
seen = {r['object']: r['state'] for r in index._db(store).execute('select object, state from objects')}
assert seen == {boats['object']: 'ok', cats['object']: 'ok', soup['object']: 'ok', secret['object']: 'locked'}, seen  # (the vault's, dbcat's, the other's: never read)
assert files(call(boss, query='kittens'))[0] == 'cats.pdf' and call(boss, query='kittens')['passages'][0]['page'] == 2
assert files(call(cat, query='harbour')) == ['others.pdf']
assert call(boss, query='elephants')['passages'] == []
try: call(boss, query='  '); raise AssertionError('an empty question')
except ToolError as e: assert e.code == 'bad-args'
# (pdfcat's page asks the same, through its route)
r = c.get('/api/pdfcat/passages', params={'q': 'onion broth'}); assert r.status_code == 200 and r.json()['passages'][0]['file'] == soup['id'], r.text
assert c.get('/api/pdfcat/passages', params={'q': ''}).status_code == 400

# ---- by meaning: a stand-in source of embeddings that knows a few ideas; "feline" is in no PDF, but cats are
IDEAS = [{'cat', 'cats', 'feline', 'felines', 'kitten', 'kittens', 'purr', 'whiskers'}, {'boat', 'boats', 'sailing', 'harbour', 'ship', 'vessel'}, {'soup', 'onion', 'onions', 'broth', 'recipe', 'cooking'}]
asked = []
class Embed(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        asked.append((self.path, body['model'], len(body['input'])))
        out = [[sum(w in idea for w in re.findall(r'\w+', t.lower())) + 0.01 for idea in IDEAS] for t in body['input']]
        data = json.dumps({'embeddings': out}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(data))); self.end_headers(); self.wfile.write(data)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Embed); threading.Thread(target=srv.serve_forever, daemon=True).start()
assert index.embedder() is None
os.environ.update(PDFCAT_EMBED_URL=f'http://127.0.0.1:{srv.server_port}', PDFCAT_EMBED_MODEL='stand-in')
assert index.embedder().model == 'ollama:stand-in'
# (another computer's: not used unless the installer says so; the passages' text would go there)
os.environ['PDFCAT_EMBED_URL'] = 'https://embed.example/'; assert index.embedder() is None
os.environ['PDFCAT_EMBED_REMOTE'] = '1'; assert index.embedder() is not None; os.environ.pop('PDFCAT_EMBED_REMOTE')
os.environ['PDFCAT_EMBED_URL'] = f'http://127.0.0.1:{srv.server_port}'
os.environ.pop('PDFCAT_EMBED_URL')
assert call(boss, query='felines')['passages'] == []
os.environ['PDFCAT_EMBED_URL'] = f'http://127.0.0.1:{srv.server_port}'
index.EMBED_PAUSE = 0  # (quick here; the pauses themselves below)
# (a search asks for the question's vector only: the passages get theirs in the thread's run, slowly, never while someone waits)
n = len(asked); got = call(boss, query='felines'); assert sum(k for _, _, k in asked[n:]) == 1 and got['passages'] == [], (asked[n:], got)
index.run(store, seconds=30)
got = call(boss, query='felines')
assert got['by'] == 'meaning and words' and got['passages'][0]['file'] == cats['id'] and 'note' not in got, got
assert all(p == '/api/embed' and m == 'stand-in' and k <= index.EMBED_BATCH for p, m, k in asked) and sum(n for _, _, n in asked) >= 5, asked
n = len(asked); call(boss, query='a vessel'); assert sum(k for _, _, k in asked[n:]) == 1, 'only the question: the passages have theirs'
assert call(boss, query='a vessel')['passages'][0]['file'] == boats['id']
# (the source gone: by words, as before, said so)
srv.shutdown(); srv.server_close()
got = call(boss, query='kittens'); assert got['by'] == 'words' and files(got)[0] == 'cats.pdf', got
for k in ('URL', 'MODEL'): os.environ.pop(f'PDFCAT_EMBED_{k}')
# ---- askcat's embeddings (its 'embed' answer, as the account), when none is set up here; and by words while it has none
index._askcat_seen.clear(); assert call(boss, query='felines')['by'] == 'words'
by_askcat = []
def answer(user, body):
    if not body['texts']: return {'busy': 0, 'limits': {'texts': 256, 'chars': 1000000}}
    by_askcat.append((int(user['id']), len(body['texts'])))
    return {'model': 'bge-m3', 'dims': 3, 'limits': {'texts': 256, 'chars': 1000000},
            'vectors': [[sum(w in idea for w in re.findall(r'\w+', t.lower())) + 0.01 for idea in IDEAS] for t in body['texts']]}
askcat_embed[0] = answer; index._askcat_seen.clear()
assert call(boss, query='felines')['passages'] == []  # (by words, while the passages have no vectors yet: the search wakes the run for them)
index.run(store, seconds=30)
got = call(boss, query='felines'); assert got['by'] == 'meaning and words' and got['passages'][0]['file'] == cats['id'], got
assert index.embedder(boss).model == 'askcat:bge-m3' and all(u == int(boss['id']) for u, _ in by_askcat) and sum(n for _, n in by_askcat) >= 5, by_askcat
askcat_embed[0] = None; index._askcat_seen.clear(); assert call(boss, query='kittens')['by'] == 'words'

# ---- low in priority (hubcat's trial: the first index run kept a chat waiting on the same computer for minutes): askcat's embeddings
# and its chats take turns on one model's computer (a lock here); each batch small, a pause after each, and none begun while a chat is
# going (askcat says `busy`): a chat waits for one batch at most, and the run stops for it, the rest at the next
log = store.ingest(boss['id'], 'pdfcat', text_pdf([[f'Leaf {k}: zorbl quandle frimp, the {k}th of the made-up words.'] for k in range(1, 81)]), 'log.pdf', type='application/pdf')
index.run(store, seconds=30)  # (read; no vectors: no source now)
gpu, busy, calls = threading.Lock(), [0], []
def slow(user, body):
    if not body['texts']: return {'busy': busy[0], 'limits': {'texts': 256, 'chars': 1000000}}
    with gpu:
        began = time.monotonic(); time.sleep(0.25); calls.append((began, len(body['texts'])))
    return {'model': 'bge-m3', 'dims': 3, 'busy': busy[0], 'limits': {}, 'vectors': [[1.0, 0.5, 0.2] for _ in body['texts']]}
askcat_embed[0] = slow; index._askcat_seen.clear(); index.EMBED_PAUSE = 0.15
call(boss, query='zorbl')  # (asked: the run looks at this account)
running = threading.Thread(target=index.run, args=(store,), kwargs={'seconds': 60}); t0 = time.monotonic(); running.start()
while not calls and time.monotonic() - t0 < 10: time.sleep(0.02)
time.sleep(0.1)
busy[0] = 1; asked_at = time.monotonic()
with gpu: waited = time.monotonic() - asked_at; time.sleep(0.5)  # (the chat: its turn, then it answers for a while)
busy[0] = 0; chat_end = time.monotonic()
running.join(30); assert not running.is_alive()
assert waited < 0.4, f'a chat waited {waited:.2f} s for the index'
assert all(k <= index.EMBED_BATCH for _, k in calls) and len(calls) >= 2, calls
during = [b for b, _ in calls if asked_at + 0.3 < b < chat_end]; assert not during, ('begun while a chat was going', during)
busy[0] = 1; n = len(calls); got = call(boss, query='zorbl'); assert got['by'] == 'words' and len(calls) == n, got  # (askcat busy: the search by words, at once)
busy[0] = 0
n = len(calls); call(boss, query='zorbl'); index.run(store, seconds=60)  # (the rest, at the next run: each batch, then a pause)
batches = [b for b, k in calls[n:] if k > 1]; gaps = [b2 - b1 for b1, b2 in zip(batches, batches[1:])]
assert len(batches) >= 3 and all(g >= 0.25 + 0.14 for g in gaps), (gaps, calls[n:])
askcat_embed[0] = None; index._askcat_seen.clear(); index.EMBED_PAUSE = 0
store.trash(Who(boss, 'pdfcat', picks=True), log['id'])  # (out of the way of what's below)

# ---- kept current: a new version read again from the change feed (by the run), the earlier one dropped
before = boats['object']
boats = store.ingest(boss['id'], 'pdfcat', text_pdf([['Lighthouse keepers watch the rocks all night.']]), 'boats.pdf', type='application/pdf', replace=boats['id'])
assert boats['object'] != before
index.run(store, seconds=30)
seen = {r['object'] for r in index._db(store).execute('select object from objects')}
assert boats['object'] in seen and before not in seen, 'the new version read, the earlier dropped'
assert not index._db(store).execute('select 1 from passages_of where object = ?', (before,)).fetchone()
assert call(boss, query='harbour')['passages'] == [] and files(call(boss, query='lighthouse')) == ['boats.pdf']
assert index._db(store).execute("select count(*) n from passages where passages match 'harbour'").fetchone()['n'] == 1, 'the words index too (the other account\'s alone)'
# (renamed: found by its new name at once, as it's the same content)
store.rename(its, boats['id'], 'lights.pdf'); assert files(call(boss, query='lighthouse')) == ['lights.pdf']
# ---- deleted (in the trash): gone at once
store.trash(its, cats['id']); assert call(boss, query='kittens')['passages'] == []
# ---- shared with the other account for pdfcat: found by it; unshared: not
store.share(its, soup['id'], cat['id'], 'viewer', app='pdfcat')
assert files(call(cat, query='onion soup')) == ['soup.pdf']
store.unshare(its, soup['id'], cat['id']); assert call(cat, query='onion soup')['passages'] == []
# ---- locked later (a new version locked with the vault): not found, its words dropped
store.ingest(boss['id'], 'pdfcat', b'CCVAULT1' + os.urandom(500), 'soup.pdf', type='application/pdf', locked=True, replace=soup['id'])
assert call(boss, query='onion')['passages'] == []
index.run(store, seconds=30); assert soup['object'] not in {r['object'] for r in index._db(store).execute('select object from objects')}

# ---- at most 3 of one file, and the limit
many = put(boss, text_pdf([[f'Owls hunt mice in field number {i}.'] for i in range(8)]), 'owls.pdf')
put(boss, text_pdf([['Owls also nest in barns.']]), 'barns.pdf')
got = call(boss, query='owls', limit=10); assert files(got).count('owls.pdf') == 3 and 'barns.pdf' in files(got), got
assert len(call(boss, query='owls', limit=2)['passages']) == 2
# ---- the tidy: what's no file's now dropped (an account's gone)
assert others['object'] in {r['object'] for r in index._db(store).execute('select object from objects')}
r = c.delete(f"/api/core/admin/users/{cat['id']}"); assert r.status_code == 200 and not db.one('select 1 from users where id = ?', cat['id']), r.text
index.tidy(); index.run(store, seconds=30)
assert others['object'] not in {r['object'] for r in index._db(store).execute('select object from objects')}
print('all passed')
