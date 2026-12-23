"""A reference cited in a PDF, looked up in the person's bibcat library through bibcat's tools on the server (cite.py): a stand-in for
bibcat's plugin, with a find and an add (and its card) as bibcat's have them. Found by its DOI, by its title (a word broken, a dash, a
year one off), not by another's title; the card first, then added; bibcat without its tools, or with no DOI to add by: said so.
Invented references only. Run: uv run python tests/test_cite.py"""
import os, re, tempfile, unicodedata
for flag in ('CORECAT_NO_UPDATES', 'CORECAT_NO_DIALOG', 'CORECAT_NO_TAILSCALE', 'CORECAT_NO_MDNS'): os.environ.setdefault(flag, '1')
from fastapi.testclient import TestClient
from corecat import App, ToolError, config as C
from corecat.server import create_app
import pdfcat_server.plugin as plugin

# bibcat, stood in for: its library a list, found as its find does (each word somewhere in a reference's title, authors, year, DOI)
bibcat = App(name='bibcat', version='2.4.0')
library = [{'id': 'r1', 'title': 'Whisker-guided navigation in house cats', 'authors': 'Ilse Marrow, Tom Fennel', 'year': 2019, 'doi': '10.5555/whisk.2019.7'},
           {'id': 'r2', 'title': 'On the purring of large cats', 'authors': 'Ada Quill', 'year': 2021, 'doi': ''}]
calls = []
plain = lambda s: re.sub(r'[-\u2010-\u2015]', '', unicodedata.normalize('NFKD', str(s or '')).casefold())


@bibcat.tool('find', 'Find references.', params={'words': {'type': 'string'}}, kind='read')
def find(call):
    calls.append(('find', call.args['words'], call.by))
    words = plain(call.args['words']).split()
    return {'references': [{**r, 'has_pdf': False} for r in library if all(w in plain(' '.join(map(str, r.values()))) for w in words)]}


def card(user, args, lang):
    return ('bibcat 서재에 추가: ' if lang == 'ko' else 'Add to your bibcat library: ') + ', '.join(args['ids'])


@bibcat.tool('add', 'Add references by DOIs.', params={'ids': {'type': 'array', 'items': {'type': 'string'}}}, kind='change', card=card)
def add(call):
    calls.append(('add', call.args['ids'], call.by))
    new = [{'id': f'r{len(library) + 1 + i}', 'title': f'Added {d}', 'authors': '', 'year': 2020, 'doi': d} for i, d in enumerate(call.args['ids'])]
    library.extend(new)
    return {'added': [{'id': n['id'], 'title': n['title'], 'year': 2020} for n in new]}


c = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=[plugin.app, bibcat]), follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'}).raise_for_status()
find_ = lambda **b: c.post('/api/pdfcat/cite/find', json=b)

# by its DOI (as it's written, with its address)
r = find_(title='Whisker guided navigation in house cats', doi='https://doi.org/10.5555/WHISK.2019.7', year='2019'); assert r.status_code == 200, r.text
assert [x['id'] for x in r.json()['there']] == ['r1'] and r.json()['add'] is True, r.json()
assert calls[-1] == ('find', '10.5555/whisk.2019.7', 'pdfcat'), calls
# by its title: a dash gone, a year one off (a preprint), no DOI written
r = find_(title='Whisker-Guided Navigation in House Cats.', year='2020').json(); assert [x['id'] for x in r['there']] == ['r1'] and r['add'] is False, r
r = find_(title='On the purring of large cats', authors='A. Quill', year='2021').json(); assert [x['id'] for x in r['there']] == ['r2'], r
# not there: another's title, another year, words alike only
assert find_(title='On the purring of small dogs', year='2021').json()['there'] == []
assert find_(title='On the purring of large cats', year='2009').json()['there'] == []
assert find_(title='Navigation', year='2019').json()['there'] == []
# a DOI not in the library: not there, and it can be added
r = find_(title='Tails as rudders', doi='10.5555/tail.1').json(); assert r == {'bibcat': True, 'there': [], 'add': True}, r
assert find_(title='', doi='').status_code == 400

# the card, in bibcat's words, before anything is added; nothing added by it
n = len(library)
r = c.post('/api/pdfcat/cite/card', json={'ids': ['10.5555/tail.1'], 'lang': 'ko'}); assert r.json() == {'card': 'bibcat 서재에 추가: 10.5555/tail.1'}, r.text
assert len(library) == n and not any(x[0] == 'add' for x in calls)
assert c.post('/api/pdfcat/cite/card', json={'ids': ['not a doi']}).status_code == 400
assert c.post('/api/pdfcat/cite/add', json={'ids': []}).status_code == 400
# then added, as the person's yes; found after
r = c.post('/api/pdfcat/cite/add', json={'ids': ['10.5555/tail.1'], 'lang': 'en'}); assert r.status_code == 200 and r.json()['added'][0]['title'] == 'Added 10.5555/tail.1', r.text
assert calls[-1] == ('add', ['10.5555/tail.1'], 'pdfcat') and len(library) == n + 1
assert [x['doi'] for x in find_(title='Tails as rudders', doi='10.5555/tail.1').json()['there']] == ['10.5555/tail.1']

# a tool's failure, said as its code
@bibcat.tool('broken', 'x', params={'words': {'type': 'string'}}, kind='read')
def broken(call): raise ToolError('busy', 'Wait.')
saved = bibcat.tools['find']; bibcat.tools['find'] = bibcat.tools['broken']
assert find_(title='Whisker guided navigation').status_code == 429
# bibcat without find, or not signed in: nothing of it
bibcat.tools.pop('find')
r = find_(title='Whisker guided navigation'); assert r.status_code == 200 and r.json() == {'bibcat': False}, r.text
bibcat.tools['find'] = saved
bibcat.tools.pop('add')
assert find_(title='Tails as rudders', doi='10.5555/tail.2').json() == {'bibcat': True, 'there': [], 'add': False}
assert c.post('/api/pdfcat/cite/card', json={'ids': ['10.5555/tail.2']}).status_code == 404
c.post('/api/core/logout')
assert find_(title='Whisker guided navigation').status_code == 401
print('all passed')
