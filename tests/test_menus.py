"""The right-click (and long-press) menus: their rows, groups and order, as csw-studio task 07 and pdfcat task 100 have them; Paper ▸
opened by the mouse, the keys and a finger; and the rows moved into submenus still there. The commands themselves are tested elsewhere.
Build first (npm run build), then: uv run python tests/test_menus.py"""
from editor import editor, expect, file, make_pdf

PHONE = {'viewport': {'width': 360, 'height': 780}, 'device_scale_factor': 3, 'is_mobile': True, 'has_touch': True}
# (each row's name, in its groups; a submenu's name ends in ▸)
READ = """() => { const m = [...document.querySelectorAll('[role=menu]')].at(-1), groups = [[]]
  for (const e of m.querySelectorAll('[role=menuitem], [role=separator]')) {
    if (e.getAttribute('role') === 'separator') { groups.push([]); continue }
    const name = e.querySelector('[data-label]')?.textContent ?? [...e.childNodes].map((n) => n.nodeType === 3 ? n.textContent : n.matches?.('svg, kbd, [data-shortcut]') ? '' : n.textContent).join('').trim()
    groups.at(-1).push(name + (e.hasAttribute('aria-haspopup') ? ' ▸' : ''))
  }
  return groups.filter((g) => g.length) }"""


def rows(page): page.get_by_role('menu').last.wait_for(); page.wait_for_timeout(200); return page.evaluate(READ)


def shut(page):
    """Esc, as many times as it takes (a submenu, then the menu)"""
    for _ in range(3):
        if not page.get_by_role('menu').count(): return
        page.keyboard.press('Escape'); page.wait_for_timeout(250)
    expect(page.get_by_role('menu')).to_have_count(0)


def same(got, want, what):
    assert got == want, f'{what}:\n  got  {got}\n  want {want}'


DOC = [['뷰어로 열기 (새 탭)', '문서 속성'], ['이름 바꾸기', '나누기…', '논문 ▸'], ['저장', '보호해서 저장', '인쇄…', '내보내기'], ['다른 문서 닫기', '닫기']]
GRID = [['시계 방향으로 회전', '반시계 방향으로 회전', '마크업', '페이지 자르기', '논문 ▸', '다른 도구 ▸'], ['이미지로 복사', '파일로 저장…', '내보내기', '페이지 추출'], ['나누기', '모두 선택'], ['페이지 삭제']]
PAGE = [['뷰어로 열기 (새 탭)', '문서 속성'], ['시계 방향으로 회전', '반시계 방향으로 회전', '논문 ▸', '다른 도구 ▸'], ['이미지로 복사', '파일로 저장…', '페이지 추출', '인쇄…'], ['페이지 삭제']]
TABS = [['새 창에서 열기', '편집기에서 열기', '문서 속성'], ['논문 ▸'], ['오른쪽 탭 닫기', '다른 탭 닫기', '닫기']]
PAPER = ['참고문헌 검증', '이 논문의 BibTeX', 'bibcat에 추가', '관련 논문']
MORE_GRID = ['문서 회전', '워터마크', '페이지 번호']  # (OCR and Improve scans: only for pages without text, or scanned)

with editor() as ed:
    page, picker, menu = ed.use('page picker menu')
    picker.set_input_files([file('하나.pdf', make_pdf(3)), file('둘.pdf', make_pdf(2))]); expect(ed.tab('둘.pdf')).to_be_visible(); page.wait_for_timeout(800)
    sub = lambda name: page.get_by_role('menuitem', name=name, exact=True)
    # 1. a document in the list
    ed.tab('하나.pdf').click(button='right'); same(rows(page), DOC, 'document'); ed.shot(page, 'menu-document')
    # Paper ▸ by the mouse: beside its row, its rows; then by the keys: → in, ← back to its row, Esc out of it and then the menu
    sub('논문').hover(); expect(menu).to_have_count(2); same(rows(page), [PAPER], 'Paper ▸'); ed.shot(page, 'menu-paper')
    shut(page)
    ed.tab('하나.pdf').click(button='right'); expect(menu).to_be_visible(); page.wait_for_timeout(500)
    for _ in range(8):
        if page.evaluate("document.activeElement?.textContent?.trim().startsWith('논문')"): break
        page.keyboard.press('ArrowDown'); page.wait_for_timeout(80)
    page.keyboard.press('ArrowRight'); expect(menu).to_have_count(2); expect(page.get_by_role('menuitem', name='참고문헌 검증')).to_be_focused()
    page.keyboard.press('ArrowLeft'); expect(menu).to_have_count(1); expect(sub('논문')).to_be_focused()
    page.keyboard.press('ArrowRight'); expect(menu).to_have_count(2); page.keyboard.press('Escape'); expect(menu).to_have_count(1); page.keyboard.press('Escape'); expect(menu).to_have_count(0)
    # 2. pages in the grid (More tools ▸ holds what moved there)
    ed.option(1).click(button='right'); same(rows(page), GRID, 'grid'); ed.shot(page, 'menu-grid')
    sub('다른 도구').hover(); expect(menu).to_have_count(2); got = rows(page)[0]; assert all(r in got for r in MORE_GRID), got; shut(page)
    # 3. a page in the page view
    ed.preview.first.click(button='right', position={'x': 30, 'y': 30}); same(rows(page), PAGE, 'page'); ed.shot(page, 'menu-page')
    sub('다른 도구').hover(); expect(menu).to_have_count(2); got = rows(page)[0]; assert all(r in got for r in ['문서 회전', '마크업', '페이지 자르기', '워터마크', '페이지 번호']), got
    shut(page)
    # 4. a tab in the viewer, with three there
    v = ed.ctx.new_page(); v.goto(page.url.split('#')[0] + '#view'); v.locator('input[type=file]').first.set_input_files([file(f'{n}.pdf', make_pdf(1)) for n in ('가', '나', '다')])
    tabs = v.get_by_role('tab'); expect(tabs).to_have_count(3); v.wait_for_timeout(800); tabs.nth(1).click(button='right'); same(rows(v), TABS, 'tab'); ed.shot(v, 'menu-tab')
    v.keyboard.press('Escape'); v.close()

# on a phone: a long press, and Paper ▸ opens in its place, with a Back row
with editor(PHONE) as ed:
    page, picker, menu = ed.use('page picker menu')
    picker.set_input_files([file('하나.pdf', make_pdf(3))]); page.wait_for_timeout(1500)
    cdp = ed.ctx.new_cdp_session(page); box = page.locator('[data-page]').first.bounding_box(); x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    touch = lambda kind, *at: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': a, 'y': b, 'id': 1} for a, b in at]})
    touch('touchStart', (x, y)); page.wait_for_timeout(800); touch('touchEnd'); expect(menu).to_be_visible(); page.wait_for_timeout(400)
    page.get_by_role('menuitem', name='논문', exact=True).tap(); page.wait_for_timeout(400)
    got = rows(page); assert any(r.startswith('관련 논문') for g in got for r in g) and not any(r.startswith('페이지 삭제') for g in got for r in g), got; ed.shot(page, 'menu-phone-paper')
    back = page.locator('[data-back]'); expect(back).to_contain_text('논문'); back.tap(); page.wait_for_timeout(400)
    got = rows(page); assert any(r.startswith('논문') for g in got for r in g), got
