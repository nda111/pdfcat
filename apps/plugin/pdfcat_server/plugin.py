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
import resource
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager, nullcontext
from importlib.metadata import PackageNotFoundError, version as _dist_version
from pathlib import Path

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, StreamingResponse

from corecat import App, File, Picture, Result, ToolError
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
app = App(name='pdfcat', version=_version(), caps=['open'], sync=True, corecat='>=1.12.0.dev0,<2', web=_web(), framed=True, repo='nda111/pdfcat', picks=True)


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


def _find(store, user, asked) -> dict:
    """The bookshelf's file of that id or name (exactly, then in any case), unlocked; ToolError if none, two, or locked"""
    asked, shelf = str(asked).strip(), _shelf(store, user)
    found = [r for r in shelf if r['id'] == asked] or [r for r in shelf if not r['name_locked'] and r['name'] == asked] or \
        [r for r in shelf if not r['name_locked'] and r['name'].casefold() == asked.casefold()]
    if not found:
        raise ToolError('not-found', f'No PDF on the bookshelf has the id or name {asked!r}. Use pdfcat_list_files to see them.')
    if len(found) > 1:
        raise ToolError('bad-args', f'More than one PDF is called {asked!r}: give its id instead. ' +
                        ', '.join(f"{r['id']} ({r['size']} bytes)" for r in found[:10]))
    r = found[0]
    if r['locked']:
        raise ToolError('locked', "It is locked with the person's vault: open it in pdfcat to read or change it.")
    return r


def _object(store, r):
    return store.db.one('select * from store_objects where id = ?', r['object'])


def _pages_asked(said, most: int | None = PAGES_AT_ONCE, every: int | None = None, keep_order=False) -> list[int]:
    """"3", "3-5", "1,4,7-8" (or "all", if `every` pages there are) as page numbers from 1, none twice (in the order said if
    `keep_order`, else sorted); ToolError if it isn't that, or more than `most`"""
    said = str(said).strip().lower()
    if said in ('all', '*') and every:
        out = list(range(1, every + 1))
    else:
        out = []
        for part in said.replace(' ', '').replace('–', '-').split(','):
            a, dash, b = part.partition('-')
            if not a.isdigit() or (dash and not b.isdigit()) or int(a) < 1 or (dash and int(b) < int(a)):
                raise ToolError('bad-args', f'pages is like "3", "3-5" or "1,4"{" or all" if every else ""}: not {said!r}.')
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


def _put(store, user, path: Path, *, replace: dict | None = None, parent: str | None = None, name: str = '') -> dict:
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
                         name=name, size=size, type='application/pdf', sha256=whole.hexdigest(), blocks=[[x, len(b)] for x, b in pieces],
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
            raise ToolError('not-allowed', 'pdfcat may not save to that file (it was shared to read only?): use pdfcat_extract to make a copy.') from None
        raise ToolError('failed', f'It was not saved ({e.detail}).') from None


def _saved(r, before: int | None, now: int, done: str) -> Result:
    name = _name_shown(r)
    return Result(f'{done} "{name}" and saved it as a new version ({before} → {now} pages). The earlier version is kept in dbcat: '
                  'restore it there to undo.' if before is not None and before != now else
                  f'{done} "{name}" and saved it as a new version. The earlier version is kept in dbcat: restore it there to undo.',
                  data={'file': r['id'], 'name': name, 'pages': now})


def _the_store():
    return _store if _store is not None else getattr(app.core, 'store', None)


def _card_name(user, asked) -> str:
    try:
        return f'"{_name_shown(_find(_the_store(), user, asked))}"'
    except ToolError:
        return f'"{asked}"'


def _ko(lang) -> bool:
    return str(lang or '').startswith('ko')


# ---- reading
@app.tool('list_files', "List the PDFs on the person's pdfcat bookshelf: each file's id, name, number of pages and size.",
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


@app.tool('read_page', 'Read pages of a PDF on the pdfcat bookshelf: gives the text of those pages (at most 10 at once).',
          params={'file': {'type': 'string', 'description': "The file's id from pdfcat_list_files, or its name"},
                  'pages': {'type': 'string', 'description': 'Which pages, from 1: "3", "3-5" or "1,4"'}},
          kind='read', touches=TOUCHES)
def tool_read_page(call):
    store = call.store
    pages = _pages_asked(call.args['pages'])
    r = _find(store, call.user, call.args['file'])
    o = _object(store, r)
    most = _pages_of(store, r)
    if most is not None and pages[-1] > most:
        raise ToolError('bad-args', f'It has {most} pages: ask for pages 1 to {most}.')
    name = _name_shown(r)
    return Result(f'{name}, page{"s" if len(pages) > 1 else ""} {", ".join(map(str, pages))}' + (f' of {most}' if most else '') + '.',
                  files=[File(r['id'], pages=pages, name=name, type=o['type'] or 'application/pdf', size=o['size'])])


@app.tool('search', 'Search the text of PDFs on the pdfcat bookshelf for words: gives each place found, its page and the text around it.',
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
          params={'file': {'type': 'string', 'description': "The file's id or name"}}, kind='read', touches=TOUCHES)
def tool_outline(call):
    r = _find(call.store, call.user, call.args['file'])
    with _work(call.store, 'outline', [_object(call.store, r)]) as (said, _):
        pass
    if not said['outline']:
        said['note'] = 'It has no outline: use pdfcat_search, or read its first pages.'
    return {'file': r['id'], 'name': _name_shown(r), **said}


@app.tool('info', "Get a PDF's details from the pdfcat bookshelf: its title, author and other metadata, pages, page sizes, size and versions.",
          params={'file': {'type': 'string', 'description': "The file's id or name"}}, kind='read', touches=TOUCHES)
def tool_info(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    o = _object(store, r)
    with _work(store, 'info', [o]) as (said, _):
        pass
    _pages[o['id']] = said['pages']
    versions = store.db.one('select count(*) n from store_versions where node = ?', r['id'])['n']
    return {'file': r['id'], 'name': _name_shown(r), 'bytes': r['size'], 'changed': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(r['changed'])),
            'versions': versions + 1, **({'shared': True} if r['account'] != int(call.user['id']) else {}), **said}


@app.tool('annotations', "List the highlights and notes in a PDF on the pdfcat bookshelf: each one's page, kind, the text it marks and its note.",
          params={'file': {'type': 'string', 'description': "The file's id or name"},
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
          params={'file': {'type': 'string', 'description': "The file's id or name"},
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


def _card_annotate(user, args, lang):
    name, what = _card_name(user, args.get('file')), args.get('kind')
    text, note = (args.get('text') or '').strip(), (args.get('note') or '').strip()
    if _ko(lang):
        return (f'{name} {args.get("page")}쪽에 ' + (f'“{text}”에 형광펜을' if what == 'highlight' else ('“' + text + '” 옆에 메모를' if text else '메모를')) +
                ' 더해 새 버전으로 저장합니다.' + (f' 메모: “{note}”' if note else ''))
    return (f'Adds a {"highlight over “" + text + "”" if what == "highlight" else "note" + (" beside “" + text + "”" if text else "")} on page '
            f'{args.get("page")} of {name}, saved as a new version.' + (f' Note: “{note}”' if note else ''))


@app.tool('annotate', 'Add a highlight over words on a page of a PDF, or a note, and save it as a new version: gives what it marked.',
          params={'file': {'type': 'string', 'description': "The file's id or name"},
                  'page': {'type': 'integer', 'description': 'The page, from 1'},
                  'kind': {'type': 'string', 'enum': ['highlight', 'note'], 'description': 'A highlight over text, or a note (a comment) on the page'},
                  'text': {'type': 'string', 'description': 'The exact words on the page to highlight (or the note goes beside); they must be there once'},
                  'note': {'type': 'string', 'description': "The comment's words"},
                  'color': {'type': 'string', 'enum': sorted(['yellow', 'green', 'blue', 'pink', 'red']), 'description': 'yellow if none'}},
          optional=('text', 'note', 'color'), kind='change', touches=TOUCHES_CHANGE, card=_card_annotate, limit=60)
def tool_annotate(call):
    store, a = call.store, call.args
    if a['kind'] == 'note' and not (a.get('note') or '').strip():
        raise ToolError('bad-args', 'A note needs its words: give note.')
    if int(a['page']) < 1:
        raise ToolError('bad-args', 'page is from 1.')
    r = _find(store, call.user, a['file'])
    with _work(store, 'annotate', [_object(store, r)], seconds=55, out=True, page=int(a['page']), kind=a['kind'], text=a.get('text') or '',
               note=a.get('note') or '', color=a.get('color') or 'yellow') as (said, made):
        _put(store, call.user, made, replace=r)
    out = _saved(r, None, said['pages'], f'Added a {a["kind"]} on page {a["page"]} of')
    out.data['marked'] = said.get('over', '')
    return out


def _card_pages(verb_en, verb_ko):
    def card(user, args, lang):
        name, pages = _card_name(user, args.get('file')), args.get('pages') or 'all'
        extra = f' ({args["degrees"]}°)' if args.get('degrees') else ''
        if _ko(lang):
            return f'{name}의 {pages}쪽을 {verb_ko}{extra} 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.'
        return f'{verb_en.capitalize()} pages {pages} of {name}{extra}, saved as a new version. The earlier version stays in dbcat.'
    return card


@app.tool('rotate', 'Turn pages of a PDF clockwise and save it as a new version: gives its pages after.',
          params={'file': {'type': 'string', 'description': "The file's id or name"},
                  'pages': {'type': 'string', 'description': 'Which pages: "3", "3-5", "1,4" or "all"'},
                  'degrees': {'type': 'string', 'enum': ['90', '180', '270'], 'description': 'How far clockwise'}},
          kind='change', touches=TOUCHES_CHANGE, card=_card_pages('turns', '시계 방향으로 돌려'), limit=60)
def tool_rotate(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    every = _pages_of(store, r)
    pages = _pages_asked(call.args['pages'], most=None, every=every)
    with _work(store, 'rotate', [_object(store, r)], seconds=55, out=True, pages=pages, degrees=int(call.args['degrees'])) as (said, made):
        _put(store, call.user, made, replace=r)
    return _saved(r, None, said['pages'], f'Turned pages {_span(pages)} {call.args["degrees"]}° in')


@app.tool('delete_pages', 'Delete pages from a PDF and save it as a new version: gives how many pages are left.',
          params={'file': {'type': 'string', 'description': "The file's id or name"},
                  'pages': {'type': 'string', 'description': 'Which pages to delete: "3", "3-5" or "1,4"'}},
          kind='change', touches=TOUCHES_CHANGE, card=_card_pages('deletes', '지우고'), limit=60)
def tool_delete_pages(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    pages, before = _pages_asked(call.args['pages'], most=None), _pages_of(store, r)
    with _work(store, 'delete_pages', [_object(store, r)], seconds=55, out=True, pages=pages) as (said, made):
        _put(store, call.user, made, replace=r)
    return _saved(r, before, said['pages'], f'Deleted pages {_span(pages)} from')


def _card_reorder(user, args, lang):
    name = _card_name(user, args.get('file'))
    if _ko(lang):
        return f'{name}의 쪽을 {args.get("order")} 순서로 바꿔 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.'
    return f'Puts the pages of {name} in the order {args.get("order")}, saved as a new version. The earlier version stays in dbcat.'


@app.tool('reorder', 'Put the pages of a PDF in a new order and save it as a new version: gives its pages after.',
          params={'file': {'type': 'string', 'description': "The file's id or name"},
                  'order': {'type': 'string', 'description': 'Every page once, in the new order: "3,1,2,4-12"'}},
          kind='change', touches=TOUCHES_CHANGE, card=_card_reorder, limit=60)
def tool_reorder(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    order = _pages_asked(call.args['order'], most=None, keep_order=True)
    with _work(store, 'reorder', [_object(store, r)], seconds=55, out=True, order=order) as (said, made):
        _put(store, call.user, made, replace=r)
    return _saved(r, None, said['pages'], 'Put the pages in a new order in')


def _new_name(asked, fallback: str) -> str:
    name = str(asked or '').strip().replace('/', '_').replace('\\', '_')[:200] or fallback
    return name if name.lower().endswith('.pdf') else f'{name}.pdf'


def _stem(r) -> str:
    n = _name_shown(r) or 'document.pdf'
    return n[:-4] if n.lower().endswith('.pdf') else n


def _made(n, pages: int, said: str) -> Result:
    return Result(f'{said} "{n["name"]}" ({pages} pages). Delete it in dbcat to undo.', data={'file': n['id'], 'name': n['name'], 'pages': pages})


def _card_extract(user, args, lang):
    name = _card_name(user, args.get('file'))
    if _ko(lang):
        return f'{name}의 {args.get("pages")}쪽으로 새 PDF를 만들어 그 옆에 둡니다. 원본은 그대로입니다.'
    return f'Makes a new PDF of pages {args.get("pages")} of {name}, beside it. The file itself stays as it is.'


@app.tool('extract', 'Make a new PDF of some pages of a PDF, beside it (the file itself stays as it is): gives the new file.',
          params={'file': {'type': 'string', 'description': "The file's id or name"},
                  'pages': {'type': 'string', 'description': 'Which pages, in this order: "3-5" or "1,4"'},
                  'name': {'type': 'string', 'description': "The new file's name; none: the file's, with the pages"}},
          optional=('name',), kind='change', touches=TOUCHES_CHANGE, card=_card_extract, limit=60)
def tool_extract(call):
    store, r = call.store, _find(call.store, call.user, call.args['file'])
    pages = _pages_asked(call.args['pages'], most=None, keep_order=True)
    name = _new_name(call.args.get('name'), f'{_stem(r)} (p. {_span(sorted(pages))})')
    with _work(store, 'extract', [_object(store, r)], seconds=55, out=True, pages=pages) as (said, made):
        n = _put(store, call.user, made, parent=r['parent'] if r['account'] == int(call.user['id']) else None, name=name)
    return _made(n, said['pages'], f'Made pages {_span(pages)} of "{_name_shown(r)}" a new PDF,')


def _card_merge(user, args, lang):
    names = ', '.join(_card_name(user, f) for f in (args.get('files') or []))
    if _ko(lang):
        return f'{names}을(를) 이 순서로 합쳐 새 PDF를 만듭니다. 원본들은 그대로입니다.'
    return f'Makes a new PDF of {names}, one after another in this order. The files themselves stay as they are.'


@app.tool('merge', 'Make a new PDF of several PDFs one after another, beside the first (they stay as they are): gives the new file.',
          params={'files': {'type': 'array', 'items': {'type': 'string'}, 'description': 'The files (ids or names), in order: 2 to 20'},
                  'name': {'type': 'string', 'description': "The new file's name; none: the first's, merged"}},
          optional=('name',), kind='change', touches=TOUCHES_CHANGE, card=_card_merge, limit=90)
def tool_merge(call):
    store, asked = call.store, list(call.args['files'])
    if not 2 <= len(asked) <= 20:
        raise ToolError('bad-args', 'files is 2 to 20 PDFs.')
    rows = [_find(store, call.user, f) for f in asked]
    name = _new_name(call.args.get('name'), f'{_stem(rows[0])} (merged)')
    with _work(store, 'merge', [_object(store, r) for r in rows], seconds=85, out=True) as (said, made):
        n = _put(store, call.user, made, parent=rows[0]['parent'] if rows[0]['account'] == int(call.user['id']) else None, name=name)
    return _made(n, said['pages'], f'Made {len(rows)} PDFs one,')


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
