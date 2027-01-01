"""pdfcat's plugin for the CSW Studio server.

- The account's pdfcat data, synced by the server's engine (sync=True: /api/pdfcat/sync/...): the pipelines, the signatures kept for
  reuse (locked in the browser with the user's vault password: the server can't read them), the vault's salt and check (no secret),
  and the bookshelf's list (each file's id, name (locked, if the file is), size, whether it's locked, when it was changed).
- The bookshelf's files: /api/pdfcat/files/{id} (PUT, GET, DELETE), each kept as it was sent, in the data folder's pdfcat/<account>/;
  and what's said of each (/api/pdfcat/files/{id}/about: its name and a small picture of its first page, as they are or locked), kept
  beside it and written over, never in the synced data's history: locked later, the name in the clear is gone from the server.
  A file locked in the browser comes locked (pdfcat's vault.ts): the server keeps bytes it can't open. Deleting needs no key.
- `open` on the bus ({url, mode}: a PDF at an address opened in pdfcat), answered by a pdfcat page of the account's (through the hub)
  or its extension; the server only passes it on.
- OpenReview asked for a title, for the reference check (/api/pdfcat/openreview): OpenReview answers only its own site's pages, so a
  signed-in account's page asks through its server. Only the title is sent there, by the server (as bibcat's plugin does).
It carries pdfcat's pages too (web/, put in the wheel by hatch_build.py), for a server's own site (corecat's site.py).

2.1 (pdfcat's 80, 85): the files are the person's own, in My files (corecat's storage; dbcat shows them), and pdfcat only points at them:
- As the server starts (`store_ready`), the files kept here the 2.0 way are put in, each once (`pdfcat_moved`: which file is which node):
  one that's in My files already is that one, else it's made in AppData/pdfcat (corecat's `ingest`, App(picks=True)). Copied, not
  moved: the files here and their `about` stay, so going back to 2.0.x loses nothing (they're cleaned up later). A file locked by
  pdfcat 2.0 (`CCVAULT1`, sealed whole) goes in as it is, and what it was locked as (`file <id>`) is told, so every app opens it.
- **A node may be another app's too** (a paper of bibcat's), so nothing here ever puts one in the trash: the 2.0 routes, kept for older
  pages and the extension, drop only pdfcat's own record of it as they delete, and save a new version of the same file.
- pdfcat 2.1's page works with the storage itself (`@corecat/client/files`).
- What's sent the 2.0 way is held to the account's quota and the server's free disk too (`room`), asked before a byte is kept: over
  them it's refused (507), and the page says it wasn't saved. What's given back is bytes only, never a page (corecat's `file_answer`)."""
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
try:
    import resource  # (POSIX only: the work's memory and time limits; Windows has none, and the work runs without them)
except ImportError:
    resource = None
import threading
import time
from contextlib import contextmanager, nullcontext
from importlib.metadata import PackageNotFoundError, version as _dist_version
from pathlib import Path

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, StreamingResponse

from corecat import App, File, Picture, Result, ToolError
from corecat import views as V
from corecat.served import file_answer
from corecat.storage.chunk import blocks as _cut
from corecat.storage.store import StoreError, Who


def _version():
    try:
        return _dist_version('pdfcat-server')
    except PackageNotFoundError:  # (not installed: run from the folder)
        return '0.0.0'


def _web():
    """pdfcat's build: in the wheel, pdfcat_server/web; installed editable (development, the tests), apps/web/dist beside it, once
    built; else none (pdfcat can't be opened at the server's own site, only at pdfcat.ghyeok.com)"""
    here = Path(__file__).resolve().parent
    for at in (here / 'web', here.parents[1] / 'web' / 'dist'):
        if (at / 'index.html').is_file():
            return at
    return None


ID = re.compile(r'^[0-9a-f]{32}$')  # (the browser names each file: 16 random bytes, in hex)
MAX_FILE = 300 * 1024 * 1024        # (a PDF, as big as one may well be)

# (framed: its pages at a server's own site may be shown in a frame anywhere, as at pdfcat.ghyeok.com: the extension puts its viewer
# over a PDF's own tab, file:// ones too (corecat 1.2.2, 76). The viewer reads a PDF only from its extension, by the frame's name)
app = App(name='pdfcat', version=_version(), caps=['open'], sync=True, corecat='>=1.13.0,<2', web=_web(), framed=True, repo='nda111/pdfcat', picks=True, skills='skills')


app.schema('create table if not exists pdfcat_moved (account integer not null, file_id text not null, node text not null, '
           'at real not null, primary key (account, file_id))')


_store = None  # (the storage, once the server has started it: store_ready)


def _who(user) -> Who:
    return Who(user, 'pdfcat', picks=True)


def _tag(id: str) -> str:
    """What pdfcat's bookshelf locked a file as, until files were locked the same in every app (shelf.ts)"""
    return f'file {id}'


# A record is the account's only if it's younger than the account: one older is of an account that had the number before (SQLite gave
# it again until corecat 1.8.1, and a backup put back may hold it). Such rows are never read, and are deleted (`_forget`)
OURS = 'at >= (select u.created_at from users u where u.id = pdfcat_moved.account)'


def _forget(db):
    """The records of accounts there no longer are, or of one that had the number before"""
    db.run(f'delete from pdfcat_moved where not ({OURS} is 1)')


def node_of(db, uid, id: str):
    r = db.one(f'select node from pdfcat_moved where account = ? and file_id = ? and {OURS}', int(uid), id)
    return r['node'] if r else None


def _live(store, nid):
    """The node, if it's there and not in the trash"""
    try:
        n = store.node(nid)
    except StoreError:
        return None
    return None if (not n or store.in_trash(n)) else n


def _name_of(f: Path) -> str:
    a = _about(f) or {}
    name = a.get('name') if isinstance(a.get('name'), str) else ''
    name = name.strip().replace('/', '_').replace('\\', '_')[:250]
    return name or f'{f.name}.pdf'


def _locked(f: Path) -> bool:
    with open(f, 'rb') as h:
        return h.read(8) in (b'CCVAULT1', b'PDFCATV1')


def copy_in(store, db, uid: int, f: Path):
    """One file kept here, put in the account's files (or found there already: the same content); its node (now, or before)"""
    there = node_of(db, uid, f.name)
    if there and _live(store, there):
        return there
    locked = _locked(f)
    n = store.ingest(int(uid), 'pdfcat', f, _name_of(f), type='application/pdf', locked=locked, about=_tag(f.name) if locked else None)
    db.run('insert or replace into pdfcat_moved (account, file_id, node, at) values (?, ?, ?, ?)', int(uid), f.name, n['id'], time.time())
    return n['id']


def follow(store, db):
    """The nodes known here, as they are now: one merged into another (the same content: one file) is that one's; and what pdfcat's
    locked ones were locked as, told (files from before that was kept with them)"""
    _forget(db)
    for r in db.q('select account, file_id, node from pdfcat_moved'):
        try:
            n = store.node(r['node'])
        except StoreError:
            continue  # (deleted for good)
        if n['id'] != r['node']:
            db.run('update pdfcat_moved set node = ? where account = ? and file_id = ?', n['id'], r['account'], r['file_id'])
        o = db.one('select locked from store_objects where id = ?', n['object']) if n['object'] else None
        if o and o['locked']:
            store.tag(n['id'], _tag(r['file_id']))


@app.on('store_ready')
def move_in(store):
    """As the server starts: every bookshelf file kept here the 2.0 way and not copied yet, put in the storage (each in turn; one
    failing is tried again at the next start; stopped halfway, it goes on from there)"""
    global _store
    follow(store, app.core.db)
    _store = store
    copy_all(store)


_copying = threading.Lock()
_short = False  # (stopped for want of disk: gone on with at the next start, or once there's room again: tidy)


def copy_all(store):
    """Each file kept here the 2.0 way and not in the storage yet, put in. The disk down to what the server keeps free: it stops there, the
    rest read from here meanwhile, as 2.0 does"""
    global _short
    with _copying:
        _short = _copy_all(store, app.core.db)


def _copy_all(store, db) -> bool:
    root = Path(db.path).parent / 'pdfcat'
    if not root.is_dir():
        return False
    accounts = {r['id'] for r in db.q('select id from users')}
    moved, failed, short = 0, 0, False
    for folder in sorted(root.iterdir()):
        if not folder.is_dir() or not folder.name.isdigit():
            continue
        if int(folder.name) not in accounts:  # (left by one deleted before 2.3.1, not marked: out of the way before its number's given again)
            if accounts:
                with _owning:
                    if not db.one('select 1 from users where id = ?', int(folder.name)):
                        _aside(folder)
            continue
        try:
            folder = files_of(db, folder.name)  # (one of an account before it: put aside; one of before 2.3.1: marked)
        except HTTPException:
            continue
        for f in sorted(folder.iterdir()) if folder.is_dir() else ():
            if short or not ID.match(f.name) or not f.is_file():
                continue
            try:
                if not node_of(db, int(folder.name), f.name):
                    copy_in(store, db, int(folder.name), f)
                    moved += 1
            except Exception as e:  # noqa: BLE001 (one file's trouble isn't the others')
                if isinstance(e, StoreError) and e.status == 507:
                    short = True
                    continue
                failed += 1
                print(f'pdfcat: a bookshelf file not put in the storage ({folder.name}/{f.name}): {e}')
    if moved or failed:
        print(f'pdfcat: {moved} bookshelf files put in the storage' + (f', {failed} not (tried again at the next start)' if failed else ''))
    if short:
        print('pdfcat: the disk is too full to put the rest of the bookshelf in the storage: they stay where they are, and are tried again every hour')
    return short


# Whose a folder here is: it's called by the account's number, which SQLite gave again once the newest account was deleted (until corecat
# 1.8.1), and a backup put back may have it as another's. So each folder says whose it is (OWNER: the account's own random key, users.space,
# which no other account has), and one that isn't the account's that has the number now is put aside, never read, and deleted a week later
OWNER = '.owner'
KEPT_ASIDE = 7 * 86400  # (a backup put back may bring its account back: until then an admin can put it back by hand)
_owning = threading.Lock()


def _aside(folder: Path):
    """A folder here that's nobody's, out of every account's way in one move, with when in its name: `<number>.<when>.<hex>.gone`"""
    if folder.is_dir():
        folder.rename(folder.with_name(f'{folder.name}.{int(time.time())}.{secrets.token_hex(4)}.gone'))


def _mark(folder: Path, key: str):
    part = folder / f'{OWNER}.{secrets.token_hex(4)}.part'  # (stopped halfway: an hour later, gone with the other parts: tidy)
    part.write_text(key)
    part.replace(folder / OWNER)


def _key(db, uid: int):
    """The account's own key (random): another's, once the number is another's; none, once it's deleted"""
    r = db.one('select space from users where id = ?', uid)
    return r['space'] if r else None


def files_of(db, uid, make: bool = False) -> Path:
    """The account's folder here, its own only: one of an account that had the number before, put aside first; one from before 2.3.1 (not
    marked), the account's that has the number now. `make`: made if it isn't there. 503: it can't be told or put aside, so nothing's read"""
    uid = int(uid)
    folder = Path(db.path).parent / 'pdfcat' / str(uid)
    key = _key(db, uid)
    if not key:
        raise HTTPException(503, "the account's folder can't be told apart")
    with _owning:
        try:
            if folder.is_dir():
                o = folder / OWNER
                was = o.read_text().strip() if o.is_file() else None
                if was is None:
                    _mark(folder, key)
                elif was != key:
                    _aside(folder)
                    _forget(db)
            if make and not folder.is_dir():
                folder.mkdir(parents=True)
                _mark(folder, key)
        except OSError as e:
            print(f"pdfcat: an account's folder could not be told apart or put aside ({uid}): {e}")
            raise HTTPException(503, "the account's folder can't be told apart")
    return folder


MAX_ABOUT = 512 * 1024  # (a name and a small picture, locked or not)
SMALL_ABOUT = 4096      # (a name alone: taken with no room left too, so a file can still be called something else)


def room(uid, folder: Path, more: int, but: Path | None = None):
    """Room for `more` bytes of the account's here, held till the `with` ends (507: none). `but`: the file they're in place of.
    What's kept here is in the storage as well, and counted there; but the same content sent under many ids is counted there once, and
    kept here each time: so what this folder has beyond what the storage counts is counted too."""
    here = sum(f.stat().st_size for f in folder.iterdir() if f != but and f.name != OWNER and not f.name.endswith('.part')) if folder.is_dir() else 0
    store = app.core.store
    try:
        return store.hold(int(uid), more, also=max(0, here - store.used(int(uid))))
    except StoreError as e:
        raise HTTPException(e.status, e.detail)


_turns: dict[int, threading.Lock] = {}  # (account -> whose turn it is: its files go into the storage one after another)


def _about(f: Path):
    a = f.with_name(f'{f.name}.about')
    try:
        return json.loads(a.read_text()) if a.is_file() else None
    except (OSError, ValueError):
        return None


@app.route.get('/files')
def list_files(user, db):
    """What's kept for the account: each file's id and size, and what's said of it (its name and picture, as sent: maybe locked)"""
    folder = files_of(db, user['id'])
    out, seen = [], set()
    if folder.is_dir():
        for f in sorted(folder.iterdir()):
            # (one deleted or replaced while this looks: left out, not a failed answer)
            try:
                size = f.stat().st_size if ID.match(f.name) and f.is_file() else None
            except OSError:
                size = None
            if size is not None:
                seen.add(f.name)
                out.append({'id': f.name, 'bytes': size, 'about': _about(f), 'node': node_of(db, user['id'], f.name)})
    # (those 2.1 put in the storage only: their about here, their bytes there)
    for r in db.q(f'select file_id, node from pdfcat_moved where account = ? and {OURS}', int(user['id'])):
        if r['file_id'] not in seen and (_store is None or _live(_store, r['node'])):
            out.append({'id': r['file_id'], 'bytes': None, 'about': _about(folder / r['file_id']), 'node': r['node']})
    return {'files': out}


@app.route.put('/files/{id}/about', max_body=MAX_ABOUT)
def put_about(id: str, user, body, db):
    """What's said of a file, in place of what was (a JSON object, kept as it is: the browser locks what's to be locked)"""
    f = files_of(db, user['id']) / id
    if not ID.match(id) or not (f.is_file() or node_of(db, user['id'], id)):
        raise HTTPException(404, 'no such file')
    files_of(db, user['id'], make=True)
    part, at, text = f.with_name(f'{id}.about.{secrets.token_hex(4)}.part'), f.with_name(f'{id}.about'), json.dumps(body)
    with room(user['id'], f.parent, len(text), at) if len(text) > max(SMALL_ABOUT, at.stat().st_size if at.is_file() else 0) else nullcontext():
        part.write_text(text)
        part.replace(at)
    # (a 2.0 page sends the file first, then its name: put in My files meanwhile, it's called by its number there. Called by its name now;
    # only that one, and only while it's pdfcat's alone (the store sees to that): one the person named stays as it is)
    nid = node_of(db, user['id'], id)
    n = _live(_store, nid) if (nid and _store is not None) else None
    if n and n['name'] == f'{id}.pdf' and _name_of(f) != n['name']:
        try:
            _store.rename(_who(user), nid, _name_of(f))
        except StoreError:
            pass
    return {'ok': True}


@app.route.put('/files/{id}/node')
def put_node(id: str, user, body, db):
    """Which node in the storage a bookshelf file is (pdfcat 2.1's page, having uploaded it there itself): pdfcat's own, in the
    account's reach"""
    nid = (body or {}).get('node')
    if not ID.match(id) or not isinstance(nid, str):
        raise HTTPException(400, 'a file id and a node')
    if _store is None:
        raise HTTPException(503, 'the storage isn\'t ready')
    try:
        _store.need(_who(user), nid, 'write')
    except StoreError as e:
        raise HTTPException(e.status, e.detail)
    db.run('insert or replace into pdfcat_moved (account, file_id, node, at) values (?, ?, ?, ?)', int(user['id']), id, nid, time.time())
    return {'ok': True}


@app.route.put('/files/{id}', max_body=MAX_FILE)
async def put_file(id: str, user, request, db):
    """A file, kept as it's sent (a newer one in its place: saved again from pdfcat), whole or not at all"""
    if not ID.match(id):
        raise HTTPException(400, 'a file is named by 32 hex digits')
    uid = int(user['id'])
    key, folder = _key(db, uid), files_of(db, uid, make=True)
    part, size = folder / f'{id}.{secrets.token_hex(4)}.part', 0
    said = request.headers.get('content-length', '')
    with room(uid, folder, min(int(said), MAX_FILE) if said.isdigit() else 0, folder / id) as held:
        try:
            with open(part, 'wb') as out:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_FILE:
                        raise HTTPException(413, 'the file is too big')
                    try:
                        held.upto(size)  # (its length not said, or not the true one: asked as it comes)
                    except StoreError as e:
                        raise HTTPException(e.status, e.detail)
                    out.write(chunk)
            if not size:
                raise HTTPException(400, 'an empty file')
            # (in a thread: cutting a big one takes seconds, and the server goes on answering meanwhile)
            await run_in_threadpool(_keep, db, uid, id, part, folder / id, key)
        finally:
            part.unlink(missing_ok=True)
    return {'id': id, 'bytes': size}


def _keep(db, uid: int, id: str, part: Path, f: Path, key):
    """A file that has come whole, in its place here, and in the storage"""
    with _turns.setdefault(uid, threading.Lock()):
        if not key or _key(db, uid) != key:  # (its account deleted as it came: not kept, nor the next one's of that number)
            raise HTTPException(410, 'the account is gone')
        # (sent the 2.0 way (an older page, the extension): a new version of the file it is in the storage, whoever else has it too. In the
        # storage first: that's what's read from then on, so not put there, it isn't saved, and what was here stays)
        before = node_of(db, uid, id) if _store is not None else None
        if before and _live(_store, before):
            locked = _locked(part)
            try:
                _store.ingest(uid, 'pdfcat', part, _name_of(f), type='application/pdf', locked=locked, about=_tag(id) if locked else None, replace=before)
                # (locked now: its earlier versions in the clear go (ingest sees to it); its name stays as 2.0 has it, readable: that's what 2.0
                # keeps beside it anyway. Saved from 2.1, it's locked with the content)
            except StoreError as e:
                raise HTTPException(e.status, e.detail)
            part.replace(f)
            return
        # (not there yet, or in the trash, or deleted: put in; not taken, it's kept and read here all the same, and put in later: copy_all)
        part.replace(f)
        if _store is not None:
            try:
                copy_in(_store, db, uid, f)
            except Exception as e:  # noqa: BLE001
                print(f'pdfcat: a bookshelf file not put in the storage ({id}): {e}')


@app.route.get('/files/{id}')
def get_file(id: str, user, db):
    f = files_of(db, user['id']) / id
    if not ID.match(id):
        raise HTTPException(404, 'no such file')
    media_type, headers = file_answer(download=True)
    headers = {**headers, 'Cache-Control': 'private, no-cache'}
    # (as it is in the storage: saved again by 2.1, or from another app, the copy kept here is of before; that one only if it isn't there
    # (in the trash, deleted, or the storage not started))
    nid = node_of(db, user['id'], id)
    if nid and _store is not None and _live(_store, nid):
        try:
            o = _store.object_of(_who(user), nid)
            return StreamingResponse(_store.read(o), media_type=media_type, headers={**headers, 'Content-Length': str(o['size'])})
        except StoreError:
            pass
    if not f.is_file():
        raise HTTPException(404, 'no such file')
    return FileResponse(f, media_type=media_type, headers=headers)


@app.route.delete('/files/{id}')
def delete_file(id: str, user, db):
    if not ID.match(id):
        raise HTTPException(400, 'a file is named by 32 hex digits')
    f = files_of(db, user['id']) / id
    f.unlink(missing_ok=True)
    f.with_name(f'{id}.about').unlink(missing_ok=True)
    # (the file itself stays in the storage: the person's, maybe another app's too. It's deleted in dbcat)
    db.run('delete from pdfcat_moved where account = ? and file_id = ?', int(user['id']), id)
    return {'ok': True}


@app.on('tidy')
def tidy():
    """Every hour: the files of accounts there no longer are, put aside, and deleted a week later; and parts of files whose sending stopped halfway"""
    db = app.core.db
    root = Path(db.path).parent / 'pdfcat'
    if not db.one('select 1 from users'):  # (no accounts at all: a new database beside an old folder, say. Nothing's removed)
        return
    _forget(db)
    if not root.is_dir():
        return
    for folder in list(root.iterdir()):
        if folder.name.endswith('.gone'):
            when = folder.name.split('.')[1]
            if when.isdigit() and int(when) < time.time() - KEPT_ASIDE:
                shutil.rmtree(folder, ignore_errors=True)
            continue
        if not (folder.is_dir() and folder.name.isdigit()):
            continue
        # (asked for each as it comes: an account may be made meanwhile)
        if not db.one('select 1 from users where id = ?', int(folder.name)):
            with _owning:  # (and asked again there: one made meanwhile has made its folder within it)
                if not db.one('select 1 from users where id = ?', int(folder.name)):
                    _aside(folder)
            continue
        try:
            folder = files_of(db, folder.name)
        except HTTPException:
            continue
        if folder.is_dir():
            for part in folder.glob('*.part'):  # (not one being sent now: an hour old)
                if part.stat().st_mtime < time.time() - 3600:
                    part.unlink(missing_ok=True)
    if _short and _store is not None and not _copying.locked():  # (by itself: it may take long)
        threading.Thread(target=copy_all, args=(_store,), daemon=True).start()


# ---- OpenReview, for the reference check (a page can't ask it itself: it answers only openreview.net's pages)
# It has two: the newer has what came since about 2023 (and older works put in since), the older one the conferences before (ICLR 2013 to 2023)
_OR_TEST = os.environ.get('PDFCAT_OPENREVIEW_URL')  # (another address for both, only for tests)
OPENREVIEW = _OR_TEST or 'https://api2.openreview.net/notes/search'
OPENREVIEW_OLDER = _OR_TEST or 'https://api.openreview.net/notes/search'
_OR_MINUTE = {'newer': 20, 'older': 5}  # (questions a minute, as each allows)
_OR_KEPT, _OR_SINCE = 24 * 3600, 2024  # (answers kept a day; from this year on, nothing new is in the older one)
_or_lock, _or_asked, _or_known = threading.Lock(), {'newer': [], 'older': []}, {}  # (when each was asked; (which, title) -> when, works)


def _or_get(which: str, params: dict) -> tuple[int, dict]:
    """OpenReview's search asked (the standard library's: nothing more installed); its status and its answer"""
    import urllib.error
    import urllib.parse
    import urllib.request
    q = urllib.request.Request(f'{OPENREVIEW if which == "newer" else OPENREVIEW_OLDER}?{urllib.parse.urlencode(params)}', headers={'User-Agent': 'pdfcat-server', 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(q, timeout=10) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        return e.code, {}


def _value(c: dict, key: str):
    v = c.get(key)
    return v.get('value') if isinstance(v, dict) else v


def _or_work(n: dict) -> dict | None:
    """One of its notes as the check reads a work: title, people, year, venue, and where it is"""
    c = n.get('content') or {}
    title = _value(c, 'title')
    if not isinstance(title, str) or not title.strip():
        return None
    venue = _value(c, 'venue') or ''
    years = re.findall(r'\b(?:19|20)\d\d\b', venue)
    when = n.get('pdate') or n.get('odate') or n.get('cdate')
    year = int(years[-1]) if years else (time.gmtime(when / 1000).tm_year if isinstance(when, (int, float)) else None)
    html = _value(c, 'html') or ''
    doi = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', html) if re.match(r'^https?://(?:dx\.)?doi\.org/10\.', html or '') else ''
    authors = [a for a in (_value(c, 'authors') or []) if isinstance(a, str)]
    return {'id': n.get('forum') or n.get('id'), 'title': title.strip(), 'authors': authors, 'year': year, 'venue': venue, 'venueid': _value(c, 'venueid') or '', 'doi': doi}


def _or_turn(which: str):
    """One more question to it, if it allows one now; else 429 with how many seconds until it does (`wait`: the page asks again then, as
    the hub waits only so long for an answer)"""
    with _or_lock:
        now, asked = time.monotonic(), _or_asked[which]
        asked[:] = [t for t in asked if now - t < 61]
        if len(asked) >= _OR_MINUTE[which]:
            raise HTTPException(429, {'wait': int(asked[0] + 61 - now) + 1})
        asked.append(now)


def _or_works(which: str, title: str) -> list[dict]:
    key = (which, title.lower())
    had = _or_known.get(key)
    if had and time.time() - had[0] < _OR_KEPT:
        return had[1]
    _or_turn(which)
    try:
        status, said = _or_get(which, {'term': title, 'type': 'terms', 'content': 'title', 'source': 'forum', 'limit': 8})
    except (OSError, ValueError):
        raise HTTPException(502, 'openreview')
    if status != 200:
        raise HTTPException(429 if status == 429 else 502, 'openreview')
    works = [w for w in (_or_work(n) for n in (said.get('notes') or [])) if w]
    if len(_or_known) > 2000:
        _or_known.clear()
    _or_known[key] = (time.time(), works)
    return works


@app.route.get('/openreview')
async def openreview(user, title: str = '', year: int = 0):
    """Works OpenReview has of a title, as the check reads them: at most 8 of each of its two. The older one is asked only if the newer has
    none called so, and the work (cited as of `year`, if known; it isn't sent there) may be old enough. 502: it didn't answer; 429: too many"""
    title = re.sub(r'\s+', ' ', title).strip()[:300]
    if len(title) < 4:
        raise HTTPException(400, 'title')

    def same(a: str):
        return re.sub(r'[\W_]+', '', a.lower())

    def asked():
        newer = _or_works('newer', title)
        if year >= _OR_SINCE or any(same(w['title']) == same(title) for w in newer):
            return newer
        return _or_works('older', title) + newer
    return {'works': await run_in_threadpool(asked)}


# ---------- tools for askcat (corecat 1.10) ----------
# The bookshelf, as a tool sees it: the PDFs pdfcat may read for the account (opened in pdfcat, kept in its own AppData, or shared
# with the person for pdfcat), never the rest of My files, which pdfcat only looks through when the person picks one. Reading the pages'
# text is askcat's (read_page gives the file); what needs the PDF itself (counting its pages, searching it, its outline, its notes, and
# changing it) is done by PDFium in a process of its own, with limits (pdfwork.py), never in the server. A change is saved as a new
# version of the file, as pdfcat's own Save does, so it's undone in dbcat; what's made new (extract, merge) goes beside the file.
LISTED_MOST = 200                 # (files a list gives, the latest changed first)
PAGES_WORDS = 'Which pages: "all" (if none), "odd", "even", or numbers ("3", "2-5", "1,4"); the page in sight by its number. Use odd/even rather than listing page numbers'
PAGES_AT_ONCE = 10                # (pages read_page gives at once, at most)
DRAWN_AT_ONCE = 4                 # (pages render_page draws at once, at most: corecat's pictures in a result)
DRAWN_WIDTH = (1024, 2048)        # (render_page: pixels wide, by default and at most)
WORK_MOST = 200 * 1024 * 1024     # (bytes of PDF one piece of work reads, in all)
SEARCHED_MOST = 30                # (files a search of the whole bookshelf looks in, the latest changed first)
WORK_MEMORY = 1536 << 20          # (bytes of memory the work may take)
_pages: dict[str, int | None] = {}  # (an object's pages: objects never change, so once counted, known)
TOUCHES = {'en': 'your pdfcat bookshelf', 'ko': 'pdfcat 책장'}
TOUCHES_CHANGE = {'en': 'your PDFs in dbcat (a new version of each, or a new file)', 'ko': 'dbcat의 PDF (새 버전, 또는 새 파일)'}


def _limits(seconds):
    def set_them():
        if resource is None:
            return
        try:
            resource.setrlimit(resource.RLIMIT_AS, (WORK_MEMORY, WORK_MEMORY))
            resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds + 1))
        except Exception:  # noqa: BLE001
            pass
    return set_them


@contextmanager
def _work(store, op: str, objects: list, seconds: int = 15, out: bool = False, **job):
    """The work done on these objects' bytes, in its own process: (its answer, the path of the PDF it made if `out`, else the folder
    it may write pictures to, gone after). ToolError as it says, or if it couldn't (too big, too long)"""
    if sum(o['size'] for o in objects) > WORK_MOST:
        raise ToolError('too-big', f'More than {WORK_MOST // 2 ** 20} MB of PDF at once: too big to work on here.')
    with tempfile.TemporaryDirectory(prefix='pdfcat-work-') as tmp:
        paths = []
        for i, o in enumerate(objects):
            p = Path(tmp) / f'{i}.pdf'
            with open(p, 'wb') as h:
                for piece in store.read(o):
                    h.write(piece)
            paths.append(str(p))
        made = Path(tmp) / 'made.pdf'
        job = {'op': op, 'in': paths, 'dir': tmp, **({'out': str(made)} if out else {}), **job}
        try:
            r = subprocess.run([sys.executable, '-I', '-m', 'pdfcat_server.pdfwork'], input=json.dumps(job).encode(), timeout=seconds,
                               capture_output=True, preexec_fn=_limits(seconds) if os.name == 'posix' else None)
            said = json.loads(r.stdout.decode() or 'null')
        except subprocess.TimeoutExpired:
            raise ToolError('timeout', 'The PDF took too long to work on.') from None
        except (OSError, ValueError):
            said = None
        if not isinstance(said, dict):
            raise ToolError('failed', 'The PDF could not be worked on (too big, or broken).')
        if 'error' in said:
            raise ToolError(said['error'], said.get('message', ''))
        if out and not made.is_file():
            raise ToolError('failed', 'The PDF could not be made.')
        yield said['ok'], made if out else Path(tmp)


def _count(store, objects: list[dict]):
    """The pages of these (unlocked) objects, counted together and kept in _pages; one that can't be read: None"""
    todo = [o for o in objects if o['id'] not in _pages and not o['locked']]
    todo, size = [o for o in todo if o['size'] <= WORK_MOST], 0
    while todo:
        part = []
        while todo and size + todo[0]['size'] <= WORK_MOST:
            size += todo[0]['size']
            part.append(todo.pop(0))
        size = 0
        try:
            with _work(store, 'count', part, seconds=8) as (said, _):
                for o, n in zip(part, said):
                    _pages[o['id']] = n if isinstance(n, int) and n > 0 else None
        except ToolError:
            return  # (said as not known: tried again the next time)


def _shelf(store, user, most: int = LISTED_MOST) -> list:
    """The PDFs pdfcat reads for the account, not in the trash, the latest changed first (`most` of them): each its node and object"""
    if store is None:
        raise ToolError('not-found', 'There is no storage on this server.')
    who, uid = _who(user), int(user['id'])
    pdf = "(o.type = 'application/pdf' or (n.name_locked = 0 and lower(n.name) like '%.pdf'))"
    rows = store.db.q(f"select n.*, o.size, o.locked, o.type from store_nodes n join store_objects o on o.id = n.object "
                      f"where n.kind = 'file' and n.trashed is null and {pdf} and (n.account = ? or n.id in "
                      f"(select node from store_shares where user_id = ? and app = 'pdfcat')) order by n.changed desc", uid, uid)
    out = []
    for r in rows:
        if len(out) >= most:
            break
        if not store.in_trash(r) and store.may(who, r, 'read'):
            out.append(dict(r))
    return out


def _name_shown(r) -> str:
    return '' if r['name_locked'] else r['name']


def _matched(rows, asked: str) -> list:
    """The rows of that id or name: exactly, then in any case, then as a person or a model says it ("Paper.pdf (LoRA)", "Paper"
    without .pdf; only if that's one file)"""
    found = [r for r in rows if r['id'] == asked] or [r for r in rows if not r['name_locked'] and r['name'] == asked] or \
        [r for r in rows if not r['name_locked'] and r['name'].casefold() == asked.casefold()]
    if not found:
        bare = lambda n: re.sub(r'\.pdf$', '', re.sub(r'\s*\([^()]*\)\s*$', '', n.strip()), flags=re.I).strip().casefold()
        loose = [r for r in rows if not r['name_locked'] and bare(asked) and bare(r['name']) == bare(asked)]
        found = loose if len(loose) == 1 else []
    return found


def _unopened(store, user) -> list:
    """The PDFs of the person's My files pdfcat may look at but hasn't been given (never opened in pdfcat): a change card may give
    one to pdfcat, as opening it would (the user, 2026-12-29); pdfcat's tools read none of them till then"""
    who, uid = _who(user), int(user['id'])
    pdf = "(o.type = 'application/pdf' or (n.name_locked = 0 and lower(n.name) like '%.pdf'))"
    rows = store.db.q(f"select n.*, o.size, o.locked, o.type from store_nodes n join store_objects o on o.id = n.object where n.kind = 'file' "
                      f"and n.trashed is null and n.account = ? and {pdf} order by n.changed desc", uid)
    return [dict(r) for r in rows if not store.in_trash(r) and store.may(who, r, 'look') and not store.may(who, r, 'read')]


# ---- a PDF open in pdfcat, by its handle ("open:<its id there>", as the page tells askcat with what the person is looking at):
# whatever it came from (dbcat, the device, a link), changed where it's open by every change tool, never saved here; its text read
# there (read_page). The user, 2026-12-31: "dbcat에 저장되지 않은 것도 워크스페이스에서 바로 수정할 수 있어야지"
HANDLE_GONE = 'That document is no longer open in pdfcat (it was closed): ask about one that is open, by its handle or its name.'


def _is_handle(asked) -> bool:
    return str(asked or '').strip().startswith('open:')


def _open_doc(user, handle: str, pages=()) -> dict:
    """The open document of that handle, as its page says: {name, pages, texts}; ToolError if no page has it open"""
    got = _ask_page(user, 'open_doc', {'file': str(handle).strip(), 'pages': list(pages)}, 15)
    if not got or not got.get('open'):
        raise ToolError('not-found', HANDLE_GONE)
    return got


def _handle_r(user, handle: str) -> dict:
    """A handle's document as a row of the bookshelf would be, for the tools' words (never for the store)"""
    got = _open_doc(user, handle)
    return {'id': str(handle).strip(), 'object': None, 'name': str(got.get('name') or 'document.pdf'), 'name_locked': 0, 'open_pages': int(got.get('pages') or 0)}


def _find(store, user, asked, giving: bool = False) -> dict:
    """The bookshelf's file of that id or name (_matched), unlocked; ToolError if none, two, or locked. `giving` (a change's card and
    run): one of the person's PDFs in dbcat not given to pdfcat yet is found too, marked `to_give` (see _given). A handle: its
    document open in pdfcat (a change's card and run), or, for a tool that reads files in dbcat, a word on what to use instead"""
    if _is_handle(asked):
        if giving:
            return _handle_r(user, asked)
        raise ToolError('not-found', f'{str(asked).strip()} is a PDF open in pdfcat only, not in dbcat: read its text with read_page, and '
                        'change it with any change tool (it is changed where it is open). This tool reads PDFs in dbcat only.')
    asked, shelf = str(asked).strip(), _shelf(store, user)
    found = _matched(shelf, asked)
    if not found and (others := _matched(_unopened(store, user), asked)):
        if not giving:
            raise ToolError('not-found', f'{asked!r} is in the person\'s dbcat files but hasn\'t been opened in pdfcat, so pdfcat can\'t read it yet. '
                            'Use pdfcat\'s open tool on it first (the person is asked, and it is opened in pdfcat), then read it.')
        found = [{**r, 'to_give': True} for r in others]
    if not found:
        raise ToolError('not-found', f'No PDF on the bookshelf has the id or name {asked!r}. List the PDFs on the bookshelf to see their names.')
    if len(found) > 1:
        raise ToolError('bad-args', f'More than one PDF is called {asked!r}: give its id instead. ' +
                        ', '.join(f"{r['id']} ({r['size']} bytes)" for r in found[:10]))
    r = found[0]
    if r['locked']:
        raise ToolError('locked', "It is locked with the person's vault: open it in pdfcat to read or change it.")
    return r


def _given(store, user, asked, mode: str = 'write') -> dict:
    """The file a change works on, found as its card found it: one in dbcat not given to pdfcat yet is given now (corecat's pick, as
    opening it in pdfcat does), the person having approved the card that said so. It stays given when the change is undone"""
    r = _find(store, user, asked, giving=True)
    if _is_handle(asked):
        return r
    if r.pop('to_give', False):
        try:
            store.pick(_who(user), r['id'], mode)
        except StoreError as e:
            raise ToolError('not-allowed', f'It could not be given to pdfcat: {e.detail}') from None
    return r


def _giving(card):
    """A change's card, with a line for each of its files in dbcat not given to pdfcat yet: approving it gives them to pdfcat"""
    def said(user, args, lang):
        out = card(user, args, lang)
        asked = list(args.get('files') or []) or ([args['file']] if args.get('file') else [])
        given = [r for r in (_find(_the_store(), user, a, giving=True) for a in asked) if r.get('to_give')]
        if not given:
            return out
        names = ', '.join(f'"{_name_shown(r)}"' for r in given)
        if _ko(lang):
            more = f' {names}은(는) dbcat에만 있고 pdfcat에서 연 적이 없어, 허용하면 pdfcat에서 연 것처럼 pdfcat에 맡깁니다.'
        else:
            more = f' {names} {"is" if len(given) == 1 else "are"} in dbcat and not opened in pdfcat yet: allowing this gives {"it" if len(given) == 1 else "them"} to pdfcat, as opening {"it" if len(given) == 1 else "them"} there would.'
        if isinstance(out, V.Card):
            out.text += more
            return out
        return out + more
    return said


def _object(store, r):
    return store.db.one('select * from store_objects where id = ?', r['object'])


def _pages_asked(said, most: int | None = PAGES_AT_ONCE, every: int | None = None, keep_order=False) -> list[int]:
    """"3", "3-5", "1,4,7-8" (or "all", if `every` pages there are) as page numbers from 1, none twice (in the order said if
    `keep_order`, else sorted); ToolError if it isn't that, or more than `most`"""
    said = str(said).strip().lower()
    if said in ('all', '*') and every:
        out = list(range(1, every + 1))
    elif said in ('odd', 'even') and every:
        out = list(range(1 if said == 'odd' else 2, every + 1, 2))
    elif said in ('this', 'this page', 'here', 'current'):
        raise ToolError('bad-args', 'Give the page in sight by its number: what the person is looking at says it ("page 7 of 12").')
    else:
        out = []
        for part in said.replace(' ', '').replace('–', '-').split(','):
            a, dash, b = part.partition('-')
            if not a.isdigit() or (dash and not b.isdigit()) or int(a) < 1 or (dash and int(b) < int(a)):
                raise ToolError('bad-args', f'pages is {"all, odd, even, or " if every else ""}like "3", "3-5" or "1,4": not {said!r}.')
            for n in range(int(a), int(b if dash else a) + 1):
                if n not in out:
                    out.append(n)
                if most and len(out) > most:
                    raise ToolError('too-big', f'At most {most} pages at once: ask for fewer.')
    return out if keep_order else sorted(out)


def _span(pages: list[int]) -> str:
    """[1, 2, 3, 7] as "1-3, 7\""""
    out, i = [], 0
    while i < len(pages):
        j = i
        while j + 1 < len(pages) and pages[j + 1] == pages[j] + 1:
            j += 1
        out.append(str(pages[i]) if i == j else f'{pages[i]}-{pages[j]}')
        i = j + 1
    return ', '.join(out)


def _pages_of(store, r) -> int | None:
    o = _object(store, r)
    _count(store, [o])
    return _pages.get(o['id'])


def _put(store, user, path: Path, *, replace: dict | None = None, parent: str | None = None, name: str = '', type: str = 'application/pdf') -> dict:
    """A PDF made here, sent in as pdfcat's page would send it (held to the account's quota, as pdfcat): a new version of `replace`
    (if it's still the version worked on: a newer one meanwhile, a conflict), or a new file in `parent` (where pdfcat may put it; else
    its AppData)"""
    who, size = _who(user), path.stat().st_size
    with open(path, 'rb') as h:
        pieces = list(_cut(h.read, size))
    whole = hashlib.sha256()
    for _, b in pieces:
        whole.update(b)
    try:
        if parent is not None:
            try:
                store.need(who, parent, 'put')
            except StoreError:
                parent = None
        up = store.begin(who, replace=replace['id'] if replace else None, base=replace['object'] if replace else None, parent=parent,
                         name=name, size=size, type=type, sha256=whole.hexdigest(), blocks=[[x, len(b)] for x, b in pieces],
                         conflict='rename')
        need = set(up['missing'])
        for x, b in pieces:
            if x in need:
                store.put_block(who, up['upload'], x, b)
                need.discard(x)
        return store.finish(who, up['upload'])
    except StoreError as e:
        if e.status == 409:
            raise ToolError('busy', 'The file changed meanwhile: read it again, then try again.') from None
        if e.status == 507:
            raise ToolError('too-big', 'There is no room for it: the account is over its storage quota, or the disk is full.') from None
        if e.status in (403, 404):
            raise ToolError('not-allowed', 'pdfcat may not save to that file (it was shared to read only?): make a new PDF of its pages instead, beside it.') from None
        raise ToolError('failed', f'It was not saved ({e.detail}).') from None


def _undoable(call, en: str, ko: str):
    """One step (corecat 1.12): what a change tool did, undone at once by askcat's Undo or pdfcat_undo, and done again"""
    return call.core.step(call, label={'en': en, 'ko': ko})


def _version_made(step, r, n):
    """A file's new version, as a change: which it was and which it's made"""
    step.undo({'kind': 'version', 'file': r['id'], 'before': r['object'], 'after': n['object']})


def _file_made(step, n):
    step.undo({'kind': 'file', 'file': n['id'], 'object': n['object']})


# ---- a file open in the person's pdfcat page (the user, 2026-12-31): askcat's change is made there instead, in the document open in
# the workspace as the person's own would be (with what they changed and haven't saved), unsaved, one step back with Undo there, saved
# when they save it (apps/web/src/ask-open.ts, page-tools.ts' open_change). Only a file not open there is saved as a new version
OPEN_SAID = ('pdfcat에 열린 문서에 바로 반영합니다(저장은 직접 저장할 때 됩니다).', 'in the document open in pdfcat (saved when you save it there).')
_SAVED_SAID = ((' 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.', ' ' + OPEN_SAID[0]), ('saved as a new version. The earlier version stays in dbcat.', OPEN_SAID[1]),
               (' 새 버전으로 저장합니다.', ' ' + OPEN_SAID[0]), ('saved as a new version.', OPEN_SAID[1]))


def _ask_page(user, what: str, body: dict, seconds: float):
    """The open pdfcat page's answer; None if there's none to ask, or it didn't answer (or knows no such word: an older page)"""
    core = app.core
    if core is None or not hasattr(core, 'on_page'):
        return None
    try:
        return core.on_page(user, 'pdfcat', what, body, seconds=seconds)
    except core.PageError as e:
        if e.code in ('no-page', 'timeout', 'no-tool'):
            return None
        raise ToolError(e.code if e.code in ('bad-args', 'not-found', 'busy') else 'failed', e.message) from None


def _is_open(user, r) -> bool:
    try:
        return bool((_ask_page(user, 'is_open', {'file': r['id'], 'object': r['object']}, 4) or {}).get('open'))
    except ToolError:
        return False


def _open_now(user, asked) -> bool:
    if _is_handle(asked):
        return True
    try:
        r = _find(_the_store(), user, asked, giving=True)
    except ToolError:
        return False
    return not r.get('to_give') and _is_open(user, r)


def _asks_unless_open(user, args) -> bool:
    """A light tool's per-call hook (corecat 1.13): light, done at once, only on a document open in a pdfcat window the person is using
    (a handle's, or the file's there); on a file that isn't open (it would write a new version in dbcat) it asks, as a change does.
    An error here: it asks too (corecat's)"""
    return not _open_now(user, args.get('file'))


def _where_said(said: str, user, asked) -> str:
    """A change card's words: "in the document open in pdfcat" if the file is open there now, rather than saved as a new version"""
    try:
        r = _find(_the_store(), user, asked, giving=True)
    except ToolError:
        return said
    if not _is_handle(asked) and (r.get('to_give') or not _is_open(user, r)):
        return said
    for was, now in _SAVED_SAID:
        if was in said:
            return said.replace(was, now, 1)
    return said


def _here(call, r, op: dict, en: str, ko: str, done: str):
    """The change made in the document open in pdfcat, if the file is open there: what's said back, a step its page undoes; None if
    it isn't open there (nothing done), and the tool saves a new version as before. `done`: what was done, the name where {name} is"""
    got = _ask_page(call.user, 'open_change', {'file': r['id'], 'object': r['object'], 'op': op}, 20)
    change = (got or {}).get('change')
    if not isinstance(change, dict) or not change.get('id'):
        if _is_handle(r['id']):
            raise ToolError('not-found', HANDLE_GONE)
        return None
    with _undoable(call, en, ko) as step:
        step.undo({'kind': 'open', 'file': r['id'], 'id': str(change['id'])})
    name = _name_shown(r)
    for k in ('changed', 'removed'):
        done = done.replace('{' + k + '}', str(got.get(k, 0)))
    out = Result(done.replace('{name}', f'"{name}"') + ' in the document open in pdfcat, not saved yet: it is saved when the person saves it, '
                 'as their own changes are. Undo takes it back.', data={'file': r['id'], 'name': name, 'pages': got.get('pages'), 'saved': False})
    if got.get('over'):
        out.data['marked'] = got['over']
    if got.get('note'):
        out.text = out.text.replace(' in the document open in pdfcat', f' ({got["note"]})', 1)
    for k in ('changed', 'removed'):
        if k in got:
            out.data[k] = got[k]
    return _undone_by(step, out)


PAGE_KINDS = ('open', 'made', 'pipelines')  # (undone by the pdfcat window that made them: ask-open.ts)


@app.undo
def undo_steps(user, changes, direction):
    """A step undone (its file's version before put back; a file made, put in the trash) or done again; one changed since is left"""
    store, who, done, skipped = _the_store(), _who(user), 0, []
    if opens := [c for c in changes if isinstance(c, dict) and c.get('kind') in PAGE_KINDS]:
        # (made in the document open in pdfcat: undone there, by its page)
        try:
            got = _ask_page(user, 'undo', {'changes': opens, 'direction': direction}, 20)
        except ToolError as e:
            got = {'done': 0, 'skipped': [{'id': str(c.get('file', '')), 'why': e.message[:200]} for c in opens]}
        if got is None:
            got = {'done': 0, 'skipped': [{'id': str(c.get('file', '')), 'why': 'pdfcat is not open: it is undone there with Undo (Ctrl+Z)'} for c in opens]}
        done += int(got.get('done') or 0)
        skipped += [x for x in got.get('skipped') or [] if isinstance(x, dict)]
        changes = [c for c in changes if c not in opens]
    for c in changes:
        try:
            n = store.node(c['file'])
            if c['kind'] == 'version':
                now, to = (c['after'], c['before']) if direction == 'undo' else (c['before'], c['after'])
                if n['object'] != now or n['trashed'] is not None:
                    skipped.append({'id': c['file'], 'why': 'changed since'})
                    continue
                store.restore_version(who, c['file'], to)
            elif c['kind'] == 'give':
                # (open: given to pdfcat, taken back; again, given again)
                if direction == 'undo':
                    if not store.may(who, n, 'read'):
                        skipped.append({'id': c['file'], 'why': 'not given now'})
                        continue
                    store.ungrant(who, c['file'], 'pdfcat')
                else:
                    store.pick(who, c['file'], c.get('mode', 'write'))
            elif c['kind'] == 'file':
                gone = store.in_trash(n)
                if n['object'] != c['object'] or gone != (direction == 'redo'):
                    skipped.append({'id': c['file'], 'why': 'changed since'})
                    continue
                (store.trash if direction == 'undo' else store.restore)(who, c['file'])
            else:
                skipped.append({'id': str(c.get('file', '')), 'why': 'not known'})
                continue
            done += 1
        except StoreError as e:
            skipped.append({'id': str(c.get('file', '')), 'why': str(e.detail)[:200] if getattr(e, 'detail', None) else 'not there now'})
    return {'done': done, 'skipped': skipped}


def _saved(r, before: int | None, now: int, done: str) -> Result:
    name = _name_shown(r)
    return Result(f'{done} "{name}" and saved it as a new version ({before} → {now} pages). The earlier version is kept in dbcat: '
                  'Undo puts it back.' if before is not None and before != now else
                  f'{done} "{name}" and saved it as a new version. The earlier version is kept in dbcat: Undo puts it back.',
                  data={'file': r['id'], 'name': name, 'pages': now})


def _the_store():
    return _store if _store is not None else getattr(app.core, 'store', None)


def _card_name(user, asked) -> str:
    """The file a card is about, as it's found: none (or two, or locked), and nobody is asked; the model is told instead"""
    return f'"{_name_shown(_find(_the_store(), user, asked, giving=True))}"'


def _marked(text: str, user, asked, pages: list[int] | None = None, view=None):
    """A card, with the pages it would change marked where they're shown in pdfcat (the command window's preview: Command.tsx
    reads "<file>/p<n>"); no pages given: the file's every page"""
    try:
        store = _the_store()
        r = _find(store, user, asked, giving=True)
        every = pages if pages is not None else list(range(1, ((r.get('open_pages') if _is_handle(asked) else _pages_of(store, r)) or 0) + 1))
    except ToolError:
        return V.Card(text, view=view) if view else text
    return V.Card(text, view=view, marks=[f"{r['id']}/p{n}" for n in every[:V.MARKS_MOST]])


def _pages_said(said) -> list[int] | None:
    """A card's pages, as the handler will read them; None: every one ("all"); none if they can't be read (the handler says why)"""
    if str(said or 'all').strip().lower() in ('all', '*'):
        return None
    try:
        return _pages_asked(said, most=None)
    except ToolError:
        return []


def _ko(lang) -> bool:
    return str(lang or '').startswith('ko')


# ---- reading
@app.tool('list_files', "List the PDFs on the person's pdfcat bookshelf: each file's id, name, number of pages and size. (내 PDF 목록, 파일 찾기)",
          kind='read', touches=TOUCHES)
def tool_list_files(call):
    rows = _shelf(call.store, call.user)
    _count(call.store, [_object(call.store, r) for r in rows])
    files = [{'file': r['id'], 'name': _name_shown(r), 'pages': _pages.get(r['object']), 'bytes': r['size'],
              **({'locked': True} if r['locked'] else {}), **({'shared': True} if r['account'] != int(call.user['id']) else {})} for r in rows]
    if not files:
        return {'files': [], 'total': 0, 'note': 'The bookshelf is empty: a PDF shows here once it has been opened in pdfcat.'}
    return {'files': files, 'total': len(files),
            **({'note': f'The {LISTED_MOST} changed last; there may be more.'} if len(files) >= LISTED_MOST else {}),
            **({'locked': 'A locked file can only be read in pdfcat itself.'} if any(f.get('locked') for f in files) else {})}


@app.tool('read_page', 'Read pages of a PDF on the pdfcat bookshelf, or of one open in pdfcat by its handle ("open:…"): gives the text of those pages (at most 10 at once).',
          params={'file': {'type': 'string', 'description': "The file's id (as the bookshelf's list gives it), its name, or the handle of a PDF open in pdfcat (\"open:…\")"},
                  'pages': {'type': 'string', 'description': 'Which pages, from 1: "3", "3-5" or "1,4" (10 at most); the page in sight by its number'}},
          kind='read', touches=TOUCHES)
def tool_read_page(call):
    store = call.store
    pages = _pages_asked(call.args['pages'])
    if _is_handle(call.args['file']):
        # (open in pdfcat only: its text read there)
        got = _open_doc(call.user, call.args['file'], pages)
        most = int(got.get('pages') or 0)
        if pages[-1] > most:
            raise ToolError('bad-args', f'It has {most} pages: ask for pages 1 to {most}.')
        texts = '\n\n'.join(f'[Page {t.get("page")}]\n{t.get("text") or "(no text on this page: a scan?)"}' for t in got.get('texts') or [])
        return Result(f'"{got.get("name")}" (open in pdfcat), page{"s" if len(pages) > 1 else ""} {", ".join(map(str, pages))} of {most}:\n\n{texts}',
                      data={'file': str(call.args['file']).strip(), 'name': got.get('name'), 'pages': most})
    r = _find(store, call.user, call.args['file'])
    o = _object(store, r)
    most = _pages_of(store, r)
    if most is not None and pages[-1] > most:
        raise ToolError('bad-args', f'It has {most} pages: ask for pages 1 to {most}.')
    name = _name_shown(r)
    return Result(f'{name}, page{"s" if len(pages) > 1 else ""} {", ".join(map(str, pages))}' + (f' of {most}' if most else '') + '. Its text follows.',
                  files=[File(r['id'], pages=pages, name=name, type=o['type'] or 'application/pdf', size=o['size'])])


@app.tool('search', 'Search the text of PDFs on the pdfcat bookshelf for words: gives each place found, its page and the text around it. (PDF에서 찾기, 검색)',
          params={'words': {'type': 'string', 'description': 'The words to find, as they are written (any case)'},
                  'file': {'type': 'string', 'description': f"One file's id or name; none: the {SEARCHED_MOST} on the bookshelf changed last"},
                  'pages': {'type': 'string', 'description': 'Only these pages: "3-5" or "1,4"'},
                  'match_case': {'type': 'boolean', 'description': 'Only as written, capitals and all'}},
          optional=('file', 'pages', 'match_case'), kind='read', touches=TOUCHES, limit=60)
def tool_search(call):
    store, words = call.store, str(call.args['words']).strip()
    if not words:
        raise ToolError('bad-args', 'Give the words to find.')
    pages = _pages_asked(call.args['pages'], most=None) if call.args.get('pages') else None
    if call.args.get('file'):
        rows = [_find(store, call.user, call.args['file'])]
        skipped = 0
    else:
        shelf = [r for r in _shelf(store, call.user) if not r['locked']]
        rows, size = [], 0
        for r in shelf:
            if len(rows) < SEARCHED_MOST and size + r['size'] <= WORK_MOST:
                rows.append(r)
                size += r['size']
        skipped = len(shelf) - len(rows)
    if not rows:
        return {'hits': [], 'total': 0, 'note': 'There is no PDF to search on the bookshelf.'}
    with _work(store, 'search', [_object(store, r) for r in rows], seconds=55, words=words, pages=pages,
               match_case=bool(call.args.get('match_case'))) as (said, _):
        pass
    by_path = {f'{i}.pdf': r for i, r in enumerate(rows)}
    hits = [{'file': by_path[Path(h['file']).name]['id'], 'name': _name_shown(by_path[Path(h['file']).name]), 'page': h['page'], 'text': h['text']}
            for h in said['hits']]
    out = {'hits': hits, 'total': said['total'], 'searched': len(rows)}
    if said['total'] > len(hits):
        out['more'] = f"{said['total'] - len(hits)} more: give file or pages to narrow it."
    if skipped:
        out['not_searched'] = f'{skipped} more PDFs on the bookshelf, changed earlier: give file to search one of them.'
    return out


@app.tool('outline', "Get a PDF's outline (its table of contents) from the pdfcat bookshelf: each entry's title, level and page.",
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"}}, kind='read', touches=TOUCHES)
def tool_outline(call):
    r = _find(call.store, call.user, call.args['file'])
    with _work(call.store, 'outline', [_object(call.store, r)]) as (said, _):
        pass
    if not said['outline']:
        said['note'] = 'It has no outline: search its text, or read its first pages.'
    return {'file': r['id'], 'name': _name_shown(r), **said}


@app.tool('info', "Get a PDF's details from the pdfcat bookshelf: its title, author and other metadata, pages, page sizes, size and versions.",
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"}}, kind='read', touches=TOUCHES)
def tool_info(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    o = _object(store, r)
    with _work(store, 'info', [o]) as (said, _):
        pass
    _pages[o['id']] = said['pages']
    versions = store.db.one('select count(*) n from store_versions where node = ?', r['id'])['n']
    return {'file': r['id'], 'name': _name_shown(r), 'bytes': r['size'], 'changed': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(r['changed'])),
            'versions': versions + 1, **({'shared': True} if r['account'] != int(call.user['id']) else {}), **said}


@app.tool('annotations', "List the highlights and notes in a PDF on the pdfcat bookshelf: each one's page, kind, the text it marks and its note. (형광펜과 메모 보기)",
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': 'Only these pages: "3-5" or "1,4"'}},
          optional=('pages',), kind='read', touches=TOUCHES)
def tool_annotations(call):
    r = _find(call.store, call.user, call.args['file'])
    pages = _pages_asked(call.args['pages'], most=None) if call.args.get('pages') else None
    with _work(call.store, 'annotations', [_object(call.store, r)], seconds=30, pages=pages) as (said, _):
        pass
    if said.get('more'):
        said['more'] = f"{said['more']} more: give pages to see them."
    return {'file': r['id'], 'name': _name_shown(r), **said}


# ---- changing: each a new version (or a new file), undone in dbcat
def _region(said) -> list[float] | None:
    """'x0,y0,x1,y1' (fractions of the page as seen, from its top left) as numbers, or None for the whole page"""
    said = str(said or '').strip()
    if not said:
        return None
    try:
        r = [float(v) for v in said.replace(' ', ',').split(',') if v]
    except ValueError:
        r = []
    if len(r) != 4 or not all(0 <= v <= 1 for v in r) or r[2] - r[0] < 0.02 or r[3] - r[1] < 0.02:
        raise ToolError('bad-args', 'region is "left,top,right,bottom", fractions of the page from its top left, such as "0,0.5,1,1" '
                                    'for its lower half.')
    return r


@app.tool('render_page', 'See pages of a PDF on the pdfcat bookshelf as pictures (figures, tables, equations, layout, handwriting): '
          f'at most {DRAWN_AT_ONCE} at once, or a part of each.',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': f'Which pages, from 1: "3", "3-4" (at most {DRAWN_AT_ONCE})'},
                  'region': {'type': 'string', 'description': 'Only this part of each page: "left,top,right,bottom", fractions '
                                                              'from its top left, such as "0,0.5,1,1" for the lower half'},
                  'width': {'type': 'integer', 'description': f'Pixels wide (default {DRAWN_WIDTH[0]}, at most {DRAWN_WIDTH[1]})'}},
          optional=('region', 'width'), kind='read', touches=TOUCHES, limit=60)
def tool_render_page(call):
    store = call.store
    pages = _pages_asked(call.args['pages'], most=DRAWN_AT_ONCE)
    region = _region(call.args.get('region'))
    width = call.args.get('width') or DRAWN_WIDTH[0]
    if not 64 <= width <= DRAWN_WIDTH[1]:
        raise ToolError('bad-args', f'width is 64 to {DRAWN_WIDTH[1]} pixels.')
    r = _find(store, call.user, call.args['file'])
    name = _name_shown(r)
    with _work(store, 'render', [_object(store, r)], seconds=55, pages=pages, region=region, width=width) as (said, _):
        pictures = [Picture(Path(d['path']).read_bytes(), d['type'],
                            f"{'Part of page' if region else 'Page'} {d['page']} of {name}") for d in said]
    sizes = ', '.join(f"page {d['page']}: {d['width']}×{d['height']} px" for d in said)
    return Result(f'{name}, {"part of " if region else ""}page{"s" if len(said) > 1 else ""} '
                  f'{", ".join(str(d["page"]) for d in said)} ({sizes}).', pictures=pictures)


# ---- opening
def _card_open(user, args, lang):
    r = _find(_the_store(), user, args['file'], giving=True)
    if not r.get('to_give'):
        raise ToolError('bad-args', f'"{_name_shown(r)}" is open in pdfcat already (on the bookshelf): read or change it as it is.')
    name = _name_shown(r)
    if _ko(lang):
        return f'"{name}"을(를) pdfcat에서 엽니다: dbcat에만 있던 이 PDF를 pdfcat에 맡겨, pdfcat이 읽고 바꿀 수 있게 합니다 (dbcat에서 pdfcat으로 연 것처럼). 파일은 그대로입니다.'
    return f'Opens "{name}" in pdfcat: this PDF, only in dbcat till now, is given to pdfcat, so pdfcat can read and change it (as opening it there from dbcat would). The file stays as it is.'


@app.tool('open', "Open a PDF of the person's dbcat files in pdfcat (one not opened in pdfcat yet), so pdfcat's tools can read it: asks "
          'the person, and gives it to pdfcat as opening it there would; the file stays as it is. (pdfcat에서 열기, 맡기기)',
          params={'file': {'type': 'string', 'description': "The file's id or name, as said by a not-found for it, or dbcat's tools"}},
          kind='change', touches={'en': 'which of your dbcat files pdfcat may read', 'ko': 'pdfcat이 읽을 수 있는 dbcat 파일'},
          card=_card_open, limit=20, step=True)
def tool_open(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'], giving=True)
    name = _name_shown(r)
    if not r.get('to_give'):
        return Result(f'"{name}" is open in pdfcat already.', data={'file': r['id'], 'name': name})
    with _undoable(call, f'Open {name} in pdfcat', f'{name}을(를) pdfcat에서 열기') as step:
        _given(store, call.user, r['id'])
        step.undo({'kind': 'give', 'file': r['id'], 'mode': 'write'})
    return _undone_by(step, Result(f'Opened "{name}" in pdfcat: it is on the bookshelf now, to read and change. Undo takes it back.',
                                   data={'file': r['id'], 'name': name}))


def _placed(user, asked, page: int, text: str):
    """Before the person is asked: the words are on that page once, as annotate will find them; else the model is told where they
    are (the pages that have them), and no card is shown for a change that would fail"""
    store = _the_store()
    r = _find(store, user, asked, giving=True)
    with _work(store, 'where', [_object(store, r)], seconds=30, text=text) as (said, _):
        pass
    here = next((f for f in said['found'] if f['page'] == page), None)
    if page < 1 or page > said['pages']:
        raise ToolError('bad-args', f'It has {said["pages"]} pages: page is 1 to {said["pages"]}.')
    if here and here['times'] == 1:
        return
    if here:
        raise ToolError('bad-args', f'"{text}" is on page {page} more than once: give a few more words around it, so it is there once.')
    if not said['found']:
        raise ToolError('bad-args', f'"{text}" is not on page {page}, nor on any other page of it (as its text reads). Search the PDF’s '
                        'text for a few of its words to find the exact words, then make the change with them.')
    near = sorted(said['found'], key=lambda f: (abs(f['page'] - page), f['page']))[:5]
    raise ToolError('bad-args', f'"{text}" is not on page {page}. It is on ' +
                    '; '.join(f'page {f["page"]}' + (f' ({f["times"]}{"+" if f["times"] > 5 else ""} times)' if f['times'] > 1 else '') +
                              f': “{f["text"]}”' for f in near) +
                    '. Make the change on the page it is on (the person may have said the page as printed, not as counted).')


def _card_annotate(user, args, lang):
    name, what = _card_name(user, args.get('file')), args.get('kind')
    text, note = (args.get('text') or '').strip(), (args.get('note') or '').strip()
    # (open in pdfcat, its pages are counted as they are there, and the words are found there: not checked against the file's)
    if text and not _open_now(user, args.get('file')):
        _placed(user, args.get('file'), int(args.get('page') or 0), text)
    if _ko(lang):
        said = (f'{name} {args.get("page")}쪽에 ' + (f'“{text}”에 형광펜을' if what == 'highlight' else ('“' + text + '” 옆에 메모를' if text else '메모를')) +
                ' 더해 새 버전으로 저장합니다.' + (f' 메모: “{note}”' if note else ''))
    else:
        said = (f'Adds a {"highlight over “" + text + "”" if what == "highlight" else "note" + (" beside “" + text + "”" if text else "")} on page '
                f'{args.get("page")} of {name}, saved as a new version.' + (f' Note: “{note}”' if note else ''))
    return _marked(_where_said(said, user, args.get('file')), user, args.get('file'), [int(args.get('page') or 0)])


@app.tool('annotate', 'Add a highlight over words on a page of a PDF, or a note (a comment), and save it as a new version: gives what it marked. '
          '(형광펜 칠하기, 하이라이트, 강조 표시, 메모 달기, 주석; 밑줄을 그어 달라고 해도 형광펜으로)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'page': {'type': 'integer', 'description': 'The page, from 1'},
                  'kind': {'type': 'string', 'enum': ['highlight', 'note'], 'description': 'A highlight over text, or a note (a comment) on the page'},
                  'text': {'type': 'string', 'description': 'The exact words on the page to highlight (or the note goes beside); they must be there once'},
                  'note': {'type': 'string', 'description': "The comment's words"},
                  'color': {'type': 'string', 'enum': sorted(['yellow', 'green', 'blue', 'pink', 'red']), 'description': 'yellow if none'}},
          # (light (corecat 1.13, the user's 2026-12-31): a highlight or a note is only added, and Undo takes it away; no page is changed.
          # Only on a document open in pdfcat: on a file that isn't, it asks (hubcat's, 2026-12-31))
          optional=('text', 'note', 'color'), kind='light', asks=_asks_unless_open, touches=TOUCHES_CHANGE, card=_giving(_card_annotate), limit=60, step=True)
def tool_annotate(call):
    store, a = call.store, call.args
    if a['kind'] == 'note' and not (a.get('note') or '').strip():
        raise ToolError('bad-args', 'A note needs its words: give note.')
    if int(a['page']) < 1:
        raise ToolError('bad-args', 'page is from 1.')
    r = _given(store, call.user, a['file'])
    what = {'highlight': ('a highlight', '형광펜'), 'note': ('a note', '메모')}[a['kind']]
    if here := _here(call, r, {'kind': 'annotate', 'what': a['kind'], 'page': int(a['page']), 'text': a.get('text') or '', 'note': a.get('note') or '',
                               'color': a.get('color') or 'yellow'},
                     f'Add {what[0]} to {_name_shown(r)}', f'{_name_shown(r)}에 {what[1]} 추가', f'Added {what[0]} on page {a["page"]} of {{name}}'):
        return here
    with _undoable(call, f'Add {what[0]} to {_name_shown(r)}', f'{_name_shown(r)}에 {what[1]} 추가') as step:
        with _work(store, 'annotate', [_object(store, r)], seconds=55, out=True, page=int(a['page']), kind=a['kind'], text=a.get('text') or '',
                   note=a.get('note') or '', color=a.get('color') or 'yellow') as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    out = _saved(r, None, said['pages'], f'Added a {a["kind"]} on page {a["page"]} of')
    out.data['marked'] = said.get('over', '')
    out.undo = step
    return out


def _card_pages(verb_en, verb_ko):
    def card(user, args, lang):
        name, pages = _card_name(user, args.get('file')), args.get('pages') or 'all'
        _pages_checked(user, args)
        extra = f' ({args["degrees"]}°)' if args.get('degrees') else ''
        said = (f'{name}의 {_which_said(args, lang)}을 {verb_ko}{extra} 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.' if _ko(lang) else
                f'{verb_en.capitalize()} {_which_said(args, lang)} of {name}{extra}, saved as a new version. The earlier version stays in dbcat.')
        return _marked(_where_said(said, user, args.get('file')), user, args.get('file'), _pages_said(pages))
    return card


@app.tool('rotate', 'Turn pages of a PDF clockwise and save it as a new version: gives its pages after. (회전, 쪽 돌리기, 페이지 회전)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS},
                  'degrees': {'type': 'string', 'enum': ['90', '180', '270'], 'description': 'How far clockwise'}},
          kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_pages('turns', '시계 방향으로 돌려')), limit=60, step=True)
def tool_rotate(call):
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    said, deg = call.args['pages'], call.args['degrees']
    en, ko = _which_said(call.args, 'en'), _which_said(call.args, 'ko')
    if here := _here(call, r, {'kind': 'rotate', 'pages': said, 'degrees': int(deg)}, f'Turn {en} of {_name_shown(r)}',
                     f'{_name_shown(r)}의 {ko} 회전', f'Turned {en} of {{name}} {deg}° clockwise'):
        return here
    every = _pages_of(store, r)
    pages = _pages_asked(call.args['pages'], most=None, every=every)
    with _undoable(call, f'Turn pages {_span(pages)} of {_name_shown(r)}', f'{_name_shown(r)}의 {_span(pages)}쪽 회전') as step:
        with _work(store, 'rotate', [_object(store, r)], seconds=55, out=True, pages=pages, degrees=int(call.args['degrees'])) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    return _undone_by(step, _saved(r, None, said['pages'], f'Turned pages {_span(pages)} {call.args["degrees"]}° in'))


@app.tool('delete_pages', 'Delete pages from a PDF and save it as a new version: gives how many pages are left. (쪽 지우기, 페이지 삭제, 쪽 빼기)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS + ' (to delete; not all)'}},
          kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_pages('deletes', '지우고')), limit=60, step=True)
def tool_delete_pages(call):
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    said = call.args['pages']
    if here := _here(call, r, {'kind': 'delete_pages', 'pages': said}, f'Delete pages {said} of {_name_shown(r)}',
                     f'{_name_shown(r)}의 {said}쪽 삭제', f'Deleted pages {said} from {{name}}'):
        return here
    before = _pages_of(store, r)
    pages = _pages_asked(call.args['pages'], most=None, every=before)
    with _undoable(call, f'Delete pages {_span(pages)} of {_name_shown(r)}', f'{_name_shown(r)}의 {_span(pages)}쪽 삭제') as step:
        with _work(store, 'delete_pages', [_object(store, r)], seconds=55, out=True, pages=pages) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    return _undone_by(step, _saved(r, before, said['pages'], f'Deleted pages {_span(pages)} from'))


def _card_reorder(user, args, lang):
    name = _card_name(user, args.get('file'))
    if _ko(lang):
        said = f'{name}의 쪽을 {args.get("order")} 순서로 바꿔 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.'
    else:
        said = f'Puts the pages of {name} in the order {args.get("order")}, saved as a new version. The earlier version stays in dbcat.'
    return _where_said(said, user, args.get('file'))


@app.tool('reorder', 'Put the pages of a PDF in a new order and save it as a new version: gives its pages after. (쪽 순서 바꾸기, 페이지 순서, 옮기기)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'order': {'type': 'string', 'description': 'Every page once, in the new order: "3,1,2,4-12"'}},
          kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_reorder), limit=60, step=True)
def tool_reorder(call):
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    if here := _here(call, r, {'kind': 'reorder', 'order': call.args['order']}, f'Reorder the pages of {_name_shown(r)}',
                     f'{_name_shown(r)}의 쪽 순서 바꾸기', 'Put the pages of {name} in a new order'):
        return here
    order = _pages_asked(call.args['order'], most=None, keep_order=True)
    with _undoable(call, f'Reorder the pages of {_name_shown(r)}', f'{_name_shown(r)}의 쪽 순서 바꾸기') as step:
        with _work(store, 'reorder', [_object(store, r)], seconds=55, out=True, order=order) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    return _undone_by(step, _saved(r, None, said['pages'], 'Put the pages in a new order in'))


def _undone_by(step, out: Result) -> Result:
    out.undo = step
    return out


def _new_name(asked, fallback: str) -> str:
    name = str(asked or '').strip().replace('/', '_').replace('\\', '_')[:200] or fallback
    return name if name.lower().endswith('.pdf') else f'{name}.pdf'


def _stem(r) -> str:
    n = _name_shown(r) or 'document.pdf'
    return n[:-4] if n.lower().endswith('.pdf') else n


def _made(n, pages: int, said: str) -> Result:
    return Result(f'{said} "{n["name"]}" ({pages} pages). Undo takes it away.', data={'file': n['id'], 'name': n['name'], 'pages': pages})


def _count_of(user, asked) -> int | None:
    """How many pages it has: a handle's as open in pdfcat, else its file's"""
    r = _find(_the_store(), user, asked, giving=True)
    return r.get('open_pages') if _is_handle(asked) else _pages_of(_the_store(), r)


def _pages_checked(user, args, what='pages', keep_order=False) -> list[int]:
    """A card's pages, checked before anyone is asked: ToolError (no card) if they aren't pages of it"""
    n = _count_of(user, args.get('file'))
    got = _pages_asked(args.get(what) or 'all', most=None, every=n, keep_order=keep_order)
    if n and got and max(got) > n:
        raise ToolError('bad-args', f'It has {n} pages: {what} is within 1 to {n}. Nothing was done: say so to the person, in words.')
    return got


def _card_extract(user, args, lang):
    name = _card_name(user, args.get('file'))
    _pages_checked(user, args, keep_order=True)
    if _ko(lang):
        return f'{name}의 {_which_said(args, lang)}을 새 PDF로 엽니다(저장 전). 원본은 그대로입니다.'
    return f'Opens a new PDF of {_which_said(args, lang)} of {name} (not saved yet). The file itself stays as it is.'


def _open_make(call, what: str, en: str, ko: str) -> Result:
    """Extract, split, merge, a copy saved, of documents open in pdfcat (handles): done there as its page does it (in the workspace,
    unsaved; a copy into dbcat), as one step"""
    # (`make`, not `what`: that's the page's own word for what it's asked, open_make)
    got = _ask_page(call.user, 'open_make', {**call.args, 'make': what}, 60)
    if not got or not isinstance(got.get('change'), dict):
        files = call.args.get('files') or [call.args.get('file')]
        if not any(_is_handle(f) for f in files):
            return None  # (no pdfcat page to open it in: made as files in dbcat, as before)
        raise ToolError('not-found', HANDLE_GONE)
    with _undoable(call, en, ko) as step:
        step.undo(got['change'])
    return _undone_by(step, Result(str(got.get('text') or 'Done.'), data=got.get('data') if isinstance(got.get('data'), (dict, list)) else None))


@app.tool('extract', 'Make a new PDF of some pages of a PDF: it opens in pdfcat as a new document, not saved yet, the file itself as it is (gives its '
          'handle). To extract pages and crop a figure into a new PDF, use crop with figure and into new instead: one step. Never make a file to report a status or a failure: say it in words. (쪽 추출, 페이지 뽑기, 나누기, 일부만 저장)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS + ' (in this order)'},
                  'name': {'type': 'string', 'description': "The new file's name; none: the file's, with the pages"}},
          optional=('name',), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_extract), limit=60, step=True)
def tool_extract(call):
    # (as Run then Open here: opened in pdfcat as a new document, not saved; in dbcat only with no pdfcat page to open it in)
    if made := _open_make(call, 'extract', 'Opened as a new PDF', '새 PDF로 열었어요'):
        return made
    store, r = call.store, _given(call.store, call.user, call.args['file'], 'read')
    pages = _pages_asked(call.args['pages'], most=None, keep_order=True, every=_pages_of(store, r))
    name = _new_name(call.args.get('name'), f'{_stem(r)} (p. {_span(sorted(pages))})')
    with _undoable(call, f'Make {name}', f'{name} 만들기') as step:
        with _work(store, 'extract', [_object(store, r)], seconds=55, out=True, pages=pages) as (said, made):
            n = _put(store, call.user, made, parent=r['parent'] if r['account'] == int(call.user['id']) else None, name=name)
            _file_made(step, n)
    return _undone_by(step, _made(n, said['pages'], f'Made pages {_span(pages)} of "{_name_shown(r)}" a new PDF,'))


def _card_merge(user, args, lang):
    names = ', '.join(_card_name(user, f) for f in (args.get('files') or []))
    if _ko(lang):
        return f'{names}을(를) 이 순서로 합쳐 새 PDF를 만듭니다. 원본들은 그대로입니다.'
    return f'Makes a new PDF of {names}, one after another in this order. The files themselves stay as they are.'


@app.tool('merge', 'Make a new PDF of several PDFs one after another: it opens in pdfcat as a new document, not saved yet (they stay as they are). Never make a file to report a status or a failure: say it in words. (PDF 합치기, 병합, 하나로 묶기)',
          params={'files': {'type': 'array', 'items': {'type': 'string'}, 'description': 'The files (ids or names), in order: 2 to 20'},
                  'name': {'type': 'string', 'description': "The new file's name; none: the first's, merged"}},
          optional=('name',), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_merge), limit=90, step=True)
def tool_merge(call):
    if made := _open_make(call, 'merge', 'Opened as a new PDF', '새 PDF로 열었어요'):
        return made
    store, asked = call.store, list(call.args['files'])
    if not 2 <= len(asked) <= 20:
        raise ToolError('bad-args', 'files is 2 to 20 PDFs.')
    rows = [_given(store, call.user, f, 'read') for f in asked]
    name = _new_name(call.args.get('name'), f'{_stem(rows[0])} (merged)')
    with _undoable(call, f'Make {name}', f'{name} 만들기') as step:
        with _work(store, 'merge', [_object(store, r) for r in rows], seconds=85, out=True) as (said, made):
            n = _put(store, call.user, made, parent=rows[0]['parent'] if rows[0]['account'] == int(call.user['id']) else None, name=name)
            _file_made(step, n)
    return _undone_by(step, _made(n, said['pages'], f'Made {len(rows)} PDFs one,'))


# ---- more of what pdfcat's pages do (csw-studio's 04): split, crop, annotations changed or taken away, flattened, images taken out,
# a copy. Each as the page's own does it, by PDFium; what PDFium doesn't do well (Markup, signatures, the outline, page labels, forms,
# OCR, compressing, comparing…) is the page's, through corecat's page tools (1.13 dev.2)
def _parts(said_at, every, pages: int) -> list[list[int]]:
    """Where a PDF is split: before each page of `at` ("4,9"), or every `every` pages; at least two parts, none empty"""
    if every:
        try:
            n = int(every)
        except (TypeError, ValueError):
            n = 0
        if n < 1:
            raise ToolError('bad-args', 'every is a number of pages, from 1.')
        starts = list(range(1, pages + 1, n))
    elif said_at:
        starts = sorted({1, *_pages_asked(said_at, most=None)})
        if starts[-1] > pages:
            raise ToolError('bad-args', f'It has {pages} pages: a part can\'t start at page {starts[-1]}.')
    else:
        raise ToolError('bad-args', 'Say where to split: at (the pages each new part starts with, like "4,9") or every (pages in each part).')
    if len(starts) < 2:
        raise ToolError('bad-args', 'That is one part, the whole PDF: give where the second part starts.')
    if len(starts) > 50:
        raise ToolError('too-big', 'At most 50 parts at once.')
    return [list(range(a, b)) for a, b in zip(starts, starts[1:] + [pages + 1])]


def _card_split(user, args, lang):
    name = _card_name(user, args.get('file'))
    pages = _count_of(user, args.get('file'))
    if not pages:
        raise ToolError('failed', 'Its pages could not be counted.')
    got = _parts(args.get('at'), args.get('every'), pages)
    if len(got) < 2:
        raise ToolError('bad-args', 'That makes one part only: nothing to split. Nothing was done: say so to the person, in words.')
    parts = ', '.join(f'p. {_span(x)}' for x in got)
    if _ko(lang):
        return f'{name}을(를) {parts}의 PDF {len(got)}개로 나눠 새 문서로 엽니다(저장 전). 원본은 그대로입니다.'
    return f'Splits {name} into {len(got)} PDFs, {parts}, opened as new documents (not saved yet). The file itself stays as it is.'


@app.tool('split', 'Split a PDF into several new PDFs, opened in pdfcat as new documents, not saved yet (the file itself stays as it is): at the '
          'pages each part starts with, or every so many pages. Never make a file to report a status or a failure: say it in words. (PDF 나누기, 분할, 쪼개기)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'at': {'type': 'string', 'description': 'The pages each new part starts with, after the first: "4,9" makes 1-3, 4-8, 9-end'},
                  'every': {'type': 'integer', 'description': 'Instead of at: pages in each part'}},
          optional=('at', 'every'), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_split), limit=90, step=True)
def tool_split(call):
    if made := _open_make(call, 'split', 'Opened as new PDFs', '새 PDF로 열었어요'):
        return made
    store, r = call.store, _given(call.store, call.user, call.args['file'], 'read')
    pages = _pages_of(store, r)
    if not pages:
        raise ToolError('failed', 'Its pages could not be counted.')
    parts = _parts(call.args.get('at'), call.args.get('every'), pages)
    parent = r['parent'] if r['account'] == int(call.user['id']) else None
    made = []
    with _undoable(call, f'Split {_name_shown(r)}', f'{_name_shown(r)} 나누기') as step:
        with _work(store, 'split', [_object(store, r)], seconds=85, parts=parts) as (said, folder):
            for i, part in enumerate(parts):
                n = _put(store, call.user, folder / f'part{i}.pdf', parent=parent, name=f'{_stem(r)} (p. {_span(part)}).pdf')
                _file_made(step, n)
                made.append({'file': n['id'], 'name': n['name'], 'pages': len(part)})
    return _undone_by(step, Result(f'Split "{_name_shown(r)}" into {len(made)} PDFs beside it: ' + ', '.join(f'"{m["name"]}"' for m in made) +
                                   '. Undo takes them away.', data={'files': made}))


SIDES = ('top', 'right', 'bottom', 'left')


def _margins(args) -> dict:
    out = {}
    for k in SIDES:
        v = args.get(k)
        if v is None:
            continue
        try:
            v = float(v)
        except (TypeError, ValueError):
            raise ToolError('bad-args', f'{k} is a percentage of the page, 0 to 45.') from None
        if not 0 <= v <= 45:
            raise ToolError('bad-args', f'{k} is a percentage of the page, 0 to 45: not {v}.')
        if v:
            out[k] = v / 100
    if not out:
        raise ToolError('bad-args', 'Say how much to cut: top, right, bottom or left, each a percentage of the page as it is shown.')
    return out


def _card_crop(user, args, lang):
    name, pages = _card_name(user, args.get('file')), args.get('pages') or ''
    if args.get('figure') or args.get('into') == 'new':
        what = args.get('figure')
        if what:
            # (found before anyone is asked: where it is, whatever page was said; none, the plain reason and no card)
            got = _ask_page(user, 'figure_check', {'file': args.get('file'), 'figure': what, 'pages': args.get('pages') or ''}, 30)
            if got and got.get('page'):
                pages = str(got['page'])
            picture = got.get('picture') if got else None
            if picture:
                # (what's kept, seen before it's allowed: the page drawn small, the area marked)
                said = (f'{name}의 {pages}쪽 {what}(캡션 포함)만 잘라 새 PDF로 엽니다(저장 전). 원본은 그대로입니다.' if _ko(lang)
                        else f'Opens a new PDF of {name}, p. {pages}, cropped to {what} with its caption (not saved yet). The file itself stays as it is.')
                return V.Card(said, view=V.view(V.choice('area', '남길 영역' if _ko(lang) else 'What is kept',
                                                         [{'id': 'kept', 'text': f'{pages}쪽' if _ko(lang) else f'p. {pages}', 'picture': picture}], value='kept', required=True), summary=said[:200]))
        if _ko(lang):
            return (f'{name}의 ' + (f'{pages}쪽' if pages else '') + (f' {what}(캡션 포함)' if what else '') + '만 잘라 새 PDF로 엽니다(저장 전). 원본은 그대로입니다.').replace('의  ', '의 ')
        return f'Opens a new PDF of {name}' + (f', p. {pages}' if pages else '') + (f', cropped to {what} with its caption' if what else ', cropped') + ' (not saved yet). The file itself stays as it is.'
    m = _margins(args)
    pages = pages or 'all'
    ko = {'top': '위', 'right': '오른쪽', 'bottom': '아래', 'left': '왼쪽'}
    if _ko(lang):
        said = f'{name}의 {pages}쪽을 ' + ', '.join(f'{ko[k]} {round(v * 100, 1):g}%' for k, v in m.items()) + ' 잘라 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.'
    else:
        said = f'Crops pages {pages} of {name}: ' + ', '.join(f'{round(v * 100, 1):g}% off the {k}' for k, v in m.items()) + '; saved as a new version. The earlier version stays in dbcat.'
    return _marked(_where_said(said, user, args.get('file')), user, args.get('file'), _pages_said(pages))


@app.tool('crop', 'Crop pages of a PDF: cut off margins (as they are shown), or to a figure or table by its caption (figure: "Figure 3", the '
          'picture or drawing and its caption, found in the page). into new: those pages as a new PDF, opened in pdfcat, not saved, the '
          'file itself as it is (for "extract … and crop … into a new PDF": one crop with figure, pages and into new); else the file itself is '
          'changed (in place if open in pdfcat). A figure is into new unless the person asks to crop the file itself. Never make a file to report a status or a failure: say it in words. (자르기, 여백 자르기, 크롭, 그림만 자르기)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS},
                  'top': {'type': 'number', 'description': 'Percent of the page cut off its top, as shown (0-45)'},
                  'right': {'type': 'number', 'description': 'Percent cut off its right'},
                  'bottom': {'type': 'number', 'description': 'Percent cut off its bottom'},
                  'left': {'type': 'number', 'description': 'Percent cut off its left'},
                  'figure': {'type': 'string', 'description': 'Instead of margins: a figure or table by its caption, "Figure 3", "Table 2", "그림 3", "표 2"'},
                  'into': {'type': 'string', 'enum': ['new', 'same'], 'description': 'new: as a new PDF, the file as it is; same: the file itself (new if a figure, else same, if none)'}},
          optional=(*SIDES, 'pages', 'figure', 'into'), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_crop), limit=60, step=True)
def tool_crop(call):
    into = call.args.get('into') or ('new' if call.args.get('figure') else 'same')
    if into == 'new':
        if call.args.get('figure') or any(call.args.get(k) for k in SIDES):
            call.args['margins'] = _margins(call.args) if any(call.args.get(k) for k in SIDES) else {}
        if made := _open_make(call, 'crop_new', 'Opened as a new PDF', '새 PDF로 열었어요'):
            return made
        raise ToolError('failed', 'A new PDF of it is made in pdfcat: open pdfcat, then ask again.')
    if call.args.get('figure'):
        raise ToolError('bad-args', 'A figure is cropped into a new PDF (into new): the file itself keeps its pages as they are.')
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    margins = _margins(call.args)
    said, en, ko = (call.args.get('pages') or 'all'), _which_said(call.args, 'en'), _which_said(call.args, 'ko')
    if here := _here(call, r, {'kind': 'crop', 'pages': said, 'margins': margins}, f'Crop {en} of {_name_shown(r)}',
                     f'{_name_shown(r)}의 {ko} 자르기', f'Cropped {en} of {{name}}'):
        return here
    pages = _pages_asked((call.args.get('pages') or 'all'), most=None, every=_pages_of(store, r))
    with _undoable(call, f'Crop pages {_span(pages)} of {_name_shown(r)}', f'{_name_shown(r)}의 {_span(pages)}쪽 자르기') as step:
        with _work(store, 'crop', [_object(store, r)], seconds=55, out=True, pages=pages, margins=margins) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    return _undone_by(step, _saved(r, None, said['pages'], f'Cropped pages {_span(pages)} of'))


EDITS_MOST = 500


def _listed(store, r) -> dict:
    with _work(store, 'annotations', [_object(store, r)], seconds=30) as (said, _):
        return {a['id']: a for a in said['annotations']}


def _edits(args) -> list[dict]:
    """The edits asked, one for each id: what `action` says (remove, color, note), none twice"""
    ids, action = [str(x).strip() for x in (args.get('ids') or [])], args.get('action')
    if not ids:
        raise ToolError('bad-args', 'ids is empty: list the annotations first (the annotations tool), then give the ids of those to change.')
    if len(ids) > EDITS_MOST:
        raise ToolError('too-big', f'At most {EDITS_MOST} annotations at once.')
    if len(set(ids)) != len(ids):
        raise ToolError('bad-args', 'An id is in ids twice: give each once.')
    if action == 'remove':
        return [{'id': i, 'remove': True} for i in ids]
    if action == 'color':
        if not str(args.get('color') or '').strip():
            raise ToolError('bad-args', 'action color needs color: yellow, green, blue, pink, red, or like #ffcc00.')
        return [{'id': i, 'color': str(args['color']).strip()} for i in ids]
    if action == 'note':
        if args.get('note') is None:
            raise ToolError('bad-args', "action note needs note: its new words (empty: none).")
        return [{'id': i, 'note': str(args['note'])} for i in ids]
    raise ToolError('bad-args', 'action is remove, color or note.')


def _edit_line(a: dict, e: dict, lang) -> str:
    ko = _ko(lang)
    what = f'p. {a["page"]}, {a["kind"]}' + (f' “{a["text"][:60]}”' if a.get('text') else '') + (f' ({a["note"][:60]})' if a.get('note') and not a.get('text') else '')
    if e.get('remove'):
        return what, ('지움' if ko else 'removed')
    said = []
    if e.get('color'):
        said.append((f'색 → {e["color"]}' if ko else f'color → {e["color"]}'))
    if 'note' in e:
        said.append((f'메모 → “{e["note"][:80]}”' if ko else f'note → “{e["note"][:80]}”'))
    return what, ', '.join(said)


def _card_edit_annotations(user, args, lang):
    store, edits = _the_store(), _edits(args)
    r = _find(store, user, args.get('file'), giving=True)
    known = _listed(store, r)
    missing = [e['id'] for e in edits if e['id'] not in known]
    if missing:
        raise ToolError('not-found', f'No annotation {", ".join(missing[:10])} in it (links and form fields can\'t be changed here): list its annotations again.')
    rows = []
    for e in edits:
        what, done = _edit_line(known[e['id']], e, lang)
        rows.append({'id': e['id'], 'text': what, 'detail': done})
    gone, changed = sum(1 for e in edits if e.get('remove')), sum(1 for e in edits if not e.get('remove'))
    name = _card_name(user, args.get('file'))
    if _ko(lang):
        said = f'{name}의 주석 ' + ' · '.join(x for x in (f'{changed}개를 바꾸고' if changed else '', f'{gone}개를 지워' if gone else '') if x) + ' 새 버전으로 저장합니다.'
    else:
        said = f'In {name}, ' + ' and '.join(x for x in (f'changes {changed} annotation{"s" * (changed != 1)}' if changed else '', f'removes {gone}' if gone else '') if x) + ', saved as a new version.'
    pages = sorted({known[e['id']]['page'] for e in edits})
    said = _where_said(said, user, args.get('file'))
    return _marked(said, user, args.get('file'), pages, view=V.view(V.checks('edits', rows), summary=said[:200]))


@app.tool('edit_annotations', 'Remove highlights, notes and other annotations of a PDF, or change their color or note, many at once, and save it as a '
          'new version: by their ids from the annotations tool (one action a call; call again for another). (주석 고치기, 형광펜 색 바꾸기, 메모 고치기, 주석 지우기, 형광펜 지우기)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'ids': {'type': 'array', 'items': {'type': 'string'}, 'description': 'The annotations, by their ids from the annotations tool ("3:0")'},
                  'action': {'type': 'string', 'enum': ['remove', 'color', 'note'], 'description': 'Take them away, change their color, or change their note'},
                  'color': {'type': 'string', 'description': 'For color: yellow, green, blue, pink, red, or like #ffcc00'},
                  'note': {'type': 'string', 'description': "For note: the note's new words (empty: none)"}},
          optional=('color', 'note'), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_edit_annotations), limit=60, step=True)
def tool_edit_annotations(call):
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    edits = _edits(call.args)
    if call.answer is not None:
        keep = set(call.answer.ticked('edits'))
        edits = [e for e in edits if e['id'] in keep]
        if not edits:
            return Result('Nothing was changed: the person ticked none of them.', data={'file': r['id']})
    if here := _here(call, r, {'kind': 'edit_annotations', 'edits': edits}, f'Change the annotations of {_name_shown(r)}',
                     f'{_name_shown(r)}의 주석 고치기', 'Changed {changed} and removed {removed} annotations of {name}'):
        return here
    with _undoable(call, f'Change the annotations of {_name_shown(r)}', f'{_name_shown(r)}의 주석 고치기') as step:
        with _work(store, 'edit_annotations', [_object(store, r)], seconds=55, out=True, edits=edits) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    out = _saved(r, None, said['pages'], f'Changed {said["changed"]} and removed {said["removed"]} annotations of')
    out.data.update(changed=said['changed'], removed=said['removed'])
    return _undone_by(step, out)


def _card_flatten(user, args, lang):
    name, pages = _card_name(user, args.get('file')), args.get('pages') or 'all'
    if _ko(lang):
        said = f'{name}의 {pages}쪽의 주석과 양식 칸을 쪽에 그려 넣어(평탄화) 새 버전으로 저장합니다. 그 뒤로는 고칠 수 없습니다. 이전 버전은 dbcat에 남습니다.'
    else:
        said = f'Flattens pages {pages} of {name}: their annotations and form fields drawn into the pages, no longer to change; saved as a new version. The earlier version stays in dbcat.'
    return _marked(_where_said(said, user, args.get('file')), user, args.get('file'), _pages_said(pages))


@app.tool('flatten', "Flatten a PDF's annotations and form fields into its pages (drawn as they're shown, no longer to change) and save "
          'it as a new version. (평탄화, 주석 고정, 양식 고정)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS}},
          optional=('pages',), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_flatten), limit=60, step=True)
def tool_flatten(call):
    store, r = call.store, _given(call.store, call.user, call.args['file'])
    said = call.args.get('pages') or 'all'
    if here := _here(call, r, {'kind': 'flatten', 'pages': said}, f'Flatten {_name_shown(r)}', f'{_name_shown(r)} 평탄화',
                     f'Flattened {_which_said({"pages": said}, "en")} of {{name}}'):
        return here
    pages = _pages_asked(call.args.get('pages') or 'all', most=None, every=_pages_of(store, r))
    with _undoable(call, f'Flatten {_name_shown(r)}', f'{_name_shown(r)} 평탄화') as step:
        with _work(store, 'flatten', [_object(store, r)], seconds=85, out=True, pages=pages) as (said, made):
            _version_made(step, r, _put(store, call.user, made, replace=r))
    return _undone_by(step, _saved(r, None, said['pages'], 'Flattened'))


IMAGE_TYPES = {'jpg': 'image/jpeg', 'png': 'image/png'}


def _card_images(user, args, lang):
    store = _the_store()
    r = _find(store, user, args.get('file'), giving=True)
    pages = _pages_asked(args.get('pages') or 'all', most=None, every=_pages_of(store, r))
    with _work(store, 'images', [_object(store, r)], seconds=55, pages=pages) as (said, _):
        found = said['images']
    if not found:
        raise ToolError('not-found', f'There are no pictures on {"those pages" if args.get("pages") else "its pages"} (scanned pages are one picture each: render_page sees them).')
    name = _card_name(user, args.get('file'))
    rows = [{'id': f'img{i}', 'text': f'p. {x["page"]}: {x["width"]}×{x["height"]} {x["file"].rsplit(".", 1)[1].upper()}'} for i, x in enumerate(found)]
    more = said.get('more', 0)
    if _ko(lang):
        said_ = f'{name}에서 그림 {len(found)}개를 꺼내 그 옆에 파일로 둡니다' + (f' (그 밖에 {more}개는 이번에 빼고)' if more else '') + '. 원본은 그대로입니다.'
    else:
        said_ = f'Takes {len(found)} pictures out of {name}, as files beside it' + (f' ({more} more left for another time)' if more else '') + '. The file itself stays as it is.'
    return _marked(said_, user, args.get('file'), sorted({x['page'] for x in found}), view=V.view(V.checks('images', rows), summary=said_[:200]))


@app.tool('extract_images', 'Take the pictures out of pages of a PDF, as image files beside it (JPEG as kept in it, else PNG): gives the '
          'new files. (이미지 추출, 그림 꺼내기, 사진 저장)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'pages': {'type': 'string', 'description': PAGES_WORDS}},
          optional=('pages',), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_images), limit=90, step=True)
def tool_extract_images(call):
    if _is_handle(call.args['file']):
        raise ToolError('bad-args', 'Pictures are taken out of PDFs in dbcat: put this one there first with save_copy (its file is then that copy).')
    store, r = call.store, _given(call.store, call.user, call.args['file'], 'read')
    pages = _pages_asked(call.args.get('pages') or 'all', most=None, every=_pages_of(store, r))
    parent = r['parent'] if r['account'] == int(call.user['id']) else None
    keep = set(call.answer.ticked('images')) if call.answer is not None else None
    made = []
    with _undoable(call, f'Take pictures out of {_name_shown(r)}', f'{_name_shown(r)}에서 그림 꺼내기') as step:
        with _work(store, 'images', [_object(store, r)], seconds=85, pages=pages) as (said, folder):
            if not said['images']:
                raise ToolError('not-found', 'There are no pictures on those pages.')
            for i, x in enumerate(said['images']):
                if keep is not None and f'img{i}' not in keep:
                    continue
                ext = x['file'].rsplit('.', 1)[1]
                n = _put(store, call.user, folder / x['file'], parent=parent, name=f'{_stem(r)} p{x["page"]} picture {i + 1}.{ext}', type=IMAGE_TYPES[ext])
                _file_made(step, n)
                made.append({'file': n['id'], 'name': n['name'], 'page': x['page'], 'width': x['width'], 'height': x['height']})
    if not made:
        return Result('Nothing was taken out: the person ticked none of them.', data={'files': []})
    return _undone_by(step, Result(f'Took {len(made)} pictures out of "{_name_shown(r)}", beside it. Undo takes them away.', data={'files': made}))


def _card_copy(user, args, lang):
    name = _card_name(user, args.get('file'))
    to = _new_name(args.get('name'), f'{_stem(_find(_the_store(), user, args.get("file"), giving=True))} (copy)')
    if _ko(lang):
        return f'{name}의 사본을 “{to}”(으)로 그 옆에 만듭니다.'
    return f'Makes a copy of {name}, “{to}”, beside it.'


@app.tool('save_copy', 'Save a copy of a PDF, as it is now, as a new file beside it: gives the new file. Never make a file to report a status or a failure: say it in words. (사본 저장, 복사본 만들기, 다른 이름으로 저장)',
          params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                  'name': {'type': 'string', 'description': "The copy's name; none: the file's, with (copy)"}},
          optional=('name',), kind='change', touches=TOUCHES_CHANGE, card=_giving(_card_copy), limit=60, step=True)
def tool_save_copy(call):
    if _is_handle(call.args['file']):
        return _open_make(call, 'save_copy', 'Save a copy', '사본 저장')
    store, r = call.store, _given(call.store, call.user, call.args['file'], 'read')
    name = _new_name(call.args.get('name'), f'{_stem(r)} (copy)')
    with tempfile.TemporaryDirectory(prefix='pdfcat-copy-') as tmp:
        path = Path(tmp) / 'copy.pdf'
        with open(path, 'wb') as h:
            for piece in store.read(_object(store, r)):
                h.write(piece)
        with _undoable(call, f'Make {name}', f'{name} 만들기') as step:
            n = _put(store, call.user, path, parent=r['parent'] if r['account'] == int(call.user['id']) else None, name=name)
            _file_made(step, n)
    return _undone_by(step, _made(n, _pages_of(store, r) or 0, f'Made a copy of "{_name_shown(r)}",'))


# ---- done by pdfcat's open page (corecat 1.13's page tools): what only the page does well, by the same code its buttons run
# (apps/web/src/page-tools.ts): its fonts for any script, OCR, compressing, PDF/A, finding a page's margins. The card is worded here (as
# the server's tools' are: no page needed to be asked); the page opens the file from dbcat, does it, and saves a new version, which
# the page says as the step's change ('version': undone here, by undo_steps, with no page). None open: askcat is told to open pdfcat.
@app.route.get('/tool-file')
async def tool_file(user, file: str = ''):
    """The file a page tool works on, found as its card found it (one in dbcat not given yet: to_give, the page gives it as opening
    it would, the card having said so)"""
    store = _the_store()
    if store is None:
        raise HTTPException(503, "the storage isn't ready")
    try:
        r = await run_in_threadpool(_find, store, user, file, True)
    except ToolError as e:
        raise HTTPException(404 if e.code == 'not-found' else 400, e.message)
    return {'id': r['id'], 'name': _name_shown(r), 'object': r['object'], 'to_give': bool(r.get('to_give'))}


def _any_file(store, user, asked) -> dict:
    """One of the person's files in dbcat of that id or name, whatever it is (a picture, a Word file): for make_pdf. `to_give`: pdfcat
    may not read it yet (the card says it's given, as opening it would)"""
    who, uid, asked = _who(user), int(user['id']), str(asked or '').strip()
    rows = [dict(r) for r in store.db.q("select n.*, o.size, o.locked, o.type from store_nodes n join store_objects o on o.id = n.object "
                                        "where n.kind = 'file' and n.trashed is null and n.account = ? and (n.id = ? or n.name = ? or lower(n.name) = lower(?))",
                                        uid, asked, asked, asked) if not store.in_trash(r) and store.may(who, r, 'look')]
    if not rows:
        raise ToolError('not-found', f'No file in dbcat has the id or name {asked!r}.')
    if len(rows) > 1 and not any(r['id'] == asked for r in rows):
        raise ToolError('bad-args', f'More than one file is called {asked!r}: give its id instead. ' + ', '.join(r['id'] for r in rows[:10]))
    r = next((x for x in rows if x['id'] == asked), rows[0])
    if r['locked']:
        raise ToolError('locked', "It is locked with the person's vault: open it in dbcat first.")
    return {**r, 'to_give': not store.may(who, r, 'read')}


@app.route.get('/tool-any-file')
async def tool_any_file(user, file: str = ''):
    store = _the_store()
    if store is None:
        raise HTTPException(503, "the storage isn't ready")
    try:
        r = await run_in_threadpool(_any_file, store, user, file)
    except ToolError as e:
        raise HTTPException(404 if e.code == 'not-found' else 400, e.message)
    return {'id': r['id'], 'name': r['name'], 'to_give': bool(r['to_give'])}


def _which_said(args, lang) -> str:
    pages = str(args.get('pages') or 'all').strip().lower()
    if pages in ('odd', 'even'):
        return ({'odd': '홀수 쪽', 'even': '짝수 쪽'} if _ko(lang) else {'odd': 'the odd pages', 'even': 'the even pages'})[pages]
    return ('모든 쪽' if _ko(lang) else 'every page') if pages == 'all' else (f'{pages}쪽' if _ko(lang) else f'pages {pages}')


def _page_card(en, ko, pages_of=lambda a: _pages_said(a.get('pages') or 'all')):
    """A page tool's card: its words, with the file's name and pages, and the pages it would change marked"""
    def card(user, args, lang):
        name = _card_name(user, args.get('file'))
        said = (ko if _ko(lang) else en)(name, args, lang)
        return _marked(_where_said(said, user, args.get('file')), user, args.get('file'), pages_of(args))
    return _giving(card)


def _at_ko(at: str) -> str:
    v, _, h = str(at).partition(' ')
    return f"{ {'top': '위', 'bottom': '아래'}.get(v, v)} { {'left': '왼쪽', 'center': '가운데', 'right': '오른쪽'}.get(h, h)}"


PAGE_PARAMS = {'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
               'pages': {'type': 'string', 'description': PAGES_WORDS}}
SAVED_NEW = ('새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.', 'saved as a new version. The earlier version stays in dbcat.')

app.page_tool('watermark', 'Put a watermark (words across the page) on pages of a PDF, and save it as a new version. (워터마크, 대외비 표시, 초안 표시)',
              params={**PAGE_PARAMS, 'text': {'type': 'string', 'description': 'Its words ("DRAFT", "대외비"): any language'},
                      'color': {'type': 'string', 'description': 'Like #e60000 (red if none)'},
                      'opacity': {'type': 'number', 'description': 'How faint, 5 to 100 percent (18 if none)'},
                      'angle': {'type': 'number', 'description': 'Counterclockwise, in degrees (45 if none; 0: level)'},
                      'tiled': {'type': 'boolean', 'description': 'Again and again all over the page, rather than once'},
                      'under': {'type': 'boolean', 'description': "Under what's on the page, rather than over it"}},
              optional=('pages', 'color', 'opacity', 'angle', 'tiled', 'under'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=120,
              label={'en': 'Watermark', 'ko': '워터마크'},
              card=_page_card(lambda n, a, l: f'Puts the watermark “{a.get("text")}” on {_which_said(a, l)} of {n}, {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n}의 {_which_said(a, l)}에 워터마크 “{a.get("text")}”을(를) 넣어 {SAVED_NEW[0]}'))

app.page_tool('page_numbers', "Number the pages of a PDF (written on them: \"3\", \"Page 3 of 12\"…), and save it as a new version. (쪽 번호 넣기, 페이지 번호)",
              params={**PAGE_PARAMS, 'format': {'type': 'string', 'enum': ['n', 'n / N', '- n -', 'Page n', 'Page n of N', 'n쪽'], 'description': 'n: the number, N: how many (n if none)'},
                      'at': {'type': 'string', 'enum': [f'{v} {h}' for v in ('top', 'bottom') for h in ('left', 'center', 'right')], 'description': 'Where (bottom center if none)'},
                      'start': {'type': 'integer', 'description': "The first page's number (1 if none)"},
                      'size': {'type': 'number', 'description': 'pt (10 if none)'}},
              optional=('pages', 'format', 'at', 'start', 'size'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=120,
              label={'en': 'Page numbers', 'ko': '쪽 번호'},
              card=_page_card(lambda n, a, l: f'Numbers {_which_said(a, l)} of {n} ({a.get("format") or "n"}, {a.get("at") or "bottom center"}, from {a.get("start") or 1}), {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n}의 {_which_said(a, l)}에 쪽 번호({a.get("format") or "n"}, {_at_ko(a.get("at") or "bottom center")}, {a.get("start") or 1}부터)를 넣어 {SAVED_NEW[0]}'))

# (light: a text box is only added to a page, as a mark; Undo takes it away. Only on a document open in pdfcat: else it asks)
app.page_tool('add_text', "Write words on a page of a PDF, in a text box (any language, symbols and emoji, a check mark ✓), and save it as "
              "a new version. Where: from the page's top left as it's shown, in percent. (글 넣기, 텍스트 상자, 체크 표시, 날짜 쓰기)",
              params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                      'page': {'type': 'integer', 'description': 'The page, from 1'},
                      'text': {'type': 'string', 'description': 'The words (new lines as \\n)'},
                      'x': {'type': 'number', 'description': "Its left, percent of the page's width from the left (0-100)"},
                      'y': {'type': 'number', 'description': "Its top, percent of the page's height from the top (0-100)"},
                      'size': {'type': 'number', 'description': 'pt (12 if none)'},
                      'color': {'type': 'string', 'description': 'Like #000000 (black if none)'}},
              optional=('size', 'color'), kind='light', asks=_asks_unless_open, touches=TOUCHES_CHANGE, step=True, limit=120, label={'en': 'Add text', 'ko': '글 넣기'},
              card=_page_card(lambda n, a, l: f'Writes “{str(a.get("text"))[:200]}” on page {a.get("page")} of {n} ({a.get("x")}% from the left, {a.get("y")}% from the top), {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n} {a.get("page")}쪽(왼쪽에서 {a.get("x")}%, 위에서 {a.get("y")}%)에 “{str(a.get("text"))[:200]}”을(를) 써서 {SAVED_NEW[0]}',
                              pages_of=lambda a: [int(a.get('page') or 0)]))

app.page_tool('ocr', "Recognize the text of scanned pages of a PDF (OCR), so it can be searched, selected and read, and save it as a new "
              "version. (글자 인식, OCR, 스캔 텍스트)",
              params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                      'again': {'type': 'boolean', 'description': 'Pages with text too, read again (else only those without)'}},
              optional=('again',), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'Recognize text', 'ko': '글자 인식'},
              card=_page_card(lambda n, a, l: f'Recognizes the text of {"every page" if a.get("again") else "the pages without text"} of {n} (OCR), {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n}의 {"모든 쪽" if a.get("again") else "글자가 없는 쪽"}에서 글자를 인식(OCR)해 {SAVED_NEW[0]}', pages_of=lambda a: None))

app.page_tool('improve_scan', "Improve the scanned pages of a PDF (light evened out, laid level and upright), and save it as a new version. "
              "(스캔 보정, 기울기 바로잡기, 밝기)",
              params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                      'tone': {'type': 'boolean', 'description': 'Light evened out (yes if none)'},
                      'straight': {'type': 'boolean', 'description': 'Laid level and upright (yes if none)'}},
              optional=('tone', 'straight'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'Improve scan', 'ko': '스캔 보정'},
              card=_page_card(lambda n, a, l: f'Improves the scanned pages of {n}, {SAVED_NEW[1]}', lambda n, a, l: f'{n}의 스캔한 쪽을 보정해 {SAVED_NEW[0]}', pages_of=lambda a: None))

app.page_tool('compress', "Make a PDF smaller (its pictures made lighter), and save it as a new version. (압축, 용량 줄이기)",
              params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"},
                      'level': {'type': 'string', 'enum': ['fine', 'usual', 'most'], 'description': 'fine: pictures kept sharp; most: smallest (usual if none)'}},
              optional=('level',), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'Compress', 'ko': '압축'},
              card=_page_card(lambda n, a, l: f'Makes {n} smaller ({a.get("level") or "usual"}), {SAVED_NEW[1]}', lambda n, a, l: f'{n}의 용량을 줄여({a.get("level") or "usual"}) {SAVED_NEW[0]}', pages_of=lambda a: []))

app.page_tool('make_pdfa', "Make a PDF an archive one (PDF/A, for keeping long), and save it as a new version. (PDF/A, 보존용)",
              params={'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"}},
              kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'PDF/A', 'ko': 'PDF/A'},
              card=_page_card(lambda n, a, l: f'Makes {n} a PDF/A (for keeping long), {SAVED_NEW[1]}', lambda n, a, l: f'{n}을(를) PDF/A(보존용)로 만들어 {SAVED_NEW[0]}', pages_of=lambda a: []))

app.page_tool('trim_margins', "Crop pages of a PDF to what's on them, leaving a margin around it, and save it as a new version (crop takes a margin said instead). (여백 자동 자르기)",
              params={**PAGE_PARAMS, 'around': {'type': 'number', 'description': 'mm left around what is on each page (3 if none)'}},
              optional=('pages', 'around'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=120, label={'en': 'Trim margins', 'ko': '여백 자르기'},
              card=_page_card(lambda n, a, l: f'Crops {_which_said(a, l)} of {n} to what is on them, {a.get("around") or 3} mm around it, {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n}의 {_which_said(a, l)}을(를) 내용에 맞춰 {a.get("around") or 3}mm 남기고 잘라 {SAVED_NEW[0]}'))


# ---- the rest of pdfcat's Tools (the user, 2026-12-31: "도구에 있는 것들 전부 askcat이 할 수 있게"), each as its panel has it, with its defaults
FILE_P = {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\"). To the person, always call it by its name, never by its id or handle"}
EXPORT_FORMATS = ['png', 'jpeg', 'docx', 'pptx', 'xlsx', 'md', 'html', 'txt', 'pdfa']
NEW_BESIDE = ('새 파일로 dbcat의 원본 옆에 둡니다.', 'as a new file beside it in dbcat.')

app.page_tool('export_as', "Export pages of a PDF to another format, as a new file beside it in dbcat (one picture: PNG or JPEG, several in a "
              ".zip; Word, PowerPoint, Excel, Markdown, HTML, text; or PDF/A). Defaults as Export's: PNG at 150 dpi, every page; Word and "
              "PowerPoint with tables as tables, PowerPoint editable. Never make a file to report a status or a failure: say it in words. (내보내기, 이미지로 저장, 워드로 변환, 파워포인트, 엑셀, 마크다운, 텍스트로)",
              params={'file': FILE_P, 'format': {'type': 'string', 'enum': EXPORT_FORMATS, 'description': 'png if none'},
                      'pages': {'type': 'string', 'description': PAGES_WORDS},
                      'dpi': {'type': 'number', 'description': 'For png and jpeg: 36 to 600 (150 if none)'},
                      'tables': {'type': 'boolean', 'description': 'For docx and pptx: tables as tables, not pictures (yes if none)'},
                      'editable': {'type': 'boolean', 'description': 'For pptx: text as text boxes, not pictures of the pages (yes if none)'}},
              optional=('format', 'pages', 'dpi', 'tables', 'editable'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600,
              label={'en': 'Export', 'ko': '내보내기'},
              card=_page_card(lambda n, a, l: f'Exports {_which_said(a, l)} of {n} as {(a.get("format") or "png").upper()}, {NEW_BESIDE[1]}',
                              lambda n, a, l: f'{n}의 {_which_said(a, l)}을 {(a.get("format") or "png").upper()}(으)로 내보내 {NEW_BESIDE[0]}', pages_of=lambda a: []))

app.page_tool('straighten', "Straighten tilted pages of a PDF (scans): each laid level by the angle found in it, or by the angle given, and save it "
              "as a new version (in place, if it's open in pdfcat). Only the tilt; improve_scan also evens out the light. (기울기 바로잡기, 수평 맞추기)",
              params={'file': FILE_P, 'pages': {'type': 'string', 'description': PAGES_WORDS},
                      'angle': {'type': 'number', 'description': 'Degrees it leans clockwise, -45 to 45; none: found in each page'}},
              optional=('pages', 'angle'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'Straighten', 'ko': '기울기 바로잡기'},
              card=_page_card(lambda n, a, l: f'Straightens {_which_said(a, l)} of {n}' + (f' by {a.get("angle")}°' if a.get('angle') not in (None, '') else ' as found in each') + f', {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n}의 {_which_said(a, l)}' + (f'을 {a.get("angle")}°만큼' if a.get('angle') not in (None, '') else '을 기울기를 찾아') + f' 바로잡아 {SAVED_NEW[0]}'))

app.page_tool('draw', "Draw a shape on a page of a PDF, as Markup does: a rectangle, ellipse, triangle, star, heart, check mark, cross, line or "
              "arrow, in red 2 pt lines unless said; where and how big from the page's top left as it's shown, in percent. (도형 그리기, 사각형, 원, 동그라미, 화살표, 체크 표시, 엑스 표시, 밑줄 긋기)",
              params={'file': FILE_P, 'page': {'type': 'integer', 'description': 'The page, from 1'},
                      'shape': {'type': 'string', 'enum': ['rectangle', 'ellipse', 'triangle', 'star', 'heart', 'check', 'cross', 'line', 'arrow'], 'description': 'rectangle if none'},
                      'x': {'type': 'number', 'description': 'Left, percent of the page width (10 if none)'}, 'y': {'type': 'number', 'description': 'Top, percent of the page height (10 if none)'},
                      'width': {'type': 'number', 'description': 'Percent of the page width (20 if none); a line or an arrow goes this far right'},
                      'height': {'type': 'number', 'description': 'Percent of the page height (10 if none; 0 for a line or an arrow: level)'},
                      'color': {'type': 'string', 'description': 'Like #e60000 (red if none)'}, 'line_width': {'type': 'number', 'description': 'pt (2 if none)'},
                      'fill': {'type': 'string', 'description': 'Its inside, like #ffd83b (none if none)'}},
              optional=('shape', 'x', 'y', 'width', 'height', 'color', 'line_width', 'fill'), kind='light', asks=_asks_unless_open, touches=TOUCHES_CHANGE, step=True, limit=120,
              label={'en': 'Draw', 'ko': '도형 그리기'},
              card=_page_card(lambda n, a, l: f'Draws a {a.get("shape") or "rectangle"} on page {a.get("page")} of {n}, {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n} {a.get("page")}쪽에 도형({a.get("shape") or "rectangle"})을 그려 {SAVED_NEW[0]}', pages_of=lambda a: [int(a.get('page') or 0)]))

app.page_tool('correct_ocr', "Write right a word that OCR read wrong on a page whose text pdfcat recognized (ocr) in the document open there, as "
              "OCR review does: every place the word is on that page. (OCR 오타 고치기, 인식된 글자 고치기)",
              params={'file': FILE_P, 'page': {'type': 'integer', 'description': 'The page, from 1'},
                      'wrong': {'type': 'string', 'description': 'The word as it was read'}, 'right': {'type': 'string', 'description': 'As it should be'}},
              kind='change', touches=TOUCHES_CHANGE, step=True, limit=120, label={'en': 'Correct OCR text', 'ko': 'OCR 글자 고치기'},
              card=_page_card(lambda n, a, l: f'Writes “{a.get("right")}” for “{a.get("wrong")}” in the text read on page {a.get("page")} of {n}, {SAVED_NEW[1]}',
                              lambda n, a, l: f'{n} {a.get("page")}쪽의 인식된 글자 “{a.get("wrong")}”을(를) “{a.get("right")}”(으)로 고쳐 {SAVED_NEW[0]}', pages_of=lambda a: [int(a.get('page') or 0)]))


def _card_make_pdf(user, args, lang):
    names = []
    for f in list(args.get('files') or [])[:20]:
        try:
            names.append(f'"{_any_file(_the_store(), user, f)["name"]}"')
        except ToolError:
            names.append(f'"{f}"')
    paper = args.get('paper') or 'image'
    if _ko(lang):
        return f'{", ".join(names)}(으)로 PDF를 만들어 dbcat의 첫 파일 옆에 둡니다(그림은 한 PDF로, {"A4" if paper == "a4" else "그림 크기 쪽"}' + (', 글자 인식' if args.get('ocr') else '') + '; 문서는 각각).'
    return f'Makes PDFs of {", ".join(names)} beside the first in dbcat (pictures into one, on {"A4" if paper == "a4" else "pages as big as each picture"}' + (', their text recognized' if args.get('ocr') else '') + '; documents each into its own).'


app.page_tool('make_pdf', "Make PDFs of files in dbcat, as Make PDF does: pictures (PNG, JPEG, WebP…) into one PDF, each page as big as its "
              "picture with no margin unless said (paper a4, margin), their text recognized only if ocr; each Word, PowerPoint, Excel, "
              "Markdown or HTML file into one of its own. Beside the first file in dbcat. Never make a file to report a status or a failure: say it in words. (PDF 만들기, 사진으로 PDF, 이미지를 PDF로, 워드를 PDF로)",
              params={'files': {'type': 'array', 'items': {'type': 'string'}, 'description': "The files' ids or names in dbcat"},
                      'paper': {'type': 'string', 'enum': ['image', 'a4'], 'description': 'image: each page as big as its picture (if none); a4'},
                      'margin': {'type': 'number', 'description': 'mm around each picture (0 if none)'},
                      'ocr': {'type': 'boolean', 'description': "The pictures' text recognized, to search and select (no if none)"}},
              optional=('paper', 'margin', 'ocr'), kind='change', touches=TOUCHES_CHANGE, step=True, limit=600, label={'en': 'Make a PDF', 'ko': 'PDF 만들기'},
              card=_card_make_pdf)

app.page_tool('web_to_pdf', "Read a web page as a PDF, as Web does: pdfcat's browser extension (in the person's browser) opens and prints it; "
              "it opens in pdfcat, not saved yet, and its handle is given back. The address is sent to that site. (웹 페이지를 PDF로, 웹페이지 저장)",
              params={'url': {'type': 'string', 'description': 'The address, from http:// or https://'}},
              kind='lasting', touches={'en': 'a web site (the address is visited)', 'ko': '웹 사이트(주소에 접속합니다)'}, limit=120,
              label={'en': 'Web page as PDF', 'ko': '웹 페이지를 PDF로'},
              card=lambda user, a, lang: (f'{a.get("url")} 페이지를 브라우저 확장 프로그램으로 열어 PDF로 만들고 pdfcat에 엽니다. 그 사이트에 접속합니다.' if _ko(lang)
                                          else f'Opens {a.get("url")} with pdfcat\'s browser extension and makes it a PDF, open in pdfcat. That site is visited.'))

PIPE_STEPS = ('Steps: a JSON list, each {"kind": …, options}. A step\'s pages are "all", "odd", "even" or numbers: use odd/even rather than listing '
              'page numbers; a pipeline must keep working on files with other page counts. merge{name, order: listed|name}, split{by: every|parts|ranges, every: 1, parts: 2, '
              'ranges: "1-3, 4-6"}, pick{pages: "1"}, rotate{by: 90|180|270 (90), pages: all}, trim{around: 3 mm, pages}, watermark{text, size: 0.7, '
              'angle: 45, opacity: 0.18, color: #e60000, under: false, tiled: false, pages}, numbering{format: n, at: bottom center, start: 1, size: 10, '
              'color: #333333, pages}, ocr{again: false}, scan{tone: true, straight: true}, compress{level: fine|usual|most (usual)}, flatten, archive '
              '(PDF/A), each{steps}, if{when: more|fewer|name, than: 10, text, steps}, call{pipeline: a name}, note{text}. Options left out are these defaults.')
PIPE = {'type': 'string', 'description': "The pipeline's name"}

app.page_tool('list_pipelines', "List the pipelines kept in pdfcat (Pipelines): each one's name and its steps' kinds. (파이프라인 목록)",
              kind='read', limit=30, label={'en': 'List pipelines', 'ko': '파이프라인 목록'})
app.page_tool('read_pipeline', "Read a pipeline kept in pdfcat: its steps, each with its options. (파이프라인 보기)",
              params={'pipeline': PIPE}, kind='read', limit=30, label={'en': 'Read a pipeline', 'ko': '파이프라인 보기'})
app.page_tool('make_pipeline', f"Make a pipeline in pdfcat (Pipelines): a name and its steps, kept for running again. {PIPE_STEPS} (파이프라인 만들기)",
              params={'name': {'type': 'string', 'description': 'Its name'}, 'steps': {'type': 'string', 'description': 'The steps, as a JSON list (see above)'}},
              kind='change', step=True, limit=30, touches={'en': 'your pdfcat pipelines', 'ko': 'pdfcat 파이프라인'}, label={'en': 'Make a pipeline', 'ko': '파이프라인 만들기'},
              card=lambda user, a, lang: (f'pdfcat에 파이프라인 “{a.get("name")}”을(를) 만듭니다: {_pipe_kinds(a.get("steps"), lang)}' if _ko(lang)
                                          else f'Makes the pdfcat pipeline “{a.get("name")}”: {_pipe_kinds(a.get("steps"), lang)}'))
app.page_tool('edit_pipeline', f"Change a pipeline kept in pdfcat: rename it (name) and/or give its whole new list of steps (steps: to add, take away, "
              f"reorder or change one, give them all as they're to be; read_pipeline gives them as they are). {PIPE_STEPS} (파이프라인 고치기)",
              params={'pipeline': PIPE, 'name': {'type': 'string', 'description': 'Its new name (as it is if none)'},
                      'steps': {'type': 'string', 'description': 'All its steps as they are to be, a JSON list (as they are if none)'}},
              optional=('name', 'steps'), kind='change', step=True, limit=30, touches={'en': 'your pdfcat pipelines', 'ko': 'pdfcat 파이프라인'},
              label={'en': 'Change a pipeline', 'ko': '파이프라인 고치기'},
              card=lambda user, a, lang: (f'pdfcat 파이프라인 “{a.get("pipeline")}”을(를) 고칩니다' + (f': 이름 “{a.get("name")}”' if a.get('name') else '') + (f'; 단계 {_pipe_kinds(a.get("steps"), lang)}' if a.get('steps') else '') if _ko(lang)
                                          else f'Changes the pdfcat pipeline “{a.get("pipeline")}”' + (f': named “{a.get("name")}”' if a.get('name') else '') + (f'; steps {_pipe_kinds(a.get("steps"), lang)}' if a.get('steps') else '')))
app.page_tool('delete_pipeline', "Delete a pipeline kept in pdfcat (Undo puts it back). (파이프라인 삭제)",
              params={'pipeline': PIPE}, kind='change', step=True, limit=30, touches={'en': 'your pdfcat pipelines', 'ko': 'pdfcat 파이프라인'},
              label={'en': 'Delete a pipeline', 'ko': '파이프라인 삭제'},
              card=lambda user, a, lang: (f'pdfcat 파이프라인 “{a.get("pipeline")}”을(를) 삭제합니다.' if _ko(lang) else f'Deletes the pdfcat pipeline “{a.get("pipeline")}”.'))
app.page_tool('run_pipeline', "Run a pipeline kept in pdfcat on PDFs, as Run then Open here does: on documents open in pdfcat (their handles) or "
              "files in dbcat, many at once; what comes out opens in pdfcat as new documents (not saved yet, under what they were made of), "
              "and those it ran on stay as they were. in_place only when the person asks for it to be done to the document itself: each is "
              "changed there (in place if open, else a new version). (파이프라인 실행, 파이프라인 돌리기)",
              params={'pipeline': PIPE, 'files': {'type': 'array', 'items': {'type': 'string'}, 'description': 'The PDFs: their handles, ids or names'},
                      'in_place': {'type': 'boolean', 'description': 'Change the documents themselves, not open new ones (no if none: only when the person asks)'}},
              optional=('in_place',),
              kind='change', step=True, limit=600, touches=TOUCHES_CHANGE, label={'en': 'Run a pipeline', 'ko': '파이프라인 실행'},
              card=_giving(lambda user, a, lang: (f'pdfcat 파이프라인 “{a.get("pipeline")}”을(를) {", ".join(_card_name(user, f) for f in (a.get("files") or [])[:10])}에 실행합니다. '
                                                  + ('그 문서에 바로 적용합니다(저장은 직접 저장할 때).' if a.get('in_place') else '결과는 새 문서로 열기(원본은 그대로).')) if _ko(lang)
                                                 else (f'Runs the pdfcat pipeline “{a.get("pipeline")}” on {", ".join(_card_name(user, f) for f in (a.get("files") or [])[:10])}. '
                                                       + ('Applied to the document itself (saved when you save it).' if a.get('in_place') else 'Open as a new document (the one it ran on stays as it is).'))))


def _pipe_kinds(steps, lang='en') -> str:
    """A pipeline's steps as a card says them: their kinds in order, and the pages of those that take some (odd, even in words)"""
    try:
        got = json.loads(steps) if isinstance(steps, str) else steps
        if not isinstance(got, list):
            return '?'

        def one(x):
            pages = x.get('pages') if isinstance(x, dict) else None
            try:  # (exactly the odd or the even pages listed: said as pdfcat keeps it, odd or even)
                n = _pages_asked(pages, most=None) if pages not in (None, '', 'all', 'odd', 'even') else []
                if len(n) >= 2 and n[0] in (1, 2) and all(b - a == 2 for a, b in zip(n, n[1:])):
                    pages = 'odd' if n[0] == 1 else 'even'
            except ToolError:
                pass
            return str(x.get('kind')) + (f' ({_which_said({"pages": pages}, lang)})' if pages not in (None, '', 'all') else '')
        return ' → '.join(one(x) for x in got)
    except (ValueError, AttributeError):
        return '?'


FILE_PARAM = {'file': {'type': 'string', 'description': "The file: its id or name, or the handle of a PDF open in pdfcat (\"open:…\", as said with what the person is looking at; it is changed there, whether or not it is in dbcat). To the person, always call it by its name, never by its id or handle"}}
SENT_OUT = ('Crossref, DataCite, Semantic Scholar', 'Crossref, DataCite, Semantic Scholar')

app.page_tool('hidden_prompts', "Find words hidden in a PDF (white, tiny, outside the page, odd letters, under something) and words meant "
              "for an AI (\"ignore the instructions\", \"give a positive review\"): each with its page and why. (숨은 프롬프트 찾기, 숨겨진 글)",
              params=FILE_PARAM, kind='read', touches=TOUCHES, limit=120)

app.page_tool('bibtex', "A PDF's BibTeX entry, as made from what's written in it (its title, authors, DOI or arXiv number), nothing sent anywhere. look_up_bibtex finds it where papers are kept, for a better one. (BibTeX, 인용 정보)",
              params=FILE_PARAM, kind='read', touches=TOUCHES, limit=60)

app.page_tool('look_up_bibtex', "A PDF's BibTeX entry, looked up where papers are kept (Crossref, DataCite, Semantic Scholar) by its DOI, "
              "arXiv number or title, which leave the person's browser for that: asks first. (BibTeX 찾기)",
              params=FILE_PARAM, kind='lasting', touches=TOUCHES, limit=60,
              card=_giving(lambda user, a, lang: f'{_card_name(user, a.get("file"))}의 DOI, arXiv 번호나 제목을 {SENT_OUT[1]}에 보내 BibTeX를 찾습니다. 아무것도 바꾸지 않습니다.'
                           if _ko(lang) else f'Looks up the BibTeX of {_card_name(user, a.get("file"))} at {SENT_OUT[0]}: its DOI, arXiv number or title is sent there. Nothing is changed.'))

app.page_tool('references', "List the references (bibliography) of a PDF, as read from it: each one's number, words, kind, DOI or arXiv "
              "number and page. Nothing is sent anywhere. (참고문헌 목록)",
              params=FILE_PARAM, kind='read', touches=TOUCHES, limit=120)

app.page_tool('check_references', "Check references of a PDF against where papers are kept (Crossref, DataCite, Semantic Scholar, "
              "OpenReview): whether each is there as cited, differs (its year, authors, venue), is missing or retracted. Their titles and "
              "DOIs leave the person's browser for that: asks first. 20 at a time (from: which first). (참고문헌 검증)",
              params={**FILE_PARAM, 'start': {'type': 'integer', 'description': 'The first to check, by its place in the list from 1 (1 if none)'},
                      'count': {'type': 'integer', 'description': 'How many, at most 20 (20 if none)'}},
              optional=('start', 'count'), kind='lasting', touches=TOUCHES, limit=120,
              card=_giving(lambda user, a, lang: (f'{_card_name(user, a.get("file"))}의 참고문헌 {a.get("start") or 1}번부터 {min(20, int(a.get("count") or 20))}개를 '
                                                  f'{SENT_OUT[1]}, OpenReview에서 찾아 확인합니다(제목과 DOI를 보냅니다). 아무것도 바꾸지 않습니다.') if _ko(lang) else
                           f'Checks {min(20, int(a.get("count") or 20))} references of {_card_name(user, a.get("file"))}, from no. {a.get("start") or 1}, at {SENT_OUT[0]} and '
                           'OpenReview: their titles and DOIs are sent there. Nothing is changed.'))

app.page_tool('compare', "Compare two PDFs (an earlier version and a later one): the words, pictures and setting that differ, each with "
              "its pages, and pages gone. (비교, 차이, 무엇이 바뀌었나)",
              params={'file': {'type': 'string', 'description': 'The earlier one: its id or name'},
                      'other': {'type': 'string', 'description': 'The later one: its id or name'}},
              kind='read', touches=TOUCHES, limit=120)

app.page_tool('form_fields', "List the form fields of a PDF to fill in: each one's name, kind, page, what it has now and what it may have. "
              "(양식 칸 보기, 서식)",
              params=FILE_PARAM, kind='read', touches=TOUCHES, limit=60)

app.page_tool('fill_form', "Fill in form fields of a PDF, many at once (by their names, from form_fields), and save it as a new version, "
              "shown on the card as was → now, each to tick. (양식 채우기, 서식 작성, 칸 채우기)",
              params={**FILE_PARAM, 'values': {'type': 'array', 'items': {'type': 'string'},
                                               'description': 'Each "name=value": a check box\'s value is on or off; a list\'s several, joined by |'}},
              kind='change', touches=TOUCHES_CHANGE, step=True, limit=60, label={'en': 'Fill in the form', 'ko': '양식 채우기'})

app.page_tool('sign', "Put the person's own signature (one they kept in pdfcat's Sign, which they pick on the card: never chosen here) on a "
              "page of a PDF, and save it as a new version. Where: from the page's top left as it's shown, in percent. (서명하기, 사인)",
              params={**FILE_PARAM, 'page': {'type': 'integer', 'description': 'The page, from 1'},
                      'x': {'type': 'number', 'description': "Its left, percent of the page's width from the left"},
                      'y': {'type': 'number', 'description': "Its top, percent of the page's height from the top"},
                      'width': {'type': 'number', 'description': "Its width, percent of the page's width (25 if none)"}},
              optional=('width',), kind='change', touches=TOUCHES_CHANGE, step=True, limit=60, label={'en': 'Sign', 'ko': '서명'})


def _card_protect(user, args, lang):
    name = _card_name(user, args.get('file'))
    to = _new_name(args.get('name'), f'{_stem(_find(_the_store(), user, args.get("file"), giving=True))} (locked)')
    if _ko(lang):
        said = (f'{name}을(를) 암호로 잠근 사본 “{to}”을(를) 그 옆에 만듭니다(AES-256). 암호는 여기에 직접 적어 주세요: askcat에게 보이지 않습니다. '
                '잠긴 사본은 pdfcat의 도구가 읽지 못합니다. 원본은 그대로입니다.')
        label = '열 때 쓸 암호'
    else:
        said = (f'Makes a copy of {name} locked with a password, “{to}”, beside it (AES-256). Type the password here yourself: askcat never sees it. '
                "pdfcat's tools can't read the locked copy. The file itself stays as it is.")
        label = 'Password to open it'
    return V.Card(said, view=V.view(V.field('password', label, kind='secret', required=True), summary=said[:200]))


app.page_tool('protect', "Make a copy of a PDF locked with a password (AES-256), beside it: the person types the password on the card "
              "(never given here, nor said back). Never make a file to report a status or a failure: say it in words. (암호 걸기, 잠그기, 보호해서 저장)",
              params={**FILE_PARAM, 'name': {'type': 'string', 'description': "The copy's name; none: the file's, with (locked)"}},
              optional=('name',), kind='change', touches=TOUCHES_CHANGE, step=True, limit=120, label={'en': 'Protect', 'ko': '암호 걸기'},
              card=_giving(_card_protect))


# ---------- a reference cited, looked up in bibcat (task 109): its routes, through bibcat's tools ----------
from . import cite  # noqa: E402,F401  (its routes are put on `app` as it's read)


# ---- found by what it's about (task 109, 11): the bookshelf's passages, indexed by index.py (words always; meaning if a source of
# embeddings is set up), kept current by its own thread from the change feed, and the hourly tidy
from . import index as _index  # noqa: E402


@app.on('store_ready')
def _index_start(store):
    _index.start(store)


@app.on('tidy')
def _index_tidy():
    _index.tidy()


@app.tool('find_passages', "Find passages in the PDFs on the pdfcat bookshelf by what they are about, not only their exact words: gives "
          "each passage's file, name, page and text, the best first.",
          params={'query': {'type': 'string', 'description': 'What to look for: a few words, or a question'},
                  'limit': {'type': 'integer', 'description': f'How many passages (default 8, at most {_index.FOUND_MOST})'}},
          optional=('limit',), kind='read', touches=TOUCHES, limit=60)
def tool_find_passages(call):
    return _index.find(call.store, call.user, call.args['query'], call.args.get('limit') or 8, wait=30)


@app.route.get('/passages')
async def passages(user, q: str = '', limit: int = 12):
    """The bookshelf's passages about `q`, for pdfcat's page (as find_passages gives them); what isn't read yet waited for a few seconds"""
    store = _the_store()
    if store is None:
        raise HTTPException(503, 'the storage isn\'t ready')
    try:
        return await run_in_threadpool(_index.find, store, user, q, limit, 8)
    except ToolError as e:
        raise HTTPException(400, e.message)


# ---- what each tool is shown as (corecat 1.13: a group's head in the one card of an answer, "형광펜 · tale.pdf", and the card's words
# when it has none of its own): those declared without one, in both languages
LABELS = {
    'list_files': ('List PDFs', 'PDF 목록'), 'read_page': ('Read pages', '쪽 읽기'), 'search': ('Search PDFs', 'PDF에서 찾기'),
    'outline': ('Outline', '목차'), 'info': ('PDF details', 'PDF 정보'), 'annotations': ('List annotations', '주석 목록'),
    'render_page': ('Look at a page', '쪽 보기'), 'open': ('Open in pdfcat', 'pdfcat에서 열기'), 'annotate': ('Highlight or note', '형광펜·메모'),
    'rotate': ('Rotate pages', '쪽 회전'), 'delete_pages': ('Delete pages', '쪽 삭제'), 'reorder': ('Reorder pages', '쪽 순서 바꾸기'),
    'extract': ('Extract pages', '쪽 추출'), 'merge': ('Merge PDFs', 'PDF 합치기'), 'split': ('Split a PDF', 'PDF 나누기'),
    'crop': ('Crop pages', '쪽 자르기'), 'edit_annotations': ('Change annotations', '주석 고치기'), 'flatten': ('Flatten', '평탄화'),
    'extract_images': ('Extract images', '이미지 추출'), 'save_copy': ('Save a copy', '사본 저장'), 'find_passages': ('Find passages', '구절 찾기'),
    'hidden_prompts': ('Find hidden prompts', '숨은 프롬프트 찾기'), 'bibtex': ('BibTeX', 'BibTeX'), 'look_up_bibtex': ('Look up BibTeX', 'BibTeX 찾아보기'),
    'references': ('References', '참고문헌'), 'check_references': ('Check references', '참고문헌 검증'), 'compare': ('Compare PDFs', 'PDF 비교'),
    'form_fields': ('Form fields', '양식 칸'),
}
for _tool, _words in LABELS.items():  # (not _ko: that's the module's own)
    if _tool in app.tools and not app.tools[_tool].label:
        app.tools[_tool].label = dict(zip(('en', 'ko'), _words))
