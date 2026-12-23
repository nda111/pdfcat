"""pdfcat 2.1's plugin and the one drive (pdfcat's 80, 85), on a data folder made the 2.0 way: files kept in pdfcat/<account>/ with their
`about` (a plain PDF, one locked by pdfcat 2.0 (CCVAULT1), one with no about), for two accounts.
- The server started again over it: each is in the account's My files, in AppData/pdfcat, once (names from the about, locked ones marked
  locked and what they were locked as told, bytes as they were); one that's in My files already is that one. The files here and their
  about left as they are (copied, not moved).
- Started a third time: nothing copied again. One that failed is tried again at the next start (resumed).
- The 2.0 routes never harm a file: read as it is in the storage now; sent the 2.0 way, a new version of the same file (the same node,
  still another app's too); deleted the 2.0 way, only pdfcat's record goes, the file stays where it is. Nothing ever goes to the trash.
- Files an earlier 2.1 dev build had in pdfcat's own space (apps/pdfcat), moved into My files by corecat and merged: the records follow.
- An account deleted and the next one given its number: none of its files, names or records are the next one's; nor after a backup is put
  back. And 2.3.0 opens the database again, its files there as they were.
Run: uv run python tests/test_mover.py"""
import json, os, pathlib, shutil, tempfile, time
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
from fastapi.testclient import TestClient
from corecat import config as C
from corecat.server import create_app
import pdfcat_server.plugin as plugin

data = tempfile.mkdtemp(prefix='pdfcat-mover-')
PDF = b'%PDF-1.7\n' + b'x' * 300_000 + b'\n%%EOF\n'           # (a few blocks' worth)
LOCKED = b'CCVAULT1' + os.urandom(200_000)                       # (pdfcat 2.0's whole-file lock)
f_plain, f_locked, f_bare, f_cat = 'a' * 32, 'b' * 32, 'c' * 32, 'd' * 32


def server():
    plugin._store = None
    c = TestClient(create_app(C.load(data)), follow_redirects=False, client=('127.0.0.1', 50000))
    return c


def signed_in(c, who):
    s = TestClient(c.app, follow_redirects=False, client=('127.0.0.1', 50000 + len(who)))
    assert s.post('/api/core/login', json={'username': who, 'password': 'correct horse'}).status_code == 200
    return s


def moved(c, n, within=30):
    """The rows of what's been copied, once there are n (the copying runs in a thread as the server starts)"""
    db = c.app.state.corecat.db if hasattr(c.app.state, 'corecat') else plugin.app.core.db
    for _ in range(within * 10):
        rows = db.q('select account, file_id, node from pdfcat_moved order by account, file_id')
        if len(rows) >= n and plugin._store is not None:
            return [dict(r) for r in rows]
        time.sleep(0.1)
    raise AssertionError(f'{len(rows)} copied, not {n}')


def space(s, *folders):
    """What's in a folder of the account's My files (names from its top), files and folders: name -> node"""
    at = next(x['root']['id'] for x in s.get('/api/pdfcat/store/spaces').json()['spaces'] if x['space'] == 'files')
    for f in folders:
        at = next(n['id'] for n in s.get(f'/api/pdfcat/store?folder={at}').json()['nodes'] if n['kind'] == 'folder' and n['name'] == f)
    return {n['name']: n for n in s.get(f'/api/pdfcat/store?folder={at}').json()['nodes']}


def trashed():
    return [r['id'] for r in plugin.app.core.db.q('select id from store_nodes where trashed is not null')]


# ---- 2.0: the files kept the old way
c = server()
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
c.post('/api/core/admin/users', json={'username': 'cat', 'password': 'correct horse'})
boss, cat = signed_in(c, 'boss'), signed_in(c, 'cat')
plugin._store = None  # (2.0's server: no storage to copy into as files come)
for f, b in ((f_plain, PDF), (f_locked, LOCKED), (f_bare, PDF[:1000])):
    assert boss.put(f'/api/pdfcat/files/{f}', content=b).status_code == 200
assert boss.put(f'/api/pdfcat/files/{f_plain}/about', json={'name': '계약서.pdf', 'thumb': 'data:image/png;base64,AA=='}).status_code == 200
assert boss.put(f'/api/pdfcat/files/{f_locked}/about', json={'name': '비밀.pdf', 'mosaic': 'data:image/png;base64,AA=='}).status_code == 200
assert cat.put(f'/api/pdfcat/files/{f_cat}', content=PDF).status_code == 200
assert cat.put(f'/api/pdfcat/files/{f_cat}/about', json={'name': 'cat.pdf'}).status_code == 200
boss_id = boss.get('/api/core/me').json()['id']
folder = pathlib.Path(data) / 'pdfcat' / str(boss_id)
before = {p.name: p.read_bytes() for p in folder.iterdir()}
# (one copy failing at the next start: tried again at the one after)
ingest = None

# ---- 2.1, first start: copied in
import corecat.storage.store as S
real = S.Store.ingest
def flaky(self, uid, app, src, name, **kw):
    if pathlib.Path(src).name == f_bare:
        raise S.StoreError(500, 'a disk that hiccuped')
    return real(self, uid, app, src, name, **kw)
S.Store.ingest = flaky
c = server(); rows = moved(c, 3)
S.Store.ingest = real
boss, cat = signed_in(c, 'boss'), signed_in(c, 'cat')
assert len(rows) == 3 and f_bare not in [r['file_id'] for r in rows], rows
mine = space(boss, 'AppData', 'pdfcat')
assert set(mine) == {'계약서.pdf', '비밀.pdf'}, mine
assert boss.get(f"/api/pdfcat/store/{mine['계약서.pdf']['id']}/content").content == PDF
assert mine['비밀.pdf']['locked'] and boss.get(f"/api/pdfcat/store/{mine['비밀.pdf']['id']}/content").content == LOCKED
assert boss.get(f"/api/pdfcat/store/{mine['비밀.pdf']['id']}").json()['about'] == f'file {f_locked}'  # (for any app to open it)
assert set(space(cat, 'AppData', 'pdfcat')) == {'cat.pdf'}
# (copied, not moved: the files here and their about as they were)
assert {p.name: p.read_bytes() for p in folder.iterdir()} == before

# ---- second start: the one that failed copied now, nothing else again
c = server(); rows = moved(c, 4)
boss = signed_in(c, 'boss')
mine = space(boss, 'AppData', 'pdfcat')
assert set(mine) == {'계약서.pdf', '비밀.pdf', f'{f_bare}.pdf'}, mine  # (no about: named by its id)
assert len(space(boss, 'AppData', 'pdfcat')) == 3
# ---- third start: nothing new
c = server(); rows = moved(c, 4); time.sleep(1.5)
boss = signed_in(c, 'boss')
assert len(space(boss, 'AppData', 'pdfcat')) == 3 and len(plugin.app.core.db.q('select * from pdfcat_moved')) == 4

# ---- the 2.0 routes
listed = {f['id']: f for f in boss.get('/api/pdfcat/files').json()['files']}
assert listed[f_plain]['node'] == mine['계약서.pdf']['id'] and listed[f_plain]['about']['name'] == '계약서.pdf'
assert boss.get(f'/api/pdfcat/files/{f_plain}').content == PDF  # (kept here: as before)
# (one 2.1 put in the storage only, and told which node it is)
up = boss.post('/api/pdfcat/store/uploads', json={'name': '새것.pdf', 'size': 4, 'type': 'application/pdf', 'blocks': [[__import__('hashlib').sha256(b'%PDF').hexdigest(), 4]], 'sha256': __import__('hashlib').sha256(b'%PDF').hexdigest(), 'conflict': 'rename'}).json()
for h in up['missing']: assert boss.put(f"/api/pdfcat/store/uploads/{up['upload']}/blocks/{h}", content=b'%PDF').status_code == 200
new = boss.post(f"/api/pdfcat/store/uploads/{up['upload']}/done", json={}).json()
f_new = 'e' * 32
assert boss.put(f'/api/pdfcat/files/{f_new}/node', json={'node': new['id']}).json() == {'ok': True}
assert signed_in(c, 'cat').put(f'/api/pdfcat/files/{f_new}/node', json={'node': new['id']}).status_code in (403, 404)  # (another's node: not theirs to name)
assert boss.put(f'/api/pdfcat/files/{f_new}/about', json={'name': '새것.pdf'}).json() == {'ok': True}
listed = {f['id']: f for f in boss.get('/api/pdfcat/files').json()['files']}
assert listed[f_new]['node'] == new['id'] and listed[f_new]['about'] == {'name': '새것.pdf'}
assert boss.get(f'/api/pdfcat/files/{f_new}').content == b'%PDF'  # (from the storage)
# (sent the 2.0 way after it was copied, with bibcat using it too: a new version of the same file, bibcat's as it was)
nid, db, store = listed[f_plain]['node'], plugin.app.core.db, plugin._store
db.run("insert into store_grants (node, app, mode, at) values (?, 'bibcat', 'read', 1)", nid)
assert boss.put(f'/api/pdfcat/files/{f_plain}', content=PDF + b'more').status_code == 200
now = {f['id']: f for f in boss.get('/api/pdfcat/files').json()['files']}[f_plain]['node']
assert now == nid and boss.get(f'/api/pdfcat/store/{nid}/content').content == PDF + b'more' and not trashed()
assert len(boss.get(f'/api/pdfcat/store/{nid}/versions').json()['versions']) >= 1 and db.one("select 1 from store_grants where node = ? and app = 'bibcat'", nid)
# (saved again by a 2.1 page: an older page reads that, not the copy kept here)
store.ingest(boss_id, 'pdfcat', PDF + b'newer', 'x.pdf', type='application/pdf', replace=nid)
assert boss.get(f'/api/pdfcat/files/{f_plain}').content == PDF + b'newer'
# (locked the 2.0 way: what it was in the clear isn't left on the server as an earlier version)
assert boss.put(f'/api/pdfcat/files/{f_plain}', content=LOCKED + b'2').status_code == 200
vs = db.q('select o.locked from store_versions v join store_objects o on o.id = v.object where v.node = ?', nid)
assert boss.get(f'/api/pdfcat/store/{nid}').json()['locked'] and all(v['locked'] for v in vs), [dict(v) for v in vs]
# (a new one from a 2.0 page: the file first, its name after; called by its name in My files, and by what the person calls it from then on)
f_late = 'f' * 32
assert boss.put(f'/api/pdfcat/files/{f_late}', content=PDF + b'late').status_code == 200 and f'{f_late}.pdf' in space(boss, 'AppData', 'pdfcat')
assert boss.put(f'/api/pdfcat/files/{f_late}/about', json={'name': '늦은 이름.pdf'}).status_code == 200 and '늦은 이름.pdf' in space(boss, 'AppData', 'pdfcat')
assert boss.put(f'/api/pdfcat/files/{f_late}/about', json={'name': '책장에서 바꾼 이름.pdf'}).status_code == 200 and '늦은 이름.pdf' in space(boss, 'AppData', 'pdfcat')
# (deleted the 2.0 way: pdfcat's record goes, the files stay)
for f, n in ((f_new, new['id']), (f_plain, nid)):
    assert boss.delete(f'/api/pdfcat/files/{f}').json() == {'ok': True} and boss.get(f'/api/pdfcat/files/{f}').status_code == 404
    assert f not in [x['id'] for x in boss.get('/api/pdfcat/files').json()['files']] and store.node(n)['trashed'] is None
assert not trashed()
shutil.rmtree(data, ignore_errors=True)

# ---- from the dev server's data: an earlier 2.1 build's files in apps/pdfcat, one of them in My files too; corecat moves them, and the
# records follow the one that was merged away
data = tempfile.mkdtemp(prefix='pdfcat-mover-')
plugin.app.picks = False
c = server(); c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'}); boss = signed_in(c, 'boss'); time.sleep(0.5)
for f, b in ((f_plain, PDF), (f_locked, LOCKED)): assert boss.put(f'/api/pdfcat/files/{f}', content=b).status_code == 200
db = plugin.app.core.db; was = {r['file_id']: r['node'] for r in db.q('select * from pdfcat_moved')}
assert {plugin._store.node(n)['space'] for n in was.values()} == {'apps/pdfcat'}, was
root = plugin._store.root(1, 'files'); o = plugin._store.node(was[f_plain])['object']
db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, object, made, changed) values ('mine0', 1, 'files', ?, 'file', '내 것.pdf', 0, ?, 1, 1)", root['id'], o)
plugin.app.picks = True
c = server(); boss = signed_in(c, 'boss')
for _ in range(100):
    now = {r['file_id']: r['node'] for r in plugin.app.core.db.q('select * from pdfcat_moved')}
    if now.get(f_plain) == 'mine0': break
    time.sleep(0.1)
assert now == {f_plain: 'mine0', f_locked: was[f_locked]}, (was, now)
assert boss.get(f'/api/pdfcat/files/{f_plain}').content == PDF and boss.get(f'/api/pdfcat/files/{f_locked}').content == LOCKED
assert boss.get(f'/api/pdfcat/store/{was[f_locked]}').json()['about'] == f'file {f_locked}' and not trashed()
assert boss.delete(f'/api/pdfcat/files/{f_plain}').json() == {'ok': True} and plugin._store.node('mine0')['trashed'] is None
shutil.rmtree(data, ignore_errors=True)

# ---- the disk nearly full (the floor above what's free), at the first start after 2.0: nothing copied, nothing failing, the files read from
# here; room again: the rest go in, by the hour or at the next start, each once
def floor(n): plugin.app.core.db.set_setting('store_floor', str(n))
data = tempfile.mkdtemp(prefix='pdfcat-mover-')
c = server(); c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'}); boss = signed_in(c, 'boss'); time.sleep(0.5); plugin._store = None
for i, f in enumerate((f_plain, f_bare, f_late)): assert boss.put(f'/api/pdfcat/files/{f}', content=PDF + bytes([i])).status_code == 200
usual = plugin.app.core.store.setting('store_floor'); floor(1 << 60)
c = server(); boss = signed_in(c, 'boss'); time.sleep(1.5); copied = lambda: len(plugin.app.core.db.q('select * from pdfcat_moved'))
assert plugin._store is not None and plugin._short and not copied(), (plugin._short, copied())
for i, f in enumerate((f_plain, f_bare, f_late)): assert boss.get(f'/api/pdfcat/files/{f}').content == PDF + bytes([i])
assert len(boss.get('/api/pdfcat/files').json()['files']) == 3
# (stopped halfway: the first in, the disk full then; by the hour, the rest)
floor(usual); real, n = S.Store.ingest, []
def filling(self, *a, **kw):
    n.append(1)
    if len(n) > 1: raise S.StoreError(507, 'the server is low on disk space')
    return real(self, *a, **kw)
S.Store.ingest = filling; plugin.copy_all(plugin._store); assert copied() == 1 and plugin._short and len(n) == 2
# (one in the storage already, sent again the 2.0 way while there's no room there: not saved, and said so; what's read is as it was)
assert boss.put(f'/api/pdfcat/files/{f_plain}', content=PDF + b'lost?').status_code == 507 and boss.get(f'/api/pdfcat/files/{f_plain}').content == PDF + b'\0'
assert (pathlib.Path(data) / 'pdfcat' / '1' / f_plain).read_bytes() == PDF + b'\0'
# (one that isn't there yet: kept here, and read from here)
assert boss.put(f'/api/pdfcat/files/{f_bare}', content=PDF + b'kept').status_code == 200 and boss.get(f'/api/pdfcat/files/{f_bare}').content == PDF + b'kept'
S.Store.ingest = real; plugin.tidy()
for _ in range(100):
    if copied() == 3 and not plugin._short: break
    time.sleep(0.1)
assert copied() == 3 and not plugin._short and len(space(boss, 'AppData', 'pdfcat')) == 3
for f, end in ((f_plain, b'\0'), (f_bare, b'kept'), (f_late, b'\2')): assert boss.get(f'/api/pdfcat/files/{f}').content == PDF + end
c = server(); time.sleep(1.5); assert copied() == 3 and not plugin._short and len(space(signed_in(c, 'boss'), 'AppData', 'pdfcat')) == 3
shutil.rmtree(data, ignore_errors=True)

# ---- an account deleted, and the next one made given its number (SQLite's, until corecat 1.8.1) before the hourly tidy: nothing of the one
# before is the next one's. Each folder says whose it is (.owner: the account's key); the records are the account's only if younger than it
from corecat.db import DB
def made(c, boss, who):
    plugin.app.core.db.run("delete from settings where key = 'users_highest'")  # (from corecat 1.8.1 no number is given again: here as in a server of before)
    assert boss.post('/api/core/admin/users', json={'username': who, 'password': 'correct horse'}).status_code == 200
    s = signed_in(c, who); return s, s.get('/api/core/me').json()['id']
def rows_of(n): return [r['file_id'] for r in plugin.app.core.db.q(f'select file_id from pdfcat_moved where account = ? and {plugin.OURS}', n)]
def ids(s): return sorted(f['id'] for f in s.get('/api/pdfcat/files').json()['files'])
def key_of(n): return plugin.app.core.db.one('select space from users where id = ?', n)['space']
data = tempfile.mkdtemp(prefix='pdfcat-mover-'); root = pathlib.Path(data) / 'pdfcat'
aside = lambda body: [p for p in root.glob('*.gone') if any(f.is_file() and f.read_bytes() == body for f in p.iterdir())]
c = server(); c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'}); boss = signed_in(c, 'boss'); moved(c, 0)
assert boss.put(f'/api/pdfcat/files/{f_cat}', content=PDF).status_code == 200 and (root / '1' / '.owner').read_text() == key_of(1)
for first in ('list', 'send', 'node', 'start', 'tidy'):
    ann, n = made(c, boss, 'ann'); at = root / str(n)
    assert ann.put(f'/api/pdfcat/files/{f_plain}', content=PDF + b'ann').status_code == 200 and ann.put(f'/api/pdfcat/files/{f_plain}/about', json={'name': 'ann.pdf'}).status_code == 200 and rows_of(n) == [f_plain]
    assert boss.delete(f'/api/core/admin/users/{n}').status_code == 200 and not rows_of(n) and (at / f_plain).is_file()
    eve, m = made(c, boss, 'eve'); assert m == n, (m, n)
    if first == 'send': assert eve.put(f'/api/pdfcat/files/{f_late}', content=PDF + b'eve').status_code == 200
    if first == 'node':  # (a 2.1 page's: told which node a file of eve's is)
        nid = plugin._store.ingest(m, 'pdfcat', PDF + b'eve', 'eve.pdf', type='application/pdf')['id']; assert eve.put(f'/api/pdfcat/files/{f_late}/node', json={'node': nid}).json() == {'ok': True}
    if first == 'start': c = server(); moved(c, 1); boss, eve = signed_in(c, 'boss'), signed_in(c, 'eve'); plugin.copy_all(plugin._store)
    if first == 'tidy': plugin.tidy(); assert not (at / f_plain).exists()
    assert eve.get(f'/api/pdfcat/files/{f_plain}').status_code == 404 and not (at / f_plain).exists() and not (at / f'{f_plain}.about').exists(), first
    mine = [f_late] if first in ('send', 'node') else []
    assert ids(eve) == mine == rows_of(m), first
    if mine: assert eve.get(f'/api/pdfcat/files/{f_late}').content == PDF + b'eve'
    else: assert not any('ann' in str(r['name']) for r in plugin.app.core.db.q('select name from store_nodes where account = ?', m)), first
    assert len(aside(PDF + b'ann')) == 1, first
    plugin.tidy(); assert rows_of(m) == mine and rows_of(1) == [f_cat] and boss.get(f'/api/pdfcat/files/{f_cat}').content == PDF
    assert not plugin.app.core.db.q('select 1 from pdfcat_moved where account = ? and file_id = ?', n, f_plain)  # (ann's record: deleted)
    assert boss.delete(f'/api/core/admin/users/{m}').status_code == 200 and not rows_of(m); plugin.tidy(); assert not at.exists()
    for p in root.glob('*.gone'): shutil.rmtree(p)
# (a file still coming as its account goes, and the next one there by then: not kept)
ann, n = made(c, boss, 'ann'); keep = plugin._keep
def late(*a, **kw):
    boss.delete(f'/api/core/admin/users/{n}'); made(c, boss, 'eve'); return keep(*a, **kw)
plugin._keep = late; assert ann.put(f'/api/pdfcat/files/{f_plain}', content=PDF).status_code == 410; plugin._keep = keep
eve = signed_in(c, 'eve'); assert ids(eve) == [] and not rows_of(n)
boss.delete(f'/api/core/admin/users/{n}')
# (put aside, not deleted: whole for a week, then gone)
eve, m = made(c, boss, 'eve')
assert eve.put(f'/api/pdfcat/files/{f_late}', content=PDF + b'held').status_code == 200 and boss.delete(f'/api/core/admin/users/{m}').status_code == 200
plugin.tidy(); plugin.tidy(); assert not (root / str(m)).exists() and len(aside(PDF + b'held')) == 1, list(root.iterdir())
put = aside(PDF + b'held')[0]; put.rename(put.with_name(f'{m}.{int(time.time()) - 8 * 86400}.abcd.gone')); plugin.tidy(); assert not aside(PDF + b'held') and (root / '1' / f_cat).is_file()
# (a database without accounts, beside a folder of before: nothing's removed)
real_one = plugin.app.core.db.one; plugin.app.core.db.one = lambda sql, *a: None if sql == 'select 1 from users' else real_one(sql, *a)
(root / '99').mkdir(); plugin.tidy(); assert (root / '99').is_dir(); plugin.app.core.db.one = real_one; plugin.tidy(); assert not (root / '99').exists() and (root / '1' / f_cat).is_file()
for p in root.glob('*.gone'): shutil.rmtree(p)

# ---- a backup put back while the server runs (corecat's restore): each folder goes by whose it says it is, not by a note in the database
db = plugin.app.core.db; bak = pathlib.Path(data) / 'b'
def restore(name):
    db.restore_from(bak / name); global boss; boss = signed_in(c, 'boss')
bak.mkdir()
# R1: dave made after a backup; the older one put back (and the tidy run), then the newer: dave's folder isn't lost (put aside whole, to put back by hand)
db.backup_to(bak / 'before-dave'); dave, d = made(c, boss, 'dave'); assert dave.put(f'/api/pdfcat/files/{f_plain}', content=PDF + b'dave').status_code == 200; db.backup_to(bak / 'with-dave')
restore('before-dave'); plugin.tidy(); restore('with-dave'); assert len(aside(PDF + b'dave')) == 1 and not (root / str(d)).exists()
aside(PDF + b'dave')[0].rename(root / str(d)); dave = signed_in(c, 'dave'); plugin.tidy(); assert ids(dave) == [f_plain] and dave.get(f'/api/pdfcat/files/{f_plain}').content == PDF + b'dave'
# R2: gil made before a backup and sending a file after it; that backup put back: gil's own folder stays his
gil, g = made(c, boss, 'gil'); assert gil.put(f'/api/pdfcat/files/{f_bare}', content=PDF + b'gil').status_code == 200; db.backup_to(bak / 'with-gil')
assert gil.put(f'/api/pdfcat/files/{f_late}', content=PDF + b'gil2').status_code == 200; restore('with-gil'); plugin.tidy(); gil = signed_in(c, 'gil')
assert (root / str(g) / f_late).read_bytes() == PDF + b'gil2' and gil.get(f'/api/pdfcat/files/{f_bare}').content == PDF + b'gil' and not aside(PDF + b'gil2')
# a backup in which the number is another's: ann's then, eve's now. Put back, ann gets nothing of eve's, and eve's folder is put aside
for who in ('dave', 'gil'): boss.delete(f"/api/core/admin/users/{dict(dave=d, gil=g)[who]}")
plugin.tidy(); ann, n = made(c, boss, 'ann'); assert ann.put(f'/api/pdfcat/files/{f_plain}', content=PDF + b'ann').status_code == 200; db.backup_to(bak / 'with-ann')
boss.delete(f'/api/core/admin/users/{n}'); eve, m = made(c, boss, 'eve'); assert m == n and ids(eve) == []
assert eve.put(f'/api/pdfcat/files/{f_late}', content=PDF + b'eve').status_code == 200 and eve.put(f'/api/pdfcat/files/{f_late}/about', json={'name': 'eve.pdf'}).status_code == 200
restore('with-ann'); ann = signed_in(c, 'ann'); assert ids(ann) == [] or ids(ann) == [f_plain]; assert ann.get(f'/api/pdfcat/files/{f_late}').status_code == 404
assert len(aside(PDF + b'eve')) == 1 and not (root / str(n) / f_late).exists()
shutil.rmtree(data, ignore_errors=True)

# ---- to 2.3.1 from 2.3.0, back, and up again: the database is 2.3.0's to open each time; what's there stays the account's, and a folder
# left by an account deleted under 2.3.0 is never the next one's of its number
import subprocess, sys
old = pathlib.Path(tempfile.mkdtemp(prefix='pdfcat-230-')); (old / 'pdfcat_server').mkdir()
for f in ('__init__.py', 'plugin.py'):
    (old / 'pdfcat_server' / f).write_bytes(subprocess.run(['git', 'show', f'v2.3.0:apps/plugin/pdfcat_server/{f}'], cwd=pathlib.Path(__file__).parent, capture_output=True, check=True).stdout)
data = tempfile.mkdtemp(prefix='pdfcat-mover-'); root = pathlib.Path(data) / 'pdfcat'
OLD = """
import os, sys, json; sys.path.insert(0, sys.argv[1])
for f in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ[f] = '1'
from fastapi.testclient import TestClient
from corecat import config as C
from corecat.server import create_app
import pdfcat_server.plugin as plugin
assert plugin.__file__.startswith(sys.argv[1]), plugin.__file__
c = TestClient(create_app(C.load(sys.argv[2])), client=('127.0.0.1', 50000))
def s(who):
    t = TestClient(c.app, client=('127.0.0.1', 50001)); assert t.post('/api/core/login', json={'username': who, 'password': 'correct horse'}).status_code == 200; return t
exec(sys.argv[3])
"""
def as_230(code):
    r = subprocess.run([sys.executable, '-c', OLD, str(old), data, code], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-3000:]
    return json.loads(r.stdout.strip().splitlines()[-1])
as_230(f"""
c.post('/api/core/setup', json={{'username': 'boss', 'password': 'correct horse'}})
for w in ('ann', 'carl'): c.post('/api/core/admin/users', json={{'username': w, 'password': 'correct horse'}})
b, a, k = s('boss'), s('ann'), s('carl')
assert a.put('/api/pdfcat/files/{f_plain}', content=b'%PDF ann').status_code == 200 and a.put('/api/pdfcat/files/{f_plain}/about', json={{'name': 'ann.pdf'}}).status_code == 200
assert k.put('/api/pdfcat/files/{f_bare}', content=b'%PDF carl').status_code == 200
assert b.delete('/api/core/admin/users/3').status_code == 200
print(json.dumps(True))""")
assert (root / '3' / f_bare).is_file() and not (root / '2' / '.owner').exists()
c = server(); moved(c, 1); boss, ann = signed_in(c, 'boss'), signed_in(c, 'ann'); time.sleep(0.5)
assert (root / '2' / '.owner').read_text() == key_of(2) and ids(ann) == [f_plain] and not (root / '3').exists() and aside(b'%PDF carl')
eve, m = made(c, boss, 'eve'); assert m == 3 and ids(eve) == [] and eve.get(f'/api/pdfcat/files/{f_bare}').status_code == 404
assert eve.put(f'/api/pdfcat/files/{f_late}', content=b'%PDF eve').status_code == 200
assert plugin.app.core.db.one("select steps from app_schema where app = 'pdfcat'")['steps'] == 1
# (back to 2.3.0: it opens the database; ann's and eve's are theirs, and a new file kept)
said = as_230(f"""
a, e = s('ann'), s('eve')
assert a.put('/api/pdfcat/files/{f_new}', content=b'%PDF ann2').status_code == 200
print(json.dumps([sorted(f['id'] for f in a.get('/api/pdfcat/files').json()['files']), sorted(f['id'] for f in e.get('/api/pdfcat/files').json()['files'])]))""")
assert said == [sorted([f_plain, f_new]), [f_late]], said
# (and up again)
c = server(); moved(c, 3); ann, eve = signed_in(c, 'ann'), signed_in(c, 'eve'); time.sleep(0.5)
assert ids(ann) == sorted([f_plain, f_new]) and ids(eve) == [f_late] and ann.get(f'/api/pdfcat/files/{f_new}').content == b'%PDF ann2' and not aside(b'%PDF ann2')
shutil.rmtree(data, ignore_errors=True); shutil.rmtree(old, ignore_errors=True)
print('all passed')
