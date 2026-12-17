"""The built editor: the list of documents: shown together, extracted, split, merged, there again on the next visit and in another tab.
Build first (npm run build), then: uv run python tests/test_documents.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import editor, file, make_pdf

with editor() as ed:
    page, ctx, problems, picker, tabs, chosen, dialog, menu, preview, shot, esc, only, button, option, call, order, save, names, tab, chosen_numbers = ed.use('page ctx problems picker tabs chosen dialog menu preview shot esc only button option call order save names tab chosen_numbers')
    ed.edited(); picker.set_input_files([file('many.pdf', make_pdf(14))]); expect(page.get_by_role('option')).to_have_count(14); page.wait_for_timeout(500)
    # the documents: dragged into order; several shown together, with one history
    assert names() == ['b.pdf', '보고서.pdf', 'many.pdf'], names()
    f, g = tab('many.pdf').bounding_box(), tab('b.pdf').bounding_box()
    page.mouse.move(f['x'] + 40, f['y'] + 15); page.mouse.down(); page.mouse.move(g['x'] + 40, g['y'] + 5, steps=8)
    expect(page.locator('.corecat-carried')).to_have_count(1); page.mouse.up()  # (the document itself carried, see-through, the others making room)
    page.wait_for_timeout(400); assert names() == ['many.pdf', 'b.pdf', '보고서.pdf'], names()
    tab('b.pdf').click(); expect(page.get_by_role('option')).to_have_count(2)
    tab('보고서.pdf').click(modifiers=['Shift'])
    expect(page.locator('[data-doc]')).to_have_count(2); expect(page.get_by_role('option')).to_have_count(6)
    page.keyboard.press('Escape')
    items = page.get_by_role('option')
    items.nth(1).click(); items.nth(2).click(modifiers=['Shift'])  # (the last of one and the first of the other)
    expect(chosen).to_have_count(2); expect(preview).to_have_count(2)
    page.keyboard.press(']'); shot(page, 'together')
    expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(2)
    page.keyboard.press('Control+z'); expect(tabs.get_by_role('img', name='저장 안 됨')).to_have_count(0)
    page.keyboard.press('Escape')
    # one of several let go: it fades, rather than vanish
    gone = page.locator('[data-section]').first.element_handle()
    tab('b.pdf').click(modifiers=['Control'])
    assert gone.evaluate("e => new Promise(r => setTimeout(() => r(e.isConnected && +getComputedStyle(e).opacity < 1), 70))")
    expect(page.locator('[data-section]')).to_have_count(1)

    # compared: what's only in one of them, whichever page it's on
    tab('b.pdf').click(); tab('보고서.pdf').click(modifiers=['Control']); page.wait_for_timeout(400); page.keyboard.press('b'); expect(page.locator('[data-compared="2"]')).to_be_visible(); both = page.locator('[data-row-pages]'); expect(both.first.locator('canvas')).to_have_count(2 if both.first.get_attribute('data-row-pages').count('-') == 0 else 1)
    said = page.locator('[data-change]').all_text_contents(); assert said == ['Page-E', 'Page-C'], said; page.keyboard.press('n'); page.wait_for_timeout(500); shot(page, 'compare')
    # in one PDF: what's new is marked, and what's gone is beside the page; swapped, the other way round
    for swapped in (False, True):
        if swapped: button('서로 바꾸기').click(); page.wait_for_timeout(900); assert page.locator('[data-change]').all_text_contents() == said
        with page.expect_download() as d: button('PDF로 저장').click()
        made = PdfReader(d.value.path()); kinds = [x.get_object()['/Subtype'] for q in made.pages for x in q.get('/Annots', [])]; words = ' '.join(q.extract_text() for q in made.pages)
        assert all(float(q.mediabox.width if not q.rotation % 180 else q.mediabox.height) > 450 for q in made.pages) and ('/Highlight' in kinds) and words.count('Page-E') == words.count('Page-C') == 1, (kinds, words)
    esc(); expect(page.get_by_role('dialog')).to_have_count(0)

    # the list's last line is for opening more, right under the documents
    b1, b2 = tabs.locator('[data-tab]').last.bounding_box(), tabs.get_by_role('button', name='파일 열기').bounding_box()
    assert 0 <= b2['y'] - b1['y'] - b1['height'] < 12, (b1, b2)

    tab('many.pdf').click(); button('many.pdf 닫기').click()
    tab('보고서.pdf').click(); expect(page.get_by_role('option')).to_have_count(4)

    # the menu: for the page under the pointer, with its keys
    page.keyboard.press('Escape'); option(2).click(button='right')
    expect(menu).to_be_visible(); assert chosen_numbers() == []; shot(page, 'menu')
    for name, key in (('이미지로 복사', 'Ctrl+C'), ('파일로 저장…', 'Ctrl+Shift+S'), ('내보내기', 'P'), ('반시계 방향으로 회전', '['), ('시계 방향으로 회전', ']'), ('페이지 추출', 'E'), ('나누기', 'S'), ('모두 선택', 'Ctrl+A'), ('페이지 삭제', 'Delete')):
        expect(menu.get_by_role('menuitem', name=f'{name} {key}', exact=True)).to_be_visible()
    # (the less used, in More tools ▸, keys shown there too)
    menu.get_by_role('menuitem', name='다른 도구', exact=True).hover(); expect(menu.get_by_role('menuitem', name='글자 인식 (OCR) O', exact=True)).to_be_visible()
    menu.get_by_role('menuitem', name='페이지 삭제').click(); order(*'ABC')
    page.keyboard.press('Control+z'); order(*'AEBC')
    only(2); page.keyboard.press(']'); page.keyboard.press('['); order(*'AEBC')

    # one page as an image, or as a file; of several, there's no image
    only(1); page.keyboard.press('Control+c'); expect(page.get_by_text('이미지로 복사했습니다')).to_be_visible()
    w, h = page.evaluate("navigator.clipboard.read().then(async ([i]) => { const b = await createImageBitmap(await i.getType('image/png')); return [b.width, b.height] })")
    assert w > h > 700, (w, h)  # (A is on its side)
    with page.expect_download() as d: page.keyboard.press('Control+Shift+s')
    assert d.value.suggested_filename == '보고서 (1).pdf' and len(PdfReader(d.value.path()).pages) == 1
    option(2).click(); option(2).click(button='right'); expect(menu.get_by_role('menuitem', name='파일로 저장')).to_be_visible(); expect(menu.get_by_role('menuitem', name='이미지로 복사')).to_have_count(0); esc()
    page.evaluate("""() => { window.asked = []; window.showSaveFilePicker = async o => { asked.push(o.types.map(t => t.description)); return { name: 'x.png', createWritable: async () => ({ write: async b => { window.wrote = b.type }, close: async () => {} }) } } }""")
    page.wait_for_timeout(300); page.keyboard.press('Control+Shift+s'); page.wait_for_timeout(600); assert page.evaluate('[asked, wrote]') == [[['PDF']], 'application/pdf']
    only(1); page.keyboard.press('Control+Shift+s'); page.wait_for_timeout(600); assert page.evaluate('[asked[1], wrote]') == [['PDF', 'PNG', 'JPEG'], 'image/png']
    page.evaluate('() => { delete window.showSaveFilePicker }')

    # extracted: a document of its own, under the one it's from
    def texts(data): return [pg.extract_text().strip()[-1] for pg in PdfReader(io.BytesIO(data), strict=True).pages]
    def shown_names(): page.wait_for_timeout(500); return page.eval_on_selector_all('[data-section]', 'els => els.map(e => e.ariaLabel)')
    page.keyboard.press('Escape'); option(1).click(); option(3).click(modifiers=['Control']); page.keyboard.press('e')
    assert shown_names() == ['보고서 (1, 3)'] and names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    # undone, it's gone, and the one it's from is shown; done again, it's back
    page.keyboard.press('Control+z'); assert shown_names() == ['보고서.pdf'] and names() == ['b.pdf', '보고서.pdf'], names()
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    tab('보고서 (1, 3)').click(); page.wait_for_timeout(400)
    data = save(); assert texts(data) == ['A', 'B']
    assert set(PdfReader(io.BytesIO(data)).get_fields()) == {'field-A', 'field-B'}

    # split, as typed; what can't be is said
    tab('보고서.pdf').click(); assert shown_names() == ['보고서.pdf']
    page.keyboard.press('Escape'); button('나누기').click()
    field = dialog.get_by_role('textbox', name='범위 지정')
    field.fill('1-9'); expect(dialog).to_contain_text('1부터 4까지'); expect(dialog.get_by_role('button', name='나누기')).to_be_disabled()
    field.fill('1-3, 4-'); expect(dialog).to_contain_text('문서 2개: 1-3 / 4'); shot(page, 'split'); dialog.get_by_role('button', name='나누기').click()
    page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)', '보고서 (1-3)', '보고서 (4)'], names()
    page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert names() == ['b.pdf', '보고서.pdf', '보고서 (1, 3)'], names()
    page.keyboard.press('Control+Shift+z'); page.wait_for_timeout(400); assert len(names()) == 5, names()
    button('보고서.pdf: 접기').click(); expect(tabs.locator('[data-tab]')).to_have_count(2)
    button('보고서.pdf: 펼치기').click(); expect(tabs.locator('[data-tab]')).to_have_count(5)

    # merged: pages, bookmarks and fields of both (those named alike told apart), and links to their own pages
    button('합치기').click(); boxes = dialog.get_by_role('checkbox')
    assert [b.is_checked() for b in boxes.all()] == [True, True, False, False, False]
    # (in order by hand, as every list: the row itself dragged, or picked and moved by Alt+arrows)
    grip = dialog.get_by_role('option').filter(has_text='보고서.pdf'); b1, b2 = grip.bounding_box(), dialog.get_by_role('option').filter(has_text='b.pdf').bounding_box()
    page.mouse.move(b1['x'] + 10, b1['y'] + 15); page.mouse.down(); page.mouse.move(b1['x'] + 10, b1['y'], steps=4); page.mouse.move(b2['x'] + 10, b2['y'] + 2, steps=10); page.wait_for_timeout(200); page.mouse.up(); page.wait_for_timeout(400)
    def listed(): return [e.get_attribute('aria-label') for e in dialog.get_by_role('checkbox').all()]
    assert listed()[:2] == ['보고서.pdf', 'b.pdf'], listed()
    grip.click(position={'x': 200, 'y': 10}); dialog.get_by_role('listbox').focus(); page.keyboard.press('Alt+ArrowDown'); page.wait_for_timeout(300); assert listed()[:2] == ['b.pdf', '보고서.pdf'], listed(); page.keyboard.press('Alt+ArrowUp'); page.wait_for_timeout(300)
    shot(page, 'merge'); dialog.get_by_role('button', name='2개 합치기').click()
    assert shown_names() == ['합본']
    expect(tabs.locator('[data-tab]').last).to_contain_text('보고서.pdf, b.pdf 합침')
    data = save(); assert texts(data) == ['A', 'E', 'B', 'C', 'A', 'B'], texts(data)
    r = PdfReader(io.BytesIO(data), strict=True)
    assert [(o.title[-1], r.get_destination_page_number(o)) for o in r.outline] == [('A', 0), ('B', 2), ('C', 3), ('E', 1), ('A', 4), ('B', 5)], r.outline
    assert set(r.get_fields()) == {'field-A', 'field-B', 'field-C', 'field-E', 'field-A (2)', 'field-B (2)'}, set(r.get_fields())
    assert r.metadata.title == '합본'

    # pages dragged to another document: in the workspace, and onto its line in the list; with Ctrl, copied
    def drop(source, x, y, ctrl=False):
        b = source.bounding_box(); page.mouse.move(b['x'] + 100, b['y'] + 100); page.mouse.down()
        page.mouse.move(x, y, steps=8)
        if ctrl: page.keyboard.down('Control')
        page.wait_for_timeout(50); page.mouse.up()
        if ctrl: page.keyboard.up('Control')
        page.wait_for_timeout(500)
    def counts(): return page.eval_on_selector_all('[data-doc]', 'els => els.map(e => e.children.length)')
    tab('b.pdf').click(); tab('보고서.pdf').click(modifiers=['Shift']); page.wait_for_timeout(500)
    page.keyboard.press('Escape'); assert counts() == [2, 4], counts()
    b = items.nth(2).bounding_box(); drop(items.nth(1), b['x'] + 4, b['y'] + 100)  # (B of b.pdf, before all of the other)
    assert counts() == [1, 5], counts()
    esc(); drop(items.nth(0), b['x'] + 4, b['y'] + 100); expect(page.get_by_text('페이지가 하나도 없는 문서')).to_be_visible(); assert counts() == [1, 5]
    page.keyboard.press('Control+z'); page.wait_for_timeout(400); assert counts() == [2, 4], counts()
    # (the others making room as it's carried: the left half of where the third is, the fourth there by then, is before the fourth)
    ids0 = ed.ids(); esc(); items.nth(2).click(); b = items.nth(4).bounding_box(); drop(items.nth(3), b['x'] + 8, b['y'] + 100); assert [ids0.index(i) for i in ed.ids()] == [0, 1, 2, 4, 3, 5]  # (one not selected, by itself, moved: what's selected stays so)
    assert page.eval_on_selector_all('[data-page]', "els => els.map(e => e.ariaSelected === 'true')").index(True) == 2 and chosen.count() == 1
    page.keyboard.press('Control+z'); page.wait_for_timeout(400)
    b = tab('보고서.pdf').bounding_box(); esc(); drop(items.nth(0), b['x'] + 30, b['y'] + 15, ctrl=True)
    assert counts() == [2, 5], counts()
    drop(items.nth(0), b['x'] + 30, b['y'] + 15, ctrl=True); assert counts() == [2, 6] or counts() == [2, 7], counts()
    tab('보고서.pdf').click(); page.wait_for_timeout(500); data = save()
    assert texts(data)[:5] == ['A', 'E', 'B', 'C', 'A'] and set(texts(data)[5:]) == {'A'}, texts(data)  # (the same page twice)
    # the list's own keys: D closes, with the menu open or the document's line clicked
    tab('b.pdf').click(button='right'); expect(menu.get_by_role('menuitem', name='다른 문서 닫기 Shift+D')).to_be_visible(); expect(menu.get_by_role('menuitem', name='나누기… S')).to_be_visible(); expect(menu.get_by_role('menuitem', name='인쇄… Ctrl+P')).to_be_visible(); expect(menu.get_by_role('menuitem', name='닫기 D', exact=True)).to_be_visible(); esc(); page.wait_for_timeout(300)
    n = len(names()); tab('합본').click(); page.wait_for_timeout(200); page.keyboard.press('d'); page.wait_for_timeout(500); assert len(names()) == n - 1 and '합본' not in names(), names()
    tab('보고서.pdf').click(); page.wait_for_timeout(400)

    # a part stands by itself: from the menu, or dragged clear of the others
    def depth(name): return tabs.locator(f'[data-tab]:has(.block:text-is("{name}"))').locator(':scope > span[aria-hidden]').count()
    assert depth('보고서 (1, 3)') == 1; tab('보고서 (1, 3)').click(button='right'); shot(page, 'tab-menu')
    menu.get_by_role('menuitem', name='트리에서 독립').click(); page.wait_for_timeout(400); assert depth('보고서 (1, 3)') == 0 and depth('보고서 (4)') == 1
    b = tab('보고서 (4)').bounding_box(); g = tab('b.pdf').bounding_box(); page.mouse.move(b['x'] + 40, b['y'] + 15); page.mouse.down(); page.mouse.move(g['x'] + 40, g['y'] + 5, steps=8); page.wait_for_timeout(50); page.mouse.up()
    page.wait_for_timeout(400); assert depth('보고서 (4)') == 0 and names()[0] == '보고서 (4)', names()
    # renamed there too; closed by its button, however long the pointer is on it
    tab('보고서 (4)').click(button='right'); menu.get_by_role('menuitem', name='이름 바꾸기').click(); expect(tabs.get_by_role('textbox', name='이름 바꾸기')).to_be_focused(); page.keyboard.type('넷'); page.keyboard.press('Enter'); page.wait_for_timeout(300); assert names()[0] == '넷', names()
    page.wait_for_timeout(300); tab('넷').click(button='right'); expect(menu).to_be_visible(); page.keyboard.press('F2'); field = tabs.get_by_role('textbox', name='이름 바꾸기'); expect(field).to_be_focused(); page.keyboard.type('다섯'); page.keyboard.press('Enter'); page.wait_for_timeout(400); assert names()[0] == '다섯', names()
    tab('다섯').click(); page.wait_for_timeout(300); option(1).click(); page.keyboard.press('F2'); expect(field).to_be_focused(); page.keyboard.type('넷'); page.keyboard.press('Enter'); page.wait_for_timeout(400); assert names()[0] == '넷', names()
    tab('넷').click(); page.mouse.move(700, 5); row = tabs.locator('[data-tab]').first; x = row.get_by_role('button', name='닫기').bounding_box()
    page.mouse.move(x['x'] + 12, x['y'] + 12); page.wait_for_timeout(600); page.mouse.click(x['x'] + 12, x['y'] + 12)
    button('저장 안 함').click(); page.wait_for_timeout(400); assert names()[0] == 'b.pdf', names()
    tab('보고서.pdf').click(); page.wait_for_timeout(400)

    button('모두 실행 취소').click(); page.wait_for_timeout(500); order(*'ABCDE'); button('다시 실행').click(); button('실행 취소').click()

    # loaded again: all as it was, the history too; a file whose copy is gone is said to be
    was = names(); page.wait_for_timeout(600)
    page.reload(); expect(page.locator('[data-tab]')).to_have_count(len(was)); assert names() == was and shown_names() == ['보고서.pdf']
    expect(page.locator('[data-page] canvas')).to_have_count(5)
    assert page.eval_on_selector_all('[data-page]', 'e => e.length') == 5
    expect(button('실행 취소')).to_be_disabled(); button('모두 다시 실행').click(); page.wait_for_timeout(400); assert counts()[0] >= 6
    # in two tabs: the same documents; what's done in one is there in the other, undone in either, each looking at its own
    second = ctx.new_page(); second.on('pageerror', lambda e: problems.append(str(e))); second.goto(page.url); expect(second.locator('[data-tab]')).to_have_count(len(names()))
    def both(): page.wait_for_timeout(500); return [pg.eval_on_selector_all('[data-tab]', "els => els.map(e => e.querySelector('[data-name] .block').textContent + e.querySelector('[data-row] span.tabular-nums').textContent)") for pg in (page, second)]
    one, two = both(); assert one == two, (one, two)
    second.locator('[data-name]:has(.block:text-is("b.pdf"))').click(); second.wait_for_timeout(400); second.locator('[data-page]').first.click(); second.keyboard.press('Delete')
    one, two = both(); assert one == two and one[0] == 'b.pdf1', (one, two)
    assert page.eval_on_selector_all('[data-section]', 'e => e.map(x => x.ariaLabel)') == ['보고서.pdf']
    second.locator('input[type=file]').set_input_files([file('둘째.pdf', make_pdf(3))]); one, two = both(); assert one == two and one[-1] == '둘째.pdf3', (one, two)
    page.bring_to_front(); tab('둘째.pdf').click(); expect(page.locator('[data-page] canvas').first).to_be_visible(); page.wait_for_timeout(400); only(1); page.keyboard.press('Delete'); one, two = both(); assert one == two and one[-1] == '둘째.pdf2', (one, two)
    second.bring_to_front(); second.keyboard.press('Control+z'); one, two = both(); assert one == two and one[-1] == '둘째.pdf3', (one, two)
    page.bring_to_front(); tab('b.pdf').click(); page.wait_for_timeout(300); page.keyboard.press('Control+z'); one, two = both(); assert one == two and one[0] == 'b.pdf2', (one, two)
    second.close(); tab('둘째.pdf').click(); page.wait_for_timeout(300); page.keyboard.press('Escape'); expect(page.locator('[data-page] canvas')).to_have_count(3)
    tabs.locator('[data-tab]').last.get_by_role('button', name='닫기').click(); tab('보고서.pdf').click()
    page.wait_for_timeout(500)
    page.evaluate("""() => new Promise((done, fail) => { const r = indexedDB.open('pdfcat'); r.onsuccess = () => {
        const tx = r.result.transaction(['sources', 'session'], 'readwrite')
        tx.objectStore('session').get('state').onsuccess = e => tx.objectStore('sources').delete(e.target.result.docs[0].baseId)
        tx.oncomplete = () => { r.result.close(); done() }; tx.onerror = fail } })""")
    page.reload(); expect(tabs.locator('[data-tab]').first).to_contain_text('파일을 찾을 수 없음')
    tab('b.pdf').click(); expect(page.get_by_role('region', name='b.pdf').get_by_text('파일을 찾을 수 없음')).to_be_visible(); shot(page, 'missing')
    expect(button('저장')).to_have_count(0)
    # (closed until one is left: those made here ask, being never saved)
    while tabs.locator('[data-tab]').count() > 0:
        n = tabs.locator('[data-tab]').count()
        tabs.locator('[data-tab]').last.hover(); tabs.locator('[data-tab]').last.get_by_role('button', name='닫기').click()
        if button('저장 안 함').count(): button('저장 안 함').click()
        expect(tabs.locator('[data-tab]')).to_have_count(n - 1) if n > 1 else expect(tabs).to_have_count(0)
    page.wait_for_timeout(600); page.reload(); expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
    left = page.evaluate("""() => new Promise(done => { setTimeout(() => { const r = indexedDB.open('pdfcat'); r.onsuccess = () => {
        r.result.transaction('sources').objectStore('sources').count().onsuccess = e => { r.result.close(); done(e.target.result) } } }, 1600) })""")
    assert left == 0, left  # (a document closed leaves no copy behind, after the visit it can be had back on)
    picker.set_input_files([file('b.pdf', make_pdf(2)), file('보고서.pdf', make_pdf(4))]); expect(page.get_by_role('option')).to_have_count(4)
    call('AEBC')

    # every page can't be deleted; closing with changes asks
    page.keyboard.press('Control+a'); page.keyboard.press('Delete')
    expect(page.get_by_text('하나 이상 있어야')).to_be_visible()
    order(*'AEBC')
    page.keyboard.press(']')
    button('보고서.pdf 닫기').click()
    expect(page.get_by_role('dialog')).to_contain_text('보고서.pdf'); shot(page, 'closing')
    button('취소').click(); expect(page.get_by_role('option')).to_have_count(4)
    button('보고서.pdf 닫기').click(); button('저장 안 함').click()
    expect(page.get_by_role('option')).to_have_count(2)  # (the other file)
    # closing is undone and done again too, with the changes that weren't saved
    page.keyboard.press('Control+z'); page.wait_for_timeout(500); assert names() == ['b.pdf', '보고서.pdf'] or names() == ['보고서.pdf', 'b.pdf'], names()
    order(*'AEBC'); assert shown_names() == ['보고서.pdf']; page.keyboard.press('Control+Shift+z'); expect(page.locator('[data-tab]')).to_have_count(1)
    button('b.pdf 닫기').click()
    expect(page.get_by_role('heading', name='PDF를 열어 시작하세요')).to_be_visible()
    button('b.pdf 다시 열기').click(); expect(page.locator('[data-tab]')).to_have_count(1); button('b.pdf 닫기').click(); expect(page.locator('[data-tab]')).to_have_count(0)
