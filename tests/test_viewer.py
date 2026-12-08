"""The viewer: one file in a window of its own, apart from the editor, with its sections beside it, as it's shown, where reading was; from the editor and back to it;
and without a network. Build first (npm run build), then: uv run python tests/test_viewer.py [folder for screenshots]"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

with editor() as ed:
    page, ctx, problems, picker, shot, button, names = ed.use('page ctx problems picker shot button names'); home = page.url.split('#')[0]
    picker.set_input_files([file('둘.pdf', make_pdf(3)), file('책.pdf', make_pdf(12))]); expect(page.locator('[data-page]')).to_have_count(12); page.wait_for_timeout(600)

    class Viewer:
        def __init__(self, v):
            self.v = v; v.on('pageerror', lambda e: problems.append(str(e))); self.number = v.get_by_role('textbox', name='쪽'); self.sections = v.locator('[data-outline]'); self.preview = v.locator('[data-preview]'); self.picker = v.locator('input[type=file]').first
        def at(self, n): expect(self.number).to_have_value(str(n))
        def go(self, n): self.number.fill(str(n)); self.number.press('Enter'); self.at(n); self.v.wait_for_timeout(700)
    def opened(act):
        with ctx.expect_page() as made: act()
        return Viewer(made.value)

    # from the editor: as it is there now, in a window of its own, with what's for reading only
    page.get_by_role('option', name='1 페이지', exact=True).click(); page.keyboard.press('Delete'); page.wait_for_timeout(500)
    a = opened(button('뷰어로 열기').click); v = a.v; expect(a.sections).to_have_count(11); expect(v).to_have_title('책.pdf'); assert '#view/' in v.url and names() == ['둘.pdf', '책.pdf']; expect(v.get_by_role('group', name='페이지 보기의 크기').get_by_role('textbox', name='배율')).to_have_value('100'); assert abs(a.preview.first.bounding_box()['width'] - 400) < 2  # (300 pt, as big as on paper)
    for name in ('페이지 자르기', '나누기', '페이지 삭제', '뷰어로 열기'): expect(v.get_by_role('button', name=name, exact=True)).to_have_count(0)
    a.preview.first.click(button='right', position={'x': 20, 'y': 60}); said = ' '.join(v.get_by_role('menuitem').all_text_contents()); assert '마크업' in said and '회전' not in said and '삭제' not in said, said; v.keyboard.press('Escape'); shot(v, 'viewer')

    # a section, a page's number, the keys
    a.sections.nth(6).click(); a.at(7); expect(v.locator('[data-outline][aria-current=true]')).to_contain_text('mark-H'); a.go(3); v.evaluate('document.activeElement.blur()'); v.keyboard.press('ArrowRight'); a.at(4)
    v.get_by_role('radio', name='페이지', exact=True).click(); expect(v.locator('[data-small="4"][aria-current=true]')).to_be_visible(); v.locator('[data-small="5"]').click(); a.at(5); v.get_by_role('radio', name='목차').click()

    # two beside each other, the first alone; dark; turned, with the document as it was
    v.get_by_role('radio', name='두 쪽 (첫 쪽은 표지)').click(); a.go(1); boxes = [a.preview.nth(i).bounding_box() for i in range(3)]; assert boxes[1]['y'] == boxes[2]['y'] > boxes[0]['y'] and boxes[0]['x'] > boxes[1]['x'], boxes
    v.get_by_role('radio', name='어두운 종이').click(); v.wait_for_timeout(500); assert 'invert' in a.preview.first.locator('[data-sheet]').evaluate('e => getComputedStyle(e).filter'); shot(v, 'viewer-dark'); v.get_by_role('radio', name='흰 종이').click(); v.get_by_role('radio', name='한 쪽').click()
    v.get_by_role('button', name='보기만 시계').click(); v.wait_for_timeout(600); b = a.preview.first.bounding_box(); assert b['width'] > b['height'], b; expect(v.get_by_role('button', name='실행 취소', exact=True)).to_be_disabled(); v.get_by_role('button', name='보기만 반시계').click()

    # what's done here stays here, also when it's loaded again, and where it was read is remembered for the file
    a.go(8); v.wait_for_timeout(800); v.keyboard.press('g'); v.get_by_role('radio', name='글자').click(); v.get_by_role('textbox', name='이름').fill('홍'); v.get_by_role('button', name='페이지에 넣기').click(); v.wait_for_timeout(700); v.locator('[data-surface]').first.click(position={'x': 120, 'y': 200}); marks = v.locator('[data-preview] [data-markup=picture]'); expect(marks).to_have_count(1); v.keyboard.press('Escape'); v.keyboard.press('Escape'); v.wait_for_timeout(1200)
    v.on('dialog', lambda d: d.accept()); v.reload(); a.at(8); expect(marks).to_have_count(1); expect(page.locator('[data-markup=picture]')).to_have_count(0)

    # to the editor: among its documents only then, with what was done
    v.get_by_role('button', name='편집기에서 열기').click(); expect(page.locator('[data-tab]')).to_have_count(3); assert names()[-1] == '책.pdf' and len(ctx.pages) <= 4, names(); page.bring_to_front(); expect(page.get_by_role('img', name='저장 안 됨')).to_have_count(2)

    # opened for a file, it says that it's waiting for that, not that there's none; only once none comes
    c = Viewer(ctx.new_page()); c.v.goto(f'{home}#view/nobody-has-it'); expect(c.v.get_by_text('PDF를 여는 중')).to_be_visible(); expect(c.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_have_count(0); expect(c.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(timeout=9000); c.v.close()

    # a viewer with nothing in it, without the editor or the extension; another file than the one it has gets a window of its own
    e = Viewer(ctx.new_page()); e.v.goto(f'{home}#view'); expect(e.v.get_by_role('heading', name='읽을 PDF를 여세요')).to_be_visible(); expect(e.v.get_by_text('먼저 내려받아 여세요')).to_be_visible(); shot(e.v, 'viewer-empty')
    e.picker.set_input_files([file('이름.pdf', make_pdf(9))]); e.at(1); e.go(6); e.v.wait_for_timeout(800); e.picker.set_input_files([file('또.pdf', make_pdf(2))]); other = None
    for _ in range(30):
        other = next((q for q in ctx.pages if q.title() == '또.pdf'), None)
        if other: break
        ask = e.v.get_by_text('새 창에서 열립니다')
        if ask.count() and e.v.get_by_role('button', name='파일 열기', exact=True).count(): e.v.get_by_role('button', name='파일 열기', exact=True).last.click()
        e.v.wait_for_timeout(200)
    assert other and e.v.title() == '이름.pdf' and len(names()) == 3, [q.title() for q in ctx.pages]

    # (what's in a file tells it, not its name)
    f = Viewer(ctx.new_page()); f.v.goto(f'{home}#view'); f.picker.set_input_files([file('이름이 다름.pdf', make_pdf(9))]); f.at(6); expect(f.v.get_by_text('6 페이지부터 이어서 봅니다')).to_be_visible()

    # compared with a file that's asked for
    e.v.bring_to_front(); e.v.locator('[data-other]').set_input_files(file('예전.pdf', make_pdf(8))); expect(e.v.locator('[data-compared="1"]')).to_be_visible(); e.v.keyboard.press('Escape')

    # without a network it's there all the same, and a file can be opened
    e.v.evaluate('navigator.serviceWorker.ready.then(() => 0)'); ctx.set_offline(True); g = Viewer(ctx.new_page()); g.v.goto(f'{home}#view'); g.picker.set_input_files([file('밖.pdf', make_pdf(2))]); expect(g.preview.first.locator('canvas')).to_have_count(1); ctx.set_offline(False)
