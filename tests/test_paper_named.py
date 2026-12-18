"""What a paper is called, and its numbers, as it's handed to bibcat (its address, #add=): from what its file tells of itself, else from
its first page; nothing is looked up here, and a title that's a guess is said to be one.
Build first (npm run build), then: uv run python tests/test_paper_named.py"""
import io, json, urllib.parse
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from editor import editor, expect, file

STAMP = (20, 90, 'arXiv:2508.10104v1 [cs.CV] 13 Aug 2025', 37, 200)
BODY = [(10, 0, f'Line {n} of what it says, in letters of the size most of it has.', 72, 400 - 14 * n) for n in range(8)]


def paper(*lines, info=None, rotate=0):
    """One page with `lines` (size, turned by (0 or 90, up), text, x, y from the foot), and what the file tells of itself"""
    w = PdfWriter(); pg = w.add_blank_page(612, 792)
    said = [f"BT /F1 {size} Tf {'0 1 -1 0' if turn else '1 0 0 1'} {x} {y} Tm ({text}) Tj ET" for size, turn, text, x, y in lines]
    c = DecodedStreamObject(); c.set_data('\n'.join(said).encode('latin-1'))
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
    pg[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})}); pg[NameObject('/Contents')] = w._add_object(c)
    if rotate: pg.rotate(rotate)
    if info: w.add_metadata(info)
    out = io.BytesIO(); w.write(out); return out.getvalue()


big = lambda text, y=700, size=17, x=150: (size, 0, text, x, y)
ARXIV = {'DOI': '10.48550/arXiv.2508.10104', 'number': 'arXiv:2508.10104'}
# name: (the file, its title, whether that's a guess, what else is in it)
CASES = {
    # arXiv's own file, its short title told, its numbers too
    'short': (paper(STAMP, big('DINOv3'), *BODY, info={'/Title': 'DINOv3', '/Author': 'Jane Q. Doe; Ludwig van Beethoven; OpenAI; Example Research Team', '/DOI': 'https://doi.org/10.48550/arXiv.2508.10104', '/arXivID': 'https://arxiv.org/abs/2508.10104v1'}), 'DINOv3', False, ARXIV),
    # nothing told: the biggest written level, not the stamp, though that's bigger; the number from the stamp
    'stamped': (paper(STAMP, big('Things Seen From Above:'), big('A Longer Look', 681), (12, 0, 'A. Author', 260, 650), *BODY), 'Things Seen From Above: A Longer Look', True, {'number': 'arXiv:2508.10104'}),
    # (the stamp's number, not that of one cited on the page)
    'citing': (paper(big('On Citing Others'), (8, 0, 'See also arXiv:1706.03762 for more of it.', 72, 90), *BODY, STAMP), 'On Citing Others', True, {'number': 'arXiv:2508.10104'}),
    # what a program left there isn't it; nor is a word that isn't on the page; nor what's over the title, as big or bigger
    'untitled': (paper(big('What It Is Really Called'), *BODY, info={'/Title': 'untitled'}), 'What It Is Really Called', True, {}),
    'word': (paper(big('What It Is Really Called'), *BODY, info={'/Title': 'Microsoft Word - final_v2.docx'}), 'What It Is Really Called', True, {}),
    'id': (paper(big('What It Is Really Called'), *BODY, info={'/Title': 'nature14539'}), 'What It Is Really Called', True, {}),
    'odd': (paper(big('What It Is Really Called'), *BODY, info={'/Title': 'mythesisdraft'}), 'What It Is Really Called', True, {}),
    'heads': (paper(big('Published as a conference paper at ICLR 2021', 760, 18, 72), big('ARTICLE', 735, 24), big('What It Is Really Called'), *BODY), 'What It Is Really Called', True, {}),
    # small capitals, each word's first letter bigger; a big letter at a paragraph's start
    'capitals': (paper(big('A', 700, 17, 72), big('DAM', 700, 13.6, 84), big('M', 700, 17, 122), big('ETHOD', 700, 13.6, 137), (40, 0, 'W', 72, 560), (10, 0, 'e begin.', 112, 560), *BODY), 'ADAM METHOD', True, {}),
    # a page set sideways, and turned back to be read
    'sideways': (paper((17, 90, 'Read From The Side', 60, 200), *[(10, 90, f'Line {n} of what it says, sideways.', 120 + 14 * n, 100) for n in range(6)]), 'Read From The Side', True, {}),
    'turned': (paper((17, 90, 'Read From The Side', 60, 200), *[(10, 90, f'Line {n} of what it says, sideways.', 120 + 14 * n, 100) for n in range(6)], rotate=90), 'Read From The Side', True, {}),
    # a publisher's: the title and the DOI told
    'published': (paper(big('Nature', 760, 30), big('What It Is Really Called'), *BODY, info={'/Title': 'What It Is Really Called', '/Subject': 'Nature, doi:10.1038/s41586-021-03819-2', '/Author': 'Doe, Jane; Smith, A. B.'}), 'What It Is Really Called', False, {'DOI': '10.1038/s41586-021-03819-2'}),
}

with editor() as ed:
    page, ctx, picker = ed.use('page ctx picker')
    ctx.route('https://bibcat.ghyeok.com/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<title>bibcat</title>'))
    asked = []; ctx.on('request', lambda r: asked.append(r.url) if r.url.startswith('https://') and 'bibcat.' not in r.url else None)
    read = lambda url: json.loads(urllib.parse.unquote(url.split('#add=', 1)[1]))
    def handed(name, data):
        picker.set_input_files([file(f'{name}.pdf', data)]); tab = ed.tab(f'{name}.pdf'); expect(tab).to_be_visible(); tab.click(button='right'); page.get_by_role('menuitem', name='논문', exact=True).click(); 
        with page.expect_popup() as pop: page.get_by_role('menuitem', name='bibcat에 추가').click()
        said = read(pop.value.url); pop.value.close(); return said
    for name, (data, title, guess, more) in CASES.items():
        said = handed(name, data)
        assert said['title'] == title, (name, said); assert (said['custom'].get('guessed') == ['title']) == guess, (name, said); assert said['custom']['file']['name'] == f'{name}.pdf' and said['custom']['file']['size'] > 0, (name, said)  # (and that its PDF can be had)
        assert {k: said.get(k) for k in ('DOI', 'number')} == {k: more.get(k) for k in ('DOI', 'number')}, (name, said)
        if name == 'short': assert said['author'] == [{'family': 'Doe', 'given': 'Jane Q.'}, {'family': 'van Beethoven', 'given': 'Ludwig'}, {'literal': 'OpenAI'}, {'literal': 'Example Research Team'}], said
        if name == 'published': assert said['author'] == [{'family': 'Doe', 'given': 'Jane'}, {'family': 'Smith', 'given': 'A. B.'}], said
    # as BibTeX: the same, and to bibcat from there too, its guess still said to be one
    ed.tab('stamped.pdf').click(); page.keyboard.press('Shift+R'); dialog = page.get_by_role('dialog'); expect(dialog.locator('[data-bib]')).to_have_value(__import__('re').compile('Things Seen From Above: A Longer Look'))
    with page.expect_popup() as pop: dialog.get_by_role('button', name='bibcat에 추가').click()
    assert read(pop.value.url)['custom']['guessed'] == ['title'] and read(pop.value.url)['custom']['file']['size'] > 0; pop.value.close(); page.keyboard.press('Escape'); expect(dialog).to_have_count(0)
    # only a number: it goes with that alone; nothing at all (a scan not read): said so, nothing opened
    said = handed('bare', paper(STAMP)); assert said['number'] == 'arXiv:2508.10104' and not said['title'], said
    picker.set_input_files([file('empty.pdf', paper())]); ed.tab('empty.pdf').click(button='right'); page.get_by_role('menuitem', name='논문', exact=True).click(); page.get_by_role('menuitem', name='bibcat에 추가').click(); expect(page.get_by_text('추가할 정보가 없습니다')).to_be_visible()
    # related works: bibcat's window for the paper, by its page (#related=, the same tab), nothing added; by the document's menu, the page's,
    # and in the viewer
    def related(open_menu, at=page):
        open_menu(); at.get_by_role('menuitem', name='논문', exact=True).click()
        with at.expect_popup() as pop: at.get_by_role('menuitem', name='관련 논문').click()
        url = pop.value.url; pop.value.close(); assert url.startswith('https://bibcat.ghyeok.com/#related='), url; return read(url.replace('#related=', '#add='))
    said = related(lambda: ed.tab('short.pdf').click(button='right')); assert said['title'] == 'DINOv3' and said['number'] == 'arXiv:2508.10104' and 'custom' not in said, said
    ed.tab('stamped.pdf').click(); page.wait_for_timeout(500)
    said = related(lambda: page.locator('[data-page]').first.click(button='right')); assert said['custom'] == {'guessed': ['title']}, said
    ed.tab('short.pdf').click(button='right')
    with page.expect_popup() as v: page.get_by_role('menuitem', name='뷰어로 열기').click()
    viewer = v.value; viewer.locator('[data-preview]').first.wait_for(timeout=20_000); viewer.wait_for_timeout(1500)
    said = related(lambda: viewer.locator('[data-preview]').first.click(button='right', position={'x': 200, 'y': 300}), viewer); assert said['title'] == 'DINOv3', said
    viewer.close(); ed.tab('empty.pdf').click(button='right'); page.get_by_role('menuitem', name='논문', exact=True).click(); page.get_by_role('menuitem', name='관련 논문').click(); expect(page.get_by_text('찾아볼 정보가 없습니다')).to_be_visible()
    assert not asked, asked
