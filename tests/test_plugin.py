"""pdfcat's plugin (apps/plugin) in a CSW Studio server (corecat-server, the release pinned in pyproject.toml): found by its entry point
as the server starts, as hubcat's is; known to the server with what it answers (`open`) and the repository's version; the account's data
synced (/api/pdfcat/sync); the bookshelf's files kept as sent, each account's apart, deleted; and pdfcat's pages, for a server's own site,
once built. Run: uv run python tests/test_plugin.py"""
import json, os, pathlib, tempfile
from concurrent.futures import ThreadPoolExecutor
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
from fastapi.testclient import TestClient
from corecat import config as C
from corecat.server import create_app
import pdfcat_server.plugin as plugin

ROOT = pathlib.Path(__file__).resolve().parents[1]
version = json.loads((ROOT / 'package.json').read_text())['version']

c = TestClient(create_app(C.load(tempfile.mkdtemp())), follow_redirects=False, client=('127.0.0.1', 50000))  # (the apps installed: by entry point)
said = c.get('/api/core/hello').json(); assert said['apps'].get('pdfcat') == ['open'], said
assert plugin.app.name == 'pdfcat' and list(plugin.app.caps) == ['open']
assert plugin.app.version in (version, version.replace('-', '.')), (plugin.app.version, version)  # (2.0.0-dev as Python writes it: 2.0.0.dev0)
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
apps = {a['name']: a for a in c.get('/api/core/admin/info').json()['apps']}; assert apps.get('pdfcat', {}).get('on'), apps
assert c.get('/api/pdfcat/anything').status_code == 404
# the account's data, synced by the server's engine
assert c.get('/api/pdfcat/sync/state').status_code == 200
# OpenReview asked for a title, for the reference check: only the title sent, its notes as the check reads them, kept a while; a signed-in
# account only; nothing real asked (the answer is the test's)
sent = []
NOTE = {'id': 'n1', 'forum': 'f1', 'pdate': 1700000000000, 'content': {'title': {'value': 'Counting Whiskers at Scale'}, 'authors': {'value': ['Ilse Marrow', 'Dev Kol']}, 'venue': {'value': 'ICLR 2024 poster'}, 'venueid': {'value': 'ICLR.cc/2024/Conference'}}}
OLD = {'id': 'n2', 'forum': 'f2', 'content': {'title': 'Purring at Night', 'authors': ['Ana Vale'], 'venue': 'ICLR 2019 Poster', 'venueid': 'ICLR.cc/2019/Conference'}}  # (as the older one writes them)
real = plugin._or_get
def said_by(which, params): sent.append((which, dict(params))); return 200, {'notes': [NOTE, {'content': {}}] if which == 'newer' else [OLD]}
plugin._or_get = said_by
def openreview(title, **more): return c.get('/api/pdfcat/openreview', params={'title': title, **more})
try:
    got = openreview('Counting  Whiskers at Scale').json()
    assert got == {'works': [{'id': 'f1', 'title': 'Counting Whiskers at Scale', 'authors': ['Ilse Marrow', 'Dev Kol'], 'year': 2024, 'venue': 'ICLR 2024 poster', 'venueid': 'ICLR.cc/2024/Conference', 'doi': ''}]}, got
    assert [w for w, _ in sent] == ['newer'] and sent[0][1]['term'] == 'Counting Whiskers at Scale' and set(sent[0][1]) == {'term', 'type', 'content', 'source', 'limit'}, sent
    assert openreview('counting whiskers at scale').json() == got and len(sent) == 1  # (kept)
    assert openreview('ab').status_code == 400
    # (the older of its two asked when the newer has none called so; not for what's too new to be there; the year isn't sent)
    sent.clear(); got = openreview('Purring at night', year=2019).json()['works']
    assert [w for w, _ in sent] == ['newer', 'older'] and 'year' not in sent[1][1] and (got[0]['title'], got[0]['year'], got[0]['authors'], got[0]['id']) == ('Purring at Night', 2019, ['Ana Vale'], 'f2'), (sent, got)
    sent.clear(); openreview('Something of late', year=2025); assert [w for w, _ in sent] == ['newer'], sent
    # (no more than it allows a minute: told how long to wait, at once; nothing sent; asked again then, only what's left is)
    plugin._or_asked['older'][:] = [plugin.time.monotonic() - 40] * plugin._OR_MINUTE['older']; sent.clear()
    r = openreview('Asleep in the sun', year=2018); assert r.status_code == 429 and 15 <= r.json()['detail']['wait'] <= 22 and [w for w, _ in sent] == ['newer'], (r.text, sent)
    plugin._or_asked['older'].clear(); sent.clear(); assert openreview('Asleep in the sun', year=2018).status_code == 200 and [w for w, _ in sent] == ['older'], sent
    plugin._or_get = lambda which, params: (503, {})
    assert openreview('Another paper entirely').status_code == 502
    nobody = TestClient(c.app, follow_redirects=False, client=('127.0.0.1', 50009)); assert nobody.get('/api/pdfcat/openreview', params={'title': 'Counting Whiskers at Scale'}).status_code == 401
finally:
    plugin._or_get = real; plugin._or_asked['newer'].clear(); plugin._or_asked['older'].clear(); plugin._or_known.clear()
# the bookshelf's files: kept as they're sent (locked ones too: bytes the server can't open), listed, replaced, deleted; no one else's
f1, locked = 'a' * 32, b'CCVAULT1' + os.urandom(64)
assert c.put(f'/api/pdfcat/files/{f1}', content=b'%PDF-1.7 one').json() == {'id': f1, 'bytes': 12}
assert c.get(f'/api/pdfcat/files/{f1}').content == b'%PDF-1.7 one'
assert c.put(f'/api/pdfcat/files/{f1}', content=locked).status_code == 200 and c.get(f'/api/pdfcat/files/{f1}').content == locked
assert [{k: f[k] for k in ('id', 'bytes', 'about')} for f in c.get('/api/pdfcat/files').json()['files']] == [{'id': f1, 'bytes': len(locked), 'about': None}]
# what's said of it: beside it, written over (no history of it kept); no file, no saying
assert c.put(f'/api/pdfcat/files/{f1}/about', json={'name': '계약서.pdf'}).json() == {'ok': True}
assert c.put(f'/api/pdfcat/files/{f1}/about', json={'sealedName': {'iv': 'x', 'data': 'y'}}).json() == {'ok': True}
assert c.get('/api/pdfcat/files').json()['files'][0]['about'] == {'sealedName': {'iv': 'x', 'data': 'y'}}
assert c.put('/api/pdfcat/files/' + 'c' * 32 + '/about', json={'name': 'x'}).status_code == 404
assert c.put('/api/pdfcat/files/not-an-id', content=b'x').status_code in (400, 404) and c.put('/api/pdfcat/files/' + 'b' * 32, content=b'').status_code == 400
c.post('/api/core/admin/users', json={'username': 'cat', 'password': 'correct horse'})
other = TestClient(c.app, follow_redirects=False, client=('127.0.0.1', 50001)); other.post('/api/core/login', json={'username': 'cat', 'password': 'correct horse'})
assert other.get(f'/api/pdfcat/files/{f1}').status_code == 404 and other.get('/api/pdfcat/files').json() == {'files': []}
# (one deleted while the list is made, between being found and being looked at: the list still answered (it's there by its copy in My files))
import pathlib as _p, unittest.mock as _m
_stat = _p.Path.stat
def _gone(self, *a, **k):
    if self.name == f1 and k.get('follow_symlinks', True) and not a: raise FileNotFoundError(self)
    return _stat(self, *a, **k)
with _m.patch.object(_p.Path, 'is_file', lambda self: True), _m.patch.object(_p.Path, 'stat', _gone):
    said = c.get('/api/pdfcat/files'); assert said.status_code == 200 and [f['bytes'] for f in said.json()['files']] == [None], said.text  # (its copy in My files, as one 2.1 moved)
assert c.delete(f'/api/pdfcat/files/{f1}').json() == {'ok': True} and c.get(f'/api/pdfcat/files/{f1}').status_code == 404 and c.get('/api/pdfcat/files').json() == {'files': []}
web = plugin._web(); assert web is None or (web / 'index.html').is_file(), web
# (its pages may be framed anywhere at a server's own site: the extension's viewer over a PDF's tab; corecat 1.2.2)
assert plugin.app.framed is True
# (where its releases are: for the server's own command to tell of a newer one; corecat 1.5.0)
assert plugin.app.repo == 'nda111/pdfcat', plugin.app.repo

# what comes back is bytes to download, whatever it was said to be as it was sent: no page that could run at the server's own address
f2 = 'd' * 32; page = b'<!doctype html><script>fetch("/api/core/admin/info")</script>'
for said in ('text/html', 'Text/html', 'x/y, text/html', 'text/xml', 'image/svg+xml', 'application/pdf'):
    assert c.put(f'/api/pdfcat/files/{f2}', content=page, headers={'content-type': said}).status_code == 200
    for there in (True, False):  # (from the storage; and, the storage not started, the copy kept here)
        kept, plugin._store = plugin._store, plugin._store if there else None; r = c.get(f'/api/pdfcat/files/{f2}'); plugin._store = kept; h = r.headers
        assert r.content == page and h['content-type'] == 'application/octet-stream' and h['content-disposition'].startswith('attachment') and h['x-content-type-options'] == 'nosniff' and 'sandbox' in h['content-security-policy'] and "default-src 'none'" in h['content-security-policy'], (said, dict(h))
c.delete(f'/api/pdfcat/files/{f2}')

# no room: refused before a byte is kept, whether its length is said or not; what was there stays as it was
MB, store = 1 << 20, plugin.app.core.store; uid = plugin.app.core.db.one("select id from users where username = 'cat'")['id']; folder = plugin.files_of(plugin.app.core.db, uid)
def quota(n): plugin.app.core.db.run('update users set store_quota = ? where id = ?', n, uid)
def here(): return sum(f.stat().st_size for f in folder.iterdir() if f.name != plugin.OWNER) if folder.is_dir() else 0  # (its owner's mark aside: not counted)
def put(id, data, chunked=False): return other.put(f'/api/pdfcat/files/{id}', content=iter([data[i:i + 65536] for i in range(0, len(data), 65536)]) if chunked else data)
quota(3 * MB); g = [f'{i:032x}' for i in range(40)]; first = os.urandom(2 * MB)
for chunked in (False, True): r = put(g[0], os.urandom(4 * MB), chunked); assert r.status_code == 507 and r.json()['detail'] and not here() and not store.used(uid), (r.status_code, r.text, here())
assert put(g[0], first, True).status_code == 200 and put(g[1], os.urandom(2 * MB)).status_code == 507 and put(g[1], os.urandom(2 * MB), True).status_code == 507 and here() == 2 * MB
assert put(g[0], os.urandom(2 * MB)).status_code == 507 and other.get(f'/api/pdfcat/files/{g[0]}').content == first  # (its earlier version would stay too)
# (a file within the quota isn't counted twice for being kept here and in the storage)
assert put(g[1], os.urandom(MB // 2)).status_code == 200
# (the same content under many ids: once in the storage, but kept here each time)
small = os.urandom(MB // 4); done = [put(i, small).status_code for i in g[2:]]; assert 507 in done and here() <= 3 * MB, (done, here())
# (a name may still be given, not a big picture)
assert other.put(f'/api/pdfcat/files/{g[0]}/about', json={'name': 'x.pdf'}).status_code == 200 and other.put(f'/api/pdfcat/files/{g[0]}/about', json={'name': 'x.pdf', 'thumb': 'A' * 400_000}).status_code == 507
# (several at once don't each take the same room)
for i in g: other.delete(f'/api/pdfcat/files/{i}')
quota(store.used(uid) + 3 * MB)
with ThreadPoolExecutor(6) as pool: codes = list(pool.map(lambda i: put(i, os.urandom(MB)).status_code, g[:6]))
assert set(codes) == {200, 507} and codes.count(200) <= 3 and not list(folder.glob('*.part')) and not store._holding, (codes, store._holding)
# (the disk nearly full: refused, whatever the quota)
quota(-1); floor = store.setting('store_floor'); plugin.app.core.db.set_setting('store_floor', str(1 << 60)); assert put(g[9], b'%PDF-1.7 x').status_code == 507; plugin.app.core.db.set_setting('store_floor', str(floor)); assert put(g[9], b'%PDF-1.7 x').status_code == 200
print('all passed')
