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
import json
import os
import re
import secrets
import shutil
import threading
import time
from contextlib import nullcontext
from importlib.metadata import PackageNotFoundError, version as _dist_version
from pathlib import Path

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, StreamingResponse

from corecat import App
from corecat.served import file_answer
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
app = App(name='pdfcat', version=_version(), caps=['open'], sync=True, corecat='>=1.6,<2', web=_web(), framed=True, repo='nda111/pdfcat', picks=True)


app.schema('create table if not exists pdfcat_moved (account integer not null, file_id text not null, node text not null, '
           'at real not null, primary key (account, file_id))')

_store = None  # (the storage, once the server has started it: store_ready)


def _who(user) -> Who:
    return Who(user, 'pdfcat', picks=True)


def _tag(id: str) -> str:
    """What pdfcat's bookshelf locked a file as, until files were locked the same in every app (shelf.ts)"""
    return f'file {id}'


def node_of(db, uid, id: str):
    r = db.one('select node from pdfcat_moved where account = ? and file_id = ?', int(uid), id)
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
        if not folder.is_dir() or not folder.name.isdigit() or int(folder.name) not in accounts:
            continue
        for f in sorted(folder.iterdir()):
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


def files_of(db, uid) -> Path:
    return Path(db.path).parent / 'pdfcat' / str(int(uid))


MAX_ABOUT = 512 * 1024  # (a name and a small picture, locked or not)
SMALL_ABOUT = 4096      # (a name alone: taken with no room left too, so a file can still be called something else)


def room(uid, folder: Path, more: int, but: Path | None = None):
    """Room for `more` bytes of the account's here, held till the `with` ends (507: none). `but`: the file they're in place of.
    What's kept here is in the storage as well, and counted there; but the same content sent under many ids is counted there once, and
    kept here each time: so what this folder has beyond what the storage counts is counted too."""
    here = sum(f.stat().st_size for f in folder.iterdir() if f != but and not f.name.endswith('.part')) if folder.is_dir() else 0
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
    for r in db.q('select file_id, node from pdfcat_moved where account = ?', int(user['id'])):
        if r['file_id'] not in seen and (_store is None or _live(_store, r['node'])):
            out.append({'id': r['file_id'], 'bytes': None, 'about': _about(folder / r['file_id']), 'node': r['node']})
    return {'files': out}


@app.route.put('/files/{id}/about', max_body=MAX_ABOUT)
def put_about(id: str, user, body, db):
    """What's said of a file, in place of what was (a JSON object, kept as it is: the browser locks what's to be locked)"""
    f = files_of(db, user['id']) / id
    if not ID.match(id) or not (f.is_file() or node_of(db, user['id'], id)):
        raise HTTPException(404, 'no such file')
    f.parent.mkdir(parents=True, exist_ok=True)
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
    folder = files_of(db, uid)
    folder.mkdir(parents=True, exist_ok=True)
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
            await run_in_threadpool(_keep, db, uid, id, part, folder / id)
        finally:
            part.unlink(missing_ok=True)
    return {'id': id, 'bytes': size}


def _keep(db, uid: int, id: str, part: Path, f: Path):
    """A file that has come whole, in its place here, and in the storage"""
    with _turns.setdefault(uid, threading.Lock()):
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
    """Every hour: the files of accounts there no longer are, gone with them; and parts of files whose sending stopped halfway"""
    db = app.core.db
    root = Path(db.path).parent / 'pdfcat'
    if not root.is_dir():
        return
    there = {str(r['id']) for r in db.q('select id from users')}
    for folder in root.iterdir():
        if folder.is_dir() and folder.name not in there:
            shutil.rmtree(folder, ignore_errors=True)
        elif folder.is_dir():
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
