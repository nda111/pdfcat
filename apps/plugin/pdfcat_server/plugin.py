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
It carries pdfcat's pages too (web/, put in the wheel by hatch_build.py), for a server's own site (corecat's site.py)."""
import json
import re
import secrets
import shutil
import time
from importlib.metadata import PackageNotFoundError, version as _dist_version
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse

from corecat import App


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
app = App(name='pdfcat', version=_version(), caps=['open'], sync=True, corecat='>=1.5.1,<2', web=_web(), framed=True, repo='nda111/pdfcat')


def files_of(db, uid) -> Path:
    return Path(db.path).parent / 'pdfcat' / str(int(uid))


MAX_ABOUT = 512 * 1024  # (a name and a small picture, locked or not)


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
    return {'files': [{'id': f.name, 'bytes': f.stat().st_size, 'about': _about(f)} for f in sorted(folder.iterdir()) if ID.match(f.name)] if folder.is_dir() else []}


@app.route.put('/files/{id}/about', max_body=MAX_ABOUT)
def put_about(id: str, user, body, db):
    """What's said of a file, in place of what was (a JSON object, kept as it is: the browser locks what's to be locked)"""
    f = files_of(db, user['id']) / id
    if not ID.match(id) or not f.is_file():
        raise HTTPException(404, 'no such file')
    part = f.with_name(f'{id}.about.{secrets.token_hex(4)}.part')
    part.write_text(json.dumps(body))
    part.replace(f.with_name(f'{id}.about'))
    return {'ok': True}


@app.route.put('/files/{id}', max_body=MAX_FILE)
async def put_file(id: str, user, request, db):
    """A file, kept as it's sent (a newer one in its place: saved again from pdfcat), whole or not at all"""
    if not ID.match(id):
        raise HTTPException(400, 'a file is named by 32 hex digits')
    folder = files_of(db, user['id'])
    folder.mkdir(parents=True, exist_ok=True)
    part, size = folder / f'{id}.{secrets.token_hex(4)}.part', 0
    try:
        with open(part, 'wb') as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_FILE:
                    raise HTTPException(413, 'the file is too big')
                out.write(chunk)
        if not size:
            raise HTTPException(400, 'an empty file')
        part.replace(folder / id)
    finally:
        part.unlink(missing_ok=True)
    return {'id': id, 'bytes': size}


@app.route.get('/files/{id}')
def get_file(id: str, user, db):
    f = files_of(db, user['id']) / id
    if not ID.match(id) or not f.is_file():
        raise HTTPException(404, 'no such file')
    return FileResponse(f, media_type='application/octet-stream', headers={'Cache-Control': 'private, no-cache'})


@app.route.delete('/files/{id}')
def delete_file(id: str, user, db):
    if not ID.match(id):
        raise HTTPException(400, 'a file is named by 32 hex digits')
    f = files_of(db, user['id']) / id
    f.unlink(missing_ok=True)
    f.with_name(f'{id}.about').unlink(missing_ok=True)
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
