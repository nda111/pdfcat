"""Pipelines: put together of blocks, checked before they're done, kept, called with documents and files, used in each other, given to others. Build first (npm run build), then: uv run python tests/test_pipeline.py [folder for screenshots]"""
import io, json, zipfile
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import editor, file, make_pdf

with editor() as ed:
    page, picker, dialog, shot, names = ed.use('page picker dialog shot names')
    page.add_init_script('delete window.showDirectoryPicker'); page.evaluate('delete window.showDirectoryPicker')
    run, steps, result = dialog.get_by_role('button', name='실행', exact=True), dialog.locator('[data-step]'), dialog.locator('[data-result]'); more = dialog.locator('[data-pipeline-files]')
    add = lambda kind: (dialog.locator(f'[data-add="{kind}"]').click(), page.wait_for_timeout(450)); box = lambda name: dialog.get_by_role('textbox', name=name, exact=True); number = lambda name: dialog.get_by_role('spinbutton', name=name, exact=True); ports = lambda i: steps.nth(i).locator('[data-ports]').first.evaluate("p => [...p.children].filter((e) => e.tagName === 'SPAN').map((e) => (e.querySelector('.sr-only') || e).textContent)"); wrong = lambda i: steps.nth(i).get_attribute('data-problem')
    def choose(label, value): dialog.get_by_role('button', name=label, exact=True).last.click(); page.get_by_role('menuitemradio', name=value, exact=True).click(); page.wait_for_timeout(250)
    def only(*which): [dialog.get_by_role('checkbox', name=n, exact=True).set_checked(n in which) for n in ('a.pdf', 'b.pdf')]
    def done():
        with page.expect_download(timeout=60_000) as d: run.click()
        expect(dialog).to_have_count(0); return d.value
    def unzip(d):
        with zipfile.ZipFile(d.path()) as z: return {n: len(PdfReader(io.BytesIO(z.read(n))).pages) for n in z.namelist()}
    def drag(what, x, y):
        what.scroll_into_view_if_needed(); b = what.bounding_box(); page.mouse.move(b['x'] + 20, b['y'] + 12); page.mouse.down(); page.mouse.move(b['x'] + 40, b['y'] + 20); page.mouse.move(x, y, steps=4); page.wait_for_timeout(80)
    def let_go(): page.mouse.up(); page.wait_for_timeout(450)

    # with nothing open: a file that's only given to it
    page.keyboard.press('q'); expect(dialog).to_be_visible(); expect(run).to_be_disabled(); more.set_input_files([file('c.pdf', make_pdf(4))]); expect(dialog.locator('[data-given="c.pdf"]')).to_be_visible(); add('split'); assert ports(0) == ['1', '4'], ports(0); number('문서마다 페이지 수').fill('3'); got = unzip(done()); assert got == {'c-1.pdf': 3, 'c-2.pdf': 1} and page.locator('[data-tab]').count() == 0, got

    picker.set_input_files([file('a.pdf', make_pdf(3)), file('b.pdf', make_pdf(2))]); page.wait_for_timeout(1200); page.keyboard.press('q'); expect(steps).to_have_count(1); dialog.get_by_role('button', name='새 파이프라인').click(); expect(steps).to_have_count(0)
    # what's wrong is told before: too few documents for a step, nothing to write, pages there aren't
    only('a.pdf'); add('merge'); assert wrong(0) == 'error'; expect(dialog.get_by_text('2개 이상 필요한데 1개만')).to_be_visible(); expect(run).to_be_disabled(); only('a.pdf', 'b.pdf'); expect(steps.nth(0)).not_to_have_attribute('data-problem', 'error'); assert ports(0) == ['2', '1'], ports(0); box('합친 문서의 이름').fill('모음')
    add('watermark'); expect(dialog.get_by_text('워터마크 글자를 입력하세요')).to_be_visible(); box('워터마크').fill('초안'); choose('페이지', '짝수 쪽'); expect(result).to_have_text('문서 2개 → 1개 (모두 5쪽)')
    add('rotate'); choose('페이지', '지정한 쪽'); box('쪽 번호').fill('9'); expect(dialog.get_by_text('5쪽까지만')).to_be_visible(); box('쪽 번호').fill('x'); expect(dialog.get_by_text('쪽 번호로 읽을 수 없습니다')).to_be_visible(); box('쪽 번호').fill('1, 4-')
    add('numbering'); number('시작 번호').fill('7'); add('archive'); add('compress'); assert wrong(5) == 'error'; expect(dialog.get_by_text('PDF/A 뒤에는')).to_be_visible(); shot(page, 'pipeline-wrong')
    # dragged: that one before the other, where it can be; and away, it's gone
    heads = dialog.locator('[data-grab]'); target = heads.nth(4).bounding_box(); drag(heads.nth(5), target['x'] + 60, target['y'] + 4); expect(dialog.locator('[data-gap]')).to_have_count(1); shot(page, 'pipeline-drag'); let_go(); assert [s.get_attribute('data-step') for s in steps.all()][-2:] == ['compress', 'archive'], [s.get_attribute('data-step') for s in steps.all()]; expect(run).to_be_enabled()
    away = dialog.locator('[data-palette-blocks]').bounding_box(); drag(heads.nth(5), away['x'] + 60, away['y'] + 200); let_go(); expect(steps).to_have_count(5)
    box('이름').fill('묶기'); d = done(); r = PdfReader(d.path()); text = [p.extract_text() for p in r.pages]; assert len(r.pages) == 5 and ['초안' in t for t in text] == [False, True, False, True, False] and all(str(i + 7) in t for i, t in enumerate(text)), text
    turned = [p.rotation % 360 for p in r.pages]; assert turned == [90, 0, 0, 90, 90] and d.suggested_filename == 'a (묶기).pdf', (turned, d.suggested_filename); assert names() == ['a.pdf', 'b.pdf'] and page.get_by_role('img', name='저장 안 됨').count() == 0

    # blocks in blocks, and one that's another pipeline: each document by itself in halves, then those with several pages put together with the others' pages
    page.keyboard.press('q'); dialog.get_by_role('button', name='새 파이프라인').click(); box('이름').fill('전체'); only('a.pdf', 'b.pdf'); add('each'); hole = dialog.locator('[data-stack]:not([data-stack=""])').bounding_box(); drag(dialog.locator('[data-add=split]'), hole['x'] + 60, hole['y'] + hole['height'] / 2); let_go(); expect(steps.nth(0).locator('[data-step=split]')).to_have_count(1); choose('나누는 방법', '같은 크기로'); assert ports(0) == ['2', '4'] and ports(1) == ['2', '4'], (ports(0), ports(1))
    add('if'); choose('문서', '이름에 이 글자가 있으면'); box('글자').fill('a'); hole = dialog.locator('[data-stack]:not([data-stack=""])').last.bounding_box(); drag(dialog.locator('[data-add="call 묶기"]'), hole['x'] + 60, hole['y'] + hole['height'] / 2); let_go(); expect(dialog.get_by_text('"묶기" 안에서:')).to_be_visible(); shot(page, 'pipeline-blocks')  # (three pages it has: there's no fourth)
    dialog.locator('[data-pipeline-row=\"묶기\"]').click(); steps.nth(2).locator('button').first.click(); page.wait_for_timeout(350); box('쪽 번호').fill('1'); dialog.locator('[data-pipeline-row=\"전체\"]').click(); expect(result).to_have_text('문서 2개 → 3개 (모두 5쪽)'); got = unzip(done()); assert got == {'모음.pdf': 3, 'b-1.pdf': 1, 'b-2.pdf': 1}, got
    # itself in itself: told, never begun
    page.keyboard.press('q'); dialog.locator('[data-pipeline-row=\"묶기\"]').click(); only('a.pdf', 'b.pdf'); steps.nth(0).locator('button').first.click(); page.wait_for_timeout(350); box('합친 문서의 이름').fill('a 모음'); add('call 전체'); expect(dialog.get_by_text('끝없이 부르게').first).to_be_visible(); expect(run).to_be_disabled(); steps.last.get_by_role('button', name='전체 빼기').click()

    # undone and done again, step by step: what's typed is one, a block that's gone another
    undo, redo = dialog.get_by_role('button', name='실행 취소'), dialog.get_by_role('button', name='다시 실행'); page.wait_for_timeout(700); many = steps.count(); box('이름').press('End'); box('이름').press_sequentially('!!'); steps.last.get_by_role('button', name='압축 빼기').click(); expect(steps).to_have_count(many - 1); page.keyboard.press('Control+z'); expect(steps).to_have_count(many); expect(box('이름')).to_have_value('묶기!!'); page.keyboard.press('Control+z'); expect(box('이름')).to_have_value('묶기'); redo.click(); redo.click(); expect(steps).to_have_count(many - 1); expect(redo).to_be_disabled(); undo.click(); undo.click(); expect(steps).to_have_count(many)

    # given to others, with what it uses; and kept
    dialog.locator('[data-pipeline-row=\"전체\"]').click()
    with page.expect_download() as d: dialog.get_by_role('button', name='파일로 내보내기').click()
    given = open(d.value.path(), encoding='utf8').read(); told = json.loads(given); assert d.value.suggested_filename == '전체.pipeline.json' and [p['name'] for p in told['pipelines']] == ['전체', '묶기'], told; nav = dialog.get_by_role('navigation'); was = nav.locator('[aria-current]').count()
    dialog.locator('[data-pipeline-import]').set_input_files([file('받음.json', given.encode(), 'application/json')]); expect(nav.locator('[aria-current]')).to_have_count(was + 2); expect(box('이름')).to_have_value('전체'); only('a.pdf', 'b.pdf'); expect(result).to_have_text('문서 2개 → 3개 (모두 5쪽)'); dialog.locator('[data-pipeline-import]').set_input_files([file('아님.json', b'{}', 'application/json')]); expect(page.get_by_text('pdfcat 파이프라인이 아닙니다')).to_be_visible()
    # several at once, picked by their boxes: in one file, or gone; and back
    boxes = nav.get_by_role('checkbox', name='선택'); nav.locator('[data-pipeline-row]').nth(0).hover(); boxes.nth(0).click(); boxes.nth(1).click(); chosen = dialog.locator('[data-picked-pipelines]'); expect(chosen).to_contain_text('2개 선택'); shot(page, 'pipeline-picked')
    with page.expect_download() as d: chosen.get_by_role('button', name='선택한 것 내보내기').click()
    assert d.value.suggested_filename == 'pdfcat.pipelines.json' and len(json.loads(open(d.value.path(), encoding='utf8').read())['pipelines']) == 2; chosen.get_by_role('button', name='선택한 것 삭제').click(); expect(nav.locator('[aria-current]')).to_have_count(was); expect(chosen).to_have_count(0); page.keyboard.press('Control+z'); expect(nav.locator('[aria-current]')).to_have_count(was + 2)
    page.reload(); expect(page.locator('[data-tab]')).to_have_count(2); page.wait_for_timeout(800); page.keyboard.press('q'); expect(nav.locator('[aria-current]')).to_have_count(was + 2)
    dialog.get_by_role('button', name='새 파이프라인').click(); only('a.pdf'); add('pick'); box('쪽 번호').fill('3, 1'); add('trim'); number('남길 여백').fill('0'); add('ocr'); add('archive'); dialog.get_by_role('radio', name='여기서 열기').check(); run.click(); expect(page.locator('[data-tab]')).to_have_count(3, timeout=60_000)
    page.wait_for_timeout(800); r = PdfReader(io.BytesIO(ed.save())); assert [next(c for c in 'ABC' if f'Page-{c}' in p.extract_text()) for p in r.pages] == ['C', 'A'] and 'pdfaid' in r.trailer['/Root']['/Metadata'].get_data().decode(), [p.extract_text() for p in r.pages]; assert float(r.pages[1].cropbox.height) < 200, r.pages[1].cropbox

# text read on pages with a few letters, and on one with nothing: what's there isn't there twice, and nothing is laid over the empty one
def few_and_none():
    import io
    from pypdf import PdfReader, PdfWriter
    w = PdfWriter(clone_from=io.BytesIO(make_pdf(1))); w.add_blank_page(300, 400); out = io.BytesIO(); w.write(out)
    with editor() as ed:
        page, picker, dialog = ed.use('page picker dialog'); page.evaluate('delete window.showSaveFilePicker'); picker.set_input_files([file('few.pdf', out.getvalue())]); expect(page.locator('[data-tab]')).to_have_count(1); page.wait_for_timeout(600); page.keyboard.press('q')
        for kind in ('ocr', 'numbering'): dialog.locator(f'[data-add="{kind}"]').click(); page.wait_for_timeout(450)
        dialog.get_by_role('checkbox', name='few.pdf', exact=True).set_checked(True)
        with page.expect_download(timeout=60_000) as d: dialog.get_by_role('button', name='실행', exact=True).click()
        texts = [p.extract_text() for p in PdfReader(d.value.path()).pages]; assert len(texts) == 2 and texts[0].count('Page-') == 1, texts
few_and_none()

# notes do nothing; the pipeline turned to leaves the others at the side, where the one before comes in; several are picked with Shift; what's changed gets there by moving
def softly():
    with editor() as ed:
        page, picker, dialog, shot = ed.use('page picker dialog shot'); picker.set_input_files([file('a.pdf', make_pdf(3)), file('b.pdf', make_pdf(2))]); page.wait_for_timeout(1000); page.keyboard.press('q')
        add = lambda kind: (dialog.locator(f'[data-add="{kind}"]').click(), page.wait_for_timeout(450)); nav, result, others = dialog.get_by_role('navigation'), dialog.locator('[data-result]'), dialog.locator('[data-other]'); rows = nav.locator('[data-pipeline-row]'); name = dialog.get_by_role('textbox', name='이름', exact=True)
        name.fill('one'); [dialog.get_by_role('checkbox', name=f, exact=True).set_checked(True) for f in ('a.pdf', 'b.pdf')]; add('note'); expect(result).to_contain_text('단계'); expect(dialog.get_by_role('button', name='실행', exact=True)).to_be_disabled()
        note = dialog.locator('[data-step=note] textarea'); note.fill('why\nand how'); add('compress'); expect(dialog.get_by_role('button', name='실행', exact=True)).to_be_enabled(); assert dialog.locator('[data-ports]').count() == 1
        # more to set: its block grows to that
        watch = "(of) => { const e = document.querySelector(of); window.seen = []; const t = performance.now(), look = () => { const r = e.getBoundingClientRect(); seen.push(Math.round(r.height)); if (performance.now() - t < 900) requestAnimationFrame(look) }; look() }"
        page.wait_for_timeout(500); dialog.get_by_role('button', name='단계', exact=True).click(); page.evaluate(watch, '[data-step=compress]'); page.get_by_role('menuitemradio', name='직접 정하기', exact=True).click(); expect(dialog.get_by_role('spinbutton')).to_have_count(2)
        page.wait_for_timeout(1000)
        add('watermark'); page.evaluate(watch.replace('900', '2500'), '[data-step=watermark]'); dialog.locator('[data-step=watermark]').get_by_role('button', name='페이지', exact=True).click(); page.get_by_role('menuitemradio', name='지정한 쪽', exact=True).click(); page.wait_for_timeout(2600); seen = page.evaluate('seen'); ways = sorted(set(seen)); assert ways[-1] > ways[0] + 15 and len(ways) > 4, ways
        for other in ('two', 'three', 'four'): nav.get_by_role('button', name='새 파이프라인').click(); name.fill(other)
        page.wait_for_timeout(700); assert [o.get_attribute('data-other') for o in others.all()] == ['one', 'two', 'three']
        page.evaluate("() => { window.went = {}; const t = performance.now(), look = () => { for (const e of document.querySelectorAll('[data-other]')) { const r = e.getBoundingClientRect(); (went[e.dataset.other] ??= []).push([Math.round(r.left), Math.round(r.top)]) } if (performance.now() - t < 900) requestAnimationFrame(look) }; look() }")
        rows.nth(1).click(); page.wait_for_timeout(1000); went = page.evaluate('went'); assert [o.get_attribute('data-other') for o in others.all()] == ['one', 'three', 'four']
        left = went['one'][0][0]; assert max(x for x, _ in went['two']) > left + 20 and max(x for x, _ in went['four']) > left + 20 and went['four'][-1][0] == left, went; assert went['three'][-1][1] < went['three'][0][1] and len({y for _, y in went['three']}) > 3 and {x for x, _ in went['three']} == {left}, went['three']
        # (where the one before comes in at the very place, only once the other's gone)
        watching = "() => { window.both = []; const t = performance.now(), look = () => { both.push(Object.fromEntries([...document.querySelectorAll('[data-other]')].map((e) => [e.dataset.other, +getComputedStyle(e).opacity]))); if (performance.now() - t < 900) requestAnimationFrame(look) }; look() }"; page.evaluate(watching); rows.nth(2).click(); page.wait_for_timeout(1000); both = page.evaluate('both'); assert not [b for b in both if b.get('two', 0) > 0.1 and b.get('three', 0) > 0.1] and [b for b in both if 0 < b.get('two', 0) < 1], both; rows.nth(1).click(); page.wait_for_timeout(700)
        rows.nth(0).click(); expect(note).to_have_value('why\nand how')
        # a value chosen: the one fades into the other, and the field has the width of that
        dialog.locator('[data-step=watermark] button[aria-expanded]').click(); page.wait_for_timeout(500); field = dialog.locator('[data-step=watermark]').get_by_role('button', name='페이지', exact=True); wide = field.bounding_box()['width']; field.click(); page.wait_for_timeout(300); shot(page, 'pipeline-select'); page.evaluate("() => { const e = document.querySelector('[data-step=watermark] button[aria-label=페이지]'); window.wide = []; const t = performance.now(), look = () => { wide.push(Math.round(e.getBoundingClientRect().width)); if (performance.now() - t < 1500) requestAnimationFrame(look) }; look() }"); page.get_by_role('menuitemradio', name='홀수 쪽').click(); page.wait_for_timeout(1600); widths = page.evaluate('wide'); assert widths[-1] != round(wide) and len(set(widths)) > 3, (wide, widths)
        # put in order by dragging, as one step, or by the keys; and what a right click offers
        names = lambda: [r.inner_text() for r in rows.all()]; a, b = rows.nth(0).bounding_box(), rows.nth(2).bounding_box(); page.mouse.move(a['x'] + 40, a['y'] + 12); page.mouse.down(); [page.mouse.move(a['x'] + 40, a['y'] + 12 + (b['y'] - a['y'] - 10) * k / 12) or page.wait_for_timeout(25) for k in range(13)]; page.mouse.up(); page.wait_for_timeout(500); assert names() == ['two', 'three', 'one', 'four'], names(); page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert names() == ['one', 'two', 'three', 'four'], names()
        rows.nth(0).click(modifiers=['Control']); nav.get_by_role('listbox').focus(); page.keyboard.press('Alt+ArrowDown'); page.wait_for_timeout(400); assert names()[:2] == ['two', 'one'], names(); page.keyboard.press('Control+z'); page.wait_for_timeout(400); rows.nth(0).click(modifiers=['Control'])
        rows.nth(2).click(button='right'); page.wait_for_timeout(200); shot(page, 'pipeline-menu'); page.get_by_role('menuitem', name='사본 만들기').click(); page.wait_for_timeout(500); assert names() == ['one', 'two', 'three', 'three 2', 'four'], names(); rows.nth(3).click(button='right'); page.get_by_role('menuitem', name='이 파이프라인 삭제').click(); page.wait_for_timeout(500); assert names() == ['one', 'two', 'three', 'four'], names()
        rows.nth(3).click(button='right'); page.get_by_role('menuitem', name='이름 바꾸기').click(); expect(name).to_be_focused(); expect(name).to_have_value('four'); rows.nth(0).click(); page.wait_for_timeout(500)
        # with Shift all between, by the names and by the boxes
        chosen = dialog.locator('[data-picked-pipelines]'); rows.nth(2).click(modifiers=['Shift']); expect(chosen).to_contain_text('3개 선택'); expect(rows.nth(0)).to_have_attribute('aria-current', 'true'); boxes = nav.get_by_role('checkbox', name='선택'); rows.nth(1).click(modifiers=['Control']); expect(chosen).to_contain_text('2개 선택'); boxes.nth(3).click(modifiers=['Shift']); expect(chosen).to_contain_text('4개 선택'); shot(page, 'pipeline-range')
softly()
