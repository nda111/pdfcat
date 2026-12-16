"""pdfcat's plugin (apps/plugin) in a CSW Studio server (corecat-server, the release pinned in pyproject.toml): found by its entry point
as the server starts, as hubcat's is; known to the server with what it answers (`open`) and the repository's version; the account's data
synced (/api/pdfcat/sync); the bookshelf's files kept as sent, each account's apart, deleted; and pdfcat's pages, for a server's own site,
once built. Run: uv run python tests/test_plugin.py"""
import json, os, pathlib, tempfile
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
assert c.delete(f'/api/pdfcat/files/{f1}').json() == {'ok': True} and c.get(f'/api/pdfcat/files/{f1}').status_code == 404 and c.get('/api/pdfcat/files').json() == {'files': []}
web = plugin._web(); assert web is None or (web / 'index.html').is_file(), web
# (its pages may be framed anywhere at a server's own site: the extension's viewer over a PDF's tab; corecat 1.2.2)
assert plugin.app.framed is True
# (where its releases are: for the server's own command to tell of a newer one; corecat 1.5.0)
assert plugin.app.repo == 'nda111/pdfcat', plugin.app.repo
print('all passed')
