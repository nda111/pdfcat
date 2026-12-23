"""The bookshelf searched by what it's about (task 109, 11): its PDFs' passages, found for the person in pdfcat (GET /api/pdfcat/passages)
and for askcat (the tool find_passages).

Where it lives: a SQLite file of pdfcat's own, beside its folders in the server's data folder (pdfcat/index/passages.db), not the server's
database: it's made again from the files whenever it's wanted (deleted, it's only read again), it's never in a backup that needn't have it,
and its writing doesn't wait on the server's. Its passages are kept by the object they're of (a file's content, never changed: a new
version is a new object), so a PDF shared with others is read once, and each row is of the account the object is (store_objects.account).

Who sees what: what's found is only ever of the PDFs pdfcat may read for the account *now* (plugin._shelf: its own, those picked for it,
those shared with the person for pdfcat; store.may), asked each time, so a file deleted, put in the trash, unshared or locked is gone
from what's found at once, before the index has caught up. Locked ones (the vault) are never read, nor ones with a password; nothing
that isn't on some account's bookshelf is read.

How it's made: the text is read and cut in pdfwork's process (passages.py), with its limits, never here. By a thread of its own, which
follows the storage's change feed (store_changes: each account's, by a cursor kept here) every POLL seconds: a new version, a file put
in, is read within a minute, a few files at a time (RUN_FILES a job, RUN_SECONDS a run, then it rests). The hourly 'tidy' goes through
every account (what's shared with one is in the sharer's feed, not its own) and drops what's no file's now. And asked before it's caught
up, what's not read yet is read then, for a few seconds (`wait`); what's still not is said.

What ranks them: words (SQLite's FTS5: BM25, English words by their stem, Korean by their start), always there. And, if the server's
installer has set a source of embeddings (`embedder()`: an Ollama or OpenAI-compatible /embeddings, off by default), by meaning too:
each passage's vector beside it, the question's compared with them, and both lists put together (reciprocal rank fusion).

Size: a paper of 12 pages is about 50,000 characters, 60 passages: about 100 KB here with its words' index; 100 such PDFs, 10 MB
(and 20 MB more for vectors of 768 numbers). At most INDEXED_FILES of an account's PDFs (the latest changed), CHARS_MOST characters
of each (passages.py), ACCOUNT_PASSAGES of an account's in all."""
import array
import json
import math
import os
import re
import sqlite3
import threading
import time
import tomllib
import urllib.error
import urllib.request
from pathlib import Path

from corecat import ToolError

POLL = 30               # (seconds between looks at the change feed)
RUN_FILES = 8           # (files read in one job of pdfwork's)
RUN_SECONDS = 90        # (seconds a run of the thread may read for, then it rests till the next)
INDEXED_FILES = 1000    # (an account's PDFs indexed, at most: the latest changed)
ACCOUNT_PASSAGES = 120_000  # (an account's passages, at most: about 100 MB of text)
FOUND_MOST = 30         # (passages found at once, at most)
PER_FILE = 3            # (passages of one file among those found, at most: the others' room)
EMBED_BATCH = 8         # (passages sent for vectors at once: small, so a chat on the same model's computer waits for one at most)
EMBED_PAUSE = 2.0       # (seconds between two of them, at the least; a slow one's (EMBED_SLOW) four times as long as it took)
EMBED_SLOW = 1.0        # (seconds: one taking longer is the computer busy with something else)
START_AFTER = 300       # (seconds after the server starts before the thread's first run: not all at once with everything else)
KEEP_ALIVE = '30s'      # (an Ollama of the installer's keeps its embedding model this long after, not beside a chat model for minutes)
EMBED_TIMEOUT = 30      # (seconds the source of embeddings is waited for)
RETRY_FAILED = 86400    # (seconds before a file that couldn't be read is tried again)
SCHEMA = '''
create table if not exists objects (object text primary key, account integer not null, state text not null, pages integer,
  passages integer not null default 0, cut integer not null default 0, at real not null);
create table if not exists passages_of (id integer primary key, object text not null, page integer not null, text text not null);
create index if not exists passages_of_object on passages_of(object);
create virtual table if not exists passages using fts5(text, content='passages_of', content_rowid='id',
  tokenize='porter unicode61 remove_diacritics 2');
create table if not exists vectors (id integer primary key, object text not null, model text not null, v blob not null);
create index if not exists vectors_object on vectors(object, model);
create table if not exists cursors (account integer primary key, seq integer not null);
'''
# (states: 'ok' read; 'locked' it has a password; 'failed' it couldn't be read; 'too-big' more than pdfwork reads at once)


# ---------- the file ----------
_local = threading.local()      # (a connection of each thread's own: WAL lets them read as one writes)
_lock = threading.RLock()       # (one writer at a time)
_reading = threading.Lock()     # (one reading of files at a time: the thread's, or a question's)


def _db(store) -> sqlite3.Connection:
    at = Path(store.db.path).parent / 'pdfcat' / 'index'
    conns = _local.__dict__.setdefault('conns', {})
    c = conns.get(str(at))
    if c is None:
        at.mkdir(parents=True, exist_ok=True)
        c = sqlite3.connect(at / 'passages.db', isolation_level=None, timeout=30)
        c.row_factory = sqlite3.Row
        c.execute('pragma journal_mode = wal')
        c.execute('pragma synchronous = normal')
        with _lock:
            c.executescript(SCHEMA)
        conns[str(at)] = c
    return c


def _drop(c, objects):
    """These objects' passages and vectors gone (FTS5 told of each passage it had: its content is passages_of)"""
    for o in objects:
        rows = c.execute('select id, text from passages_of where object = ?', (o,)).fetchall()
        c.executemany("insert into passages (passages, rowid, text) values ('delete', ?, ?)", [(r['id'], r['text']) for r in rows])
        c.execute('delete from passages_of where object = ?', (o,))
        c.execute('delete from vectors where object = ?', (o,))
        c.execute('delete from objects where object = ?', (o,))


# ---------- what's read: the bookshelf ----------
def _plugin():
    from . import plugin  # (here: plugin.py imports this one)
    return plugin


def shelf(store, user) -> list[dict]:
    """The PDFs pdfcat may read for the account now, the latest changed first (plugin._shelf), as many as are indexed"""
    return _plugin()._shelf(store, user, most=INDEXED_FILES)


def _objects(store, rows) -> list[dict]:
    """The objects of these, not locked, each once"""
    seen, out = set(), []
    for r in rows:
        if r['locked'] or r['object'] in seen:
            continue
        seen.add(r['object'])
        o = store.db.one('select * from store_objects where id = ?', r['object'])
        if o and not o['locked']:
            out.append(dict(o))
    return out


def _unread(c, objects) -> list[dict]:
    if not objects:
        return []
    have = set()
    ids = [o['id'] for o in objects]
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        # (one that failed is tried again a day later: it may have been the server's trouble, not the file's)
        have |= {r['object'] for r in c.execute(f'select object from objects where object in ({",".join("?" * len(part))}) '
                                                f"and not (state = 'failed' and at < ?)", (*part, time.time() - RETRY_FAILED))}
    return [o for o in objects if o['id'] not in have]


def _count_of(c, account: int) -> int:
    return c.execute('select coalesce(sum(passages), 0) n from objects where account = ?', (account,)).fetchone()['n']


def read(store, objects: list[dict], until: float) -> int:
    """These objects read in pdfwork (RUN_FILES a job) and their passages kept, until `until` (time.monotonic()); how many were"""
    P, c, done = _plugin(), _db(store), 0
    todo = list(objects)
    while todo and time.monotonic() < until:
        # (a job of a few, no more bytes than pdfwork takes at once; one too big alone is said so and not tried again)
        part, size = [], 0
        while todo and len(part) < RUN_FILES and size + todo[0]['size'] <= P.WORK_MOST:
            size += todo[0]['size']
            part.append(todo.pop(0))
        if not part:
            o = todo.pop(0)
            with _lock:
                c.execute("insert or replace into objects (object, account, state, at) values (?, ?, 'too-big', ?)", (o['id'], o['account'], time.time()))
            continue
        if not _reading.acquire(timeout=max(0.0, until - time.monotonic())):
            break
        try:
            said = _job(store, part)
        finally:
            _reading.release()
        if said is None and len(part) > 1:  # (the job itself failed: one of them broke it; each alone, then, while there's time)
            said = []
            for o in part:
                if time.monotonic() >= until:
                    break
                with _reading:
                    said.append((_job(store, [o]) or [{'error': 'failed'}])[0])
        for o, got in zip(part, said or [{'error': 'failed'}] * len(part)):
            _keep(c, o, got)
            done += 1
    return done


def _job(store, objects):
    P = _plugin()
    try:
        with P._work(store, 'passages', objects, seconds=55) as (said, _):
            return said if isinstance(said, list) and len(said) == len(objects) else None
    except ToolError:
        return None


def _keep(c, o, got: dict):
    with _lock:
        c.execute('begin')
        try:
            _drop(c, [o['id']])
            room = ACCOUNT_PASSAGES - _count_of(c, o['account'])
            kept = [p for p in (got.get('passages') or []) if isinstance(p, list) and len(p) == 2][:max(0, room)]
            for page, text in kept:
                cur = c.execute('insert into passages_of (object, page, text) values (?, ?, ?)', (o['id'], int(page), str(text)))
                c.execute('insert into passages (rowid, text) values (?, ?)', (cur.lastrowid, str(text)))
            state = got['error'] if 'error' in got else 'ok'
            c.execute('insert into objects (object, account, state, pages, passages, cut, at) values (?, ?, ?, ?, ?, ?, ?)',
                      (o['id'], o['account'], state, got.get('pages'), len(kept), int(bool(got.get('cut')) or len(kept) < len(got.get('passages') or [])), time.time()))
            c.execute('commit')
        except BaseException:
            c.execute('rollback')
            raise


# ---------- vectors ----------
class Embedder:
    """Where a passage's vector comes from: `embed(texts)` -> one vector each, any length (made unit length here). `model` names what
    made them, kept with each: another model's are never compared with these. askcat's provider would be one (see the report: it has
    no embeddings yet); for now, an Ollama (POST /api/embed) or an OpenAI-compatible server (POST /embeddings) that the installer names"""
    def __init__(self, url: str, model: str, kind: str = 'ollama', key: str = ''):
        self.url, self.model_name, self.kind, self.key = url.rstrip('/'), model, kind, key
        self.model = f'{kind}:{model}'

    def embed(self, texts: list[str]) -> list[list[float]]:
        if self.kind == 'openai':
            at, body = f'{self.url}/embeddings', {'model': self.model_name, 'input': texts}
        else:
            at, body = f'{self.url}/api/embed', {'model': self.model_name, 'input': texts, 'truncate': True, 'keep_alive': KEEP_ALIVE}
        q = urllib.request.Request(at, data=json.dumps(body).encode(), method='POST', headers={
            'Content-Type': 'application/json', 'User-Agent': 'pdfcat-server', **({'Authorization': f'Bearer {self.key}'} if self.key else {})})
        with urllib.request.urlopen(q, timeout=EMBED_TIMEOUT) as r:
            said = json.loads(r.read())
        got = [d['embedding'] for d in sorted(said['data'], key=lambda d: d['index'])] if self.kind == 'openai' else said['embeddings']
        if len(got) != len(texts):
            raise ValueError('not one vector each')
        return [_unit(v) for v in got]


class Busy(Exception):
    """The source of embeddings is busy with someone's chat: the rest later"""


class AskcatEmbedder(Embedder):
    """askcat's embeddings (askcat 1.x dev.36: its 'embed' answer on corecat's app bus), as the account: the server's own embedding model,
    the admin's default or else its first. Its name is learnt as it's first asked, and kept a while (ASKCAT_KEPT): a default changed
    meanwhile makes vectors of another model, never mixed with these. Not there (no askcat, off, no embedding model): None from of()"""
    def __init__(self, user, model: str, limits: dict):
        self.user, self.model_name, self.kind, self.key, self.url = user, model, 'askcat', '', ''
        self.model = f'askcat:{model}'
        self.most = max(1, min(EMBED_BATCH, int(limits.get('texts') or EMBED_BATCH)))

    @staticmethod
    def _ask(user, texts: list[str]) -> dict:
        core = getattr(_plugin().app, 'core', None)
        if core is None:
            raise RuntimeError('the server is not running')
        said = core.plugins.ask('askcat', 'embed', user, {'texts': texts}, 'pdfcat')
        if not (isinstance(said, dict) and isinstance(said.get('vectors'), list) and said.get('model')):
            raise ValueError('askcat gave no vectors')
        return said

    @staticmethod
    def _busy(user) -> bool:
        core = _plugin().app.core
        said = core.plugins.ask('askcat', 'embed', user, {'texts': []}, 'pdfcat')
        return bool(isinstance(said, dict) and said.get('busy'))

    @classmethod
    def of(cls, user) -> 'AskcatEmbedder | None':
        uid = int(user['id'])
        at, made = _askcat_seen.get(uid, (0.0, None))
        if time.monotonic() - at < ASKCAT_KEPT:
            return made
        try:
            said = cls._ask(user, ['pdfcat'])
            made = cls(user, str(said['model']), said.get('limits') or {})
        except Exception:  # noqa: BLE001  (askcat not there, off for the account or with no embedding model: words only)
            made = None
        _askcat_seen[uid] = (time.monotonic(), made)
        return made

    checks = True  # (askcat after dev.36 answers an empty ask with only {busy, limits}: looked at before each batch)

    def embed(self, texts: list[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), self.most):
            if self.checks and len(texts) > 1:
                try:
                    if self._busy(self.user):
                        raise Busy()
                except Busy:
                    raise
                except Exception:  # noqa: BLE001  (an askcat that doesn't answer that: told by the batch's answer instead)
                    AskcatEmbedder.checks = False
            try:
                said = self._ask(self.user, texts[i:i + self.most])
            except (LookupError, RuntimeError) as e:
                raise ValueError(str(e)) from None
            if said.get('busy'):
                raise Busy()  # (a chat or a run of askcat's going: it comes first)
            if str(said['model']) != self.model_name:
                _askcat_seen.pop(int(self.user['id']), None)  # (another model now: learnt again next time)
                raise ValueError(f"askcat's embedding model is {said['model']} now")
            if len(said['vectors']) != len(texts[i:i + self.most]):
                raise ValueError('not one vector each')
            out += [_unit(v) for v in said['vectors']]
        return out


ASKCAT_KEPT = 300  # (seconds what askcat said of its embeddings is kept: whether it's there, and its model)
_askcat_seen: dict[int, tuple[float, 'AskcatEmbedder | None']] = {}


def _unit(v) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


_given: list = []  # (one set here, in place of the configured: tests, or a source another app gives later)


def embedder(user=None) -> Embedder | None:
    """The source of embeddings, if the installer has set one: PDFCAT_EMBED_URL and PDFCAT_EMBED_MODEL (and PDFCAT_EMBED_KIND: ollama, the
    default, or openai; PDFCAT_EMBED_KEY), else config.toml's [pdfcat] embed_url, embed_model, embed_kind, embed_key. Read afresh each
    time. None: words only. The passages' text is sent there: the installer's to choose (a local Ollama keeps it on the computer)"""
    if _given:
        return _given[0]
    said = {k: os.environ.get(f'PDFCAT_EMBED_{k.upper()}') for k in ('url', 'model', 'kind', 'key')}
    if not (said['url'] and said['model']):
        P = _plugin()
        try:
            with open(Path(P.app.core.config.data_dir) / 'config.toml', 'rb') as f:
                t = tomllib.load(f).get('pdfcat') or {}
            said = {k: t.get(f'embed_{k}') for k in ('url', 'model', 'kind', 'key', 'remote')}
        except (OSError, tomllib.TOMLDecodeError, AttributeError):
            said = {'url': None, 'model': None}
    if not (isinstance(said['url'], str) and re.match(r'^https?://', said['url']) and isinstance(said['model'], str) and said['model']):
        return AskcatEmbedder.of(user) if user is not None else None  # (none set up: askcat's, if it gives any)
    # (the passages' text goes there: this computer's own by default; another only if the installer says so, PDFCAT_EMBED_REMOTE=1 or
    # [pdfcat] embed_remote = true)
    if not _loopback(said['url']) and not (os.environ.get('PDFCAT_EMBED_REMOTE') == '1' or said.get('remote') is True):
        print(f'pdfcat: the source of embeddings {said["url"]!r} is not on this computer; set PDFCAT_EMBED_REMOTE=1 to use it', flush=True)
        return None
    return Embedder(said['url'], said['model'], 'openai' if said.get('kind') == 'openai' else 'ollama', said.get('key') or '')


def _loopback(url: str) -> bool:
    """Whether it's this computer's own (localhost, 127.0.0.0/8, ::1)"""
    import ipaddress
    import urllib.parse
    host = (urllib.parse.urlsplit(url).hostname or '').lower()
    if host == 'localhost':
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def use(e: Embedder | None):
    """This source of embeddings from now on (None: as configured)"""
    _given[:] = [e] if e else []


def embed(store, e: Embedder, objects: list[str], until: float) -> bool:
    """Vectors for these objects' passages that have none of e's, until `until`; False if the source failed"""
    c = _db(store)
    for o in objects:
        rows = c.execute('select p.id, p.text from passages_of p where p.object = ? and not exists '
                         '(select 1 from vectors v where v.id = p.id and v.model = ?) order by p.id', (o, e.model)).fetchall()
        for i in range(0, len(rows), EMBED_BATCH):
            if time.monotonic() >= until:
                return True
            part = rows[i:i + EMBED_BATCH]
            began = time.monotonic()
            try:
                vs = e.embed([r['text'] for r in part])
            except Busy:
                return True  # (the rest at the next run)
            except (OSError, ValueError, KeyError, TypeError, urllib.error.URLError) as err:
                print(f'pdfcat: the source of embeddings failed ({e.model}): {err}')
                return False
            with _lock:
                c.executemany('insert or replace into vectors (id, object, model, v) values (?, ?, ?, ?)',
                              [(r['id'], o, e.model, array.array('f', v).tobytes()) for r, v in zip(part, vs)])
            # (low in priority: a pause after each, longer if it was slow, the computer being busy with something else meanwhile)
            took = time.monotonic() - began
            rest = max(EMBED_PAUSE, 4 * took if took > EMBED_SLOW else 0)
            if time.monotonic() + rest >= until:
                return True
            time.sleep(rest)
    return True


# ---------- asked ----------
STOP = set('a an and are as at be by for from has have how in into is it its of on or that the this to was were what when where which '
           'who why with about does do did can could should would there their them they we you your our'.split())
PARTICLES = ('으로써', '으로서', '에서는', '에게서', '까지', '부터', '에서', '에게', '으로', '처럼', '보다', '라는', '이란', '하는', '하고',
             '은', '는', '이', '가', '을', '를', '의', '에', '와', '과', '로', '도', '만', '란')


def _terms(q: str) -> list[str]:
    words = re.findall(r'\w+', q.casefold())
    kept = [w for w in words if w not in STOP and (len(w) > 1 or not w.isascii())] or words
    out = []
    for w in kept[:24]:
        if re.search(r'[\uac00-\ud7a3]', w):
            for p in PARTICLES:  # (Korean: by its start, its endings off: 고양이의 -> 고양이*)
                if w.endswith(p) and len(w) - len(p) >= 2:
                    w = w[:-len(p)]
                    break
            term = f'"{w}"*'
        else:
            term = f'"{w}"'
        if term not in out:
            out.append(term)
    return out


def match(q: str) -> str:
    """The question as FTS5 asks it: any of its words (BM25 ranks those with more of them, and rarer ones, first)"""
    return ' OR '.join(_terms(q))


def _by_words(c, q: str, objects: list[str], most: int) -> list[sqlite3.Row]:
    m = match(q)
    if not m or not objects:
        return []
    marks = ','.join('?' * len(objects))
    return c.execute(f'select p.id, p.object, p.page, p.text, bm25(passages) s from passages join passages_of p on p.id = passages.rowid '
                     f'where passages match ? and p.object in ({marks}) order by s limit ?', (m, *objects, most)).fetchall()


def _without_vectors(c, e: Embedder, objects: list[str]) -> bool:
    marks = ','.join('?' * len(objects))
    return bool(c.execute(f'select 1 from passages_of p where p.object in ({marks}) and not exists (select 1 from vectors v where v.id = p.id '
                          'and v.model = ?) limit 1', (*objects, e.model)).fetchone())


def _by_meaning(c, e: Embedder, q: str, objects: list[str], most: int) -> list[sqlite3.Row] | None:
    """The passages nearest the question (cosine), or None if it can't be asked (or askcat is busy with a chat: its turn would keep
    the person's search waiting, up to minutes, so by words this time)"""
    try:
        if isinstance(e, AskcatEmbedder) and AskcatEmbedder.checks and AskcatEmbedder._busy(e.user):
            return None
    except Exception:  # noqa: BLE001  (an askcat that can't say: asked as it is)
        pass
    try:
        qv = e.embed([q])[0]
    except (OSError, ValueError, KeyError, TypeError, IndexError, urllib.error.URLError):
        return None
    marks = ','.join('?' * len(objects))
    near = []
    for r in c.execute(f'select id, v from vectors where model = ? and object in ({marks})', (e.model, *objects)):
        v = array.array('f')
        v.frombytes(r['v'])
        if len(v) == len(qv):
            near.append((sum(a * b for a, b in zip(qv, v)), r['id']))
    near.sort(reverse=True)
    ids = [i for _, i in near[:most]]
    if not ids:
        return []
    rows = {r['id']: r for r in c.execute(f'select id, object, page, text from passages_of where id in ({",".join("?" * len(ids))})', ids)}
    return [rows[i] for i in ids if i in rows]


def find(store, user, query: str, limit: int = 8, wait: float = 10) -> dict:
    """Passages of the account's bookshelf about `query`, the best first (PER_FILE of one file at most): each its file (node), name,
    page and text. What isn't read yet is read first, for `wait` seconds at most"""
    query = re.sub(r'\s+', ' ', str(query or '')).strip()[:500]
    if not query:
        raise ToolError('bad-args', 'Say what to look for.')
    limit = max(1, min(FOUND_MOST, int(limit or 8)))
    P = _plugin()
    rows = shelf(store, user)
    objects = _objects(store, rows)
    c, until = _db(store), time.monotonic() + wait
    unread = _unread(c, objects)
    if unread:
        read(store, unread, until)
        unread = _unread(c, objects)
        if unread:
            wake(int(user['id']))
    ok = {r['object'] for r in c.execute(f'select object from objects where state = ? and object in ({",".join("?" * len(objects))})',
                                         ('ok', *[o['id'] for o in objects]))} if objects else set()
    ids = [o['id'] for o in objects if o['id'] in ok]
    e, by = embedder(user), 'words'
    words = _by_words(c, query, ids, limit * 8)
    meant = None
    if e and ids:
        # (only the question: the passages get theirs in the thread, slowly, not while someone waits; those without one yet are found by
        # their words meanwhile)
        meant = _by_meaning(c, e, query, ids, limit * 8)
        if _without_vectors(c, e, ids):
            wake(int(user['id']))
    if meant is not None:
        by = 'meaning and words'
        # (reciprocal rank fusion: each list's rank, not its score, as the two scores can't be compared)
        score: dict[int, float] = {}
        rowof = {}
        for ranked in (words, meant):
            for k, r in enumerate(ranked):
                score[r['id']] = score.get(r['id'], 0) + 1 / (60 + k)
                rowof[r['id']] = r
        ranked = [rowof[i] for i in sorted(score, key=lambda i: -score[i])]
    else:
        ranked = list(words)
    # (each file's node, as the person sees it: the latest changed of those with that content)
    node = {}
    for r in rows:
        node.setdefault(r['object'], r)
    out, per = [], {}
    for r in ranked:
        n = node.get(r['object'])
        if not n or per.get(n['id'], 0) >= PER_FILE:
            continue
        per[n['id']] = per.get(n['id'], 0) + 1
        out.append({'file': n['id'], 'name': P._name_shown(n), 'page': r['page'], 'text': r['text']})
        if len(out) >= limit:
            break
    said = {'passages': out, 'searched': len(ids), 'by': by}
    if unread:
        said['not_read_yet'] = len(unread)
    left = [o for o in objects if o['id'] not in ok and o['id'] not in {u['id'] for u in unread}]
    if left:
        said['unreadable'] = len(left)
    locked = sum(1 for r in rows if r['locked'])
    if locked:
        said['locked'] = locked
    if by == 'words':
        said['note'] = ('Found by the words in it (no model for meaning is set up on this server): if little is found, try other words '
                        'for the same idea.')
    if not out and not ids:
        said['note'] = 'There is no PDF with text to search on the bookshelf yet.'
    return said


# ---------- kept current ----------
_wake = threading.Event()
_asked: set[int] = set()  # (accounts to look at first, at the next run: one that asked before it was caught up)
_sweep = threading.Event()  # (every account, at the next run: tidy)
_thread: threading.Thread | None = None
_store = None


def wake(uid: int | None = None):
    if uid is not None:
        _asked.add(uid)
    _wake.set()


def start(store):
    """As the server starts (store_ready): the thread that keeps it current, once; every account looked at first"""
    global _thread, _store
    _store = store
    _db(store)
    _sweep.set()
    if os.environ.get('PDFCAT_INDEX') == 'off' or (_thread and _thread.is_alive()):
        return
    _thread = threading.Thread(target=_loop, name='pdfcat-index', daemon=True)
    _thread.start()
    _wake.set()


def _loop():
    # (a while after the server's up: what's started with it, and the people's first chats, first)
    time.sleep(float(os.environ.get('PDFCAT_INDEX_START') or START_AFTER))
    while True:
        _wake.wait(POLL)
        _wake.clear()
        try:
            run(_store)
        except Exception as e:  # noqa: BLE001 (tried again at the next)
            print(f'pdfcat: the bookshelf index could not be brought up to date: {e}')


def run(store, seconds: float = RUN_SECONDS):
    """One run: the accounts whose files changed since it last looked (their change feed), those that asked, or (after tidy) all;
    each one's bookshelf read where it isn't yet, and what's no file's now dropped. Bounded: `seconds`, then the rest at the next"""
    if store is None:
        return
    c, until, db = _db(store), time.monotonic() + seconds, store.db
    heads = {r['account']: r['n'] for r in db.q('select account, max(seq) n from store_changes group by account')}
    seen = {r['account']: r['seq'] for r in c.execute('select account, seq from cursors')}
    every = _sweep.is_set()
    _sweep.clear()
    todo = set(_asked) | {a for a, n in heads.items() if seen.get(a) != n}
    if every:
        todo |= {r['id'] for r in db.q('select id from users')}
    _asked.difference_update(todo)
    for uid in sorted(todo):
        if time.monotonic() >= until:
            _asked.add(uid)  # (the rest, at the next run)
            _wake.set()
            continue
        user = db.one('select * from users where id = ?', uid)
        if user:
            objects = _objects(store, shelf(store, user))
            read(store, _unread(c, objects), until)
            if (e := embedder(user)) is not None:
                embed(store, e, [o['id'] for o in objects], until)
            if _unread(c, objects):
                _asked.add(uid)
                _wake.set()
        _forget(store, uid)
        if uid in heads:
            with _lock:
                c.execute('insert or replace into cursors (account, seq) values (?, ?)', (uid, heads[uid]))
    if every:
        _forget(store, None)


def _forget(store, uid: int | None):
    """What's no file's now (an earlier version, one deleted for good, an account's that's gone): dropped. `uid`: that account's only"""
    c, db = _db(store), store.db
    had = [r['object'] for r in c.execute('select object from objects' + (' where account = ?' if uid is not None else ''), (() if uid is None else (uid,)))]
    gone = []
    for i in range(0, len(had), 500):
        part = had[i:i + 500]
        marks = ','.join('?' * len(part))
        live = {r['object'] for r in db.q(f'select distinct n.object from store_nodes n join store_objects o on o.id = n.object '
                                          f'where n.object in ({marks}) and o.locked = 0', *part)}
        gone += [o for o in part if o not in live]
    if gone:
        with _lock:
            c.execute('begin')
            try:
                _drop(c, gone)
                c.execute('commit')
            except BaseException:
                c.execute('rollback')
                raise
    if uid is None:
        users = {r['id'] for r in db.q('select id from users')}
        with _lock:
            for r in c.execute('select account from cursors').fetchall():
                if r['account'] not in users:
                    c.execute('delete from cursors where account = ?', (r['account'],))


def tidy():
    """Every hour: every account looked at, at the next run (what's shared with one isn't in its own feed), and what's no file's dropped"""
    _sweep.set()
    _wake.set()
    if _thread is None and _store is not None:  # (no thread (PDFCAT_INDEX=off): done here)
        run(_store)
