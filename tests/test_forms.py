"""Forms made here: each kind of field put on a page, filled in, saved, opened and changed again. Build first (npm run build), then: uv run python tests/test_forms.py [folder for screenshots]"""
import io
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file, shots


def blank():
    w = PdfWriter(); w.add_blank_page(400, 500); out = io.BytesIO(); w.write(out); return out.getvalue()


with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save')
    picker.set_input_files([file('양식.pdf', blank())]); page.wait_for_timeout(900); first = page.locator('[data-preview]').first; bar = page.locator('[data-markup-bar]'); boxes = first.locator('[data-markup=field]'); blanks = lambda name: page.locator(f'[data-field="{name}"]')
    page.keyboard.press('h'); expect(bar).to_be_visible(); page.wait_for_timeout(500); page.keyboard.press('f'); sheet = first.locator('[data-whole]').bounding_box(); pt = sheet['width'] / 400
    def put(x, y, kind):
        """Clicked there, after the next kind is taken if it's another; then back to the tool"""
        page.mouse.click(sheet['x'] + x * pt, sheet['y'] + y * pt); page.wait_for_timeout(250)
    put(40, 40, 'text'); expect(boxes).to_have_count(1)
    page.keyboard.press('f'); page.keyboard.press('Shift+F'); put(50, 100, 'check'); expect(bar.get_by_role('textbox', name='이름')).to_have_value('체크박스 1')
    page.keyboard.press('f'); page.keyboard.press('Shift+F'); put(50, 140, 'radio'); group, value = bar.get_by_role('textbox', name='그룹'), bar.get_by_role('textbox', name='값', exact=True); expect(group).to_have_value('그룹 1'); value.fill('남'); value.press('Enter')
    page.keyboard.press('f'); put(90, 140, 'radio'); expect(group).to_have_value('그룹 1'); expect(value).to_have_value('2'); value.fill('여'); value.press('Enter'); page.wait_for_timeout(200)
    page.keyboard.press('f'); page.keyboard.press('Shift+F'); put(40, 180, 'choice'); options = bar.get_by_role('textbox', name='항목'); expect(options).to_have_value('항목 1, 항목 2, 항목 3'); options.fill('서울, 부산, 제주'); options.press('Enter')
    page.keyboard.press('f'); page.keyboard.press('Shift+F'); put(40, 230, 'list'); options.fill('사과, 배, 감'); options.press('Enter'); page.wait_for_timeout(200); bar.get_by_role('checkbox', name='여러 개 선택').click()
    page.keyboard.press('f'); page.keyboard.press('Shift+F'); put(40, 330, 'sign'); expect(boxes).to_have_count(7); shot(page, 'form-made'); ed.esc(); ed.esc(); ed.esc(); expect(bar).to_have_count(0)

    # filled in: of a group one is on; signed, what was made is in its place
    blanks('글자 칸 1').fill('홍길동'); blanks('글자 칸 1').press('Enter'); blanks('체크박스 1').check(); blanks('그룹 1').nth(0).check(); blanks('그룹 1').nth(1).check(); expect(blanks('그룹 1').nth(0)).not_to_be_checked(); blanks('드롭다운 1').click(); page.get_by_role('menuitemradio', name='부산').click(); [blanks('목록 1').get_by_role('option', name=n).click() for n in ('사과', '감')]
    blanks('서명 1').click(); asks = page.get_by_role('dialog'); asks.get_by_role('radio', name='글자').click(); asks.get_by_role('textbox', name='이름').fill('홍길동'); asks.get_by_role('button', name='페이지에 넣기').click(); expect(asks).to_have_count(0); mark = first.locator('[data-markup=picture]'); expect(mark).to_have_count(1); expect(blanks('서명 1')).to_have_count(0)
    m = mark.bounding_box(); sheet = first.locator('[data-whole]').bounding_box(); assert sheet['x'] + 40 * pt <= m['x'] and m['x'] + m['width'] <= sheet['x'] + 210 * pt + 1 and sheet['y'] + 330 * pt <= m['y'] + 1 and m['y'] + m['height'] <= sheet['y'] + 378 * pt + 1, (m, sheet); shot(page, 'form-filled')
    data = save(); r = PdfReader(io.BytesIO(data), strict=True); got = {a.get('/T') or a['/Parent'].get_object()['/T']: a for a in (x.get_object() for x in r.pages[0]['/Annots']) if a['/Subtype'] == '/Widget'}; fields = r.trailer['/Root']['/AcroForm']['/Fields']; by = {f.get_object()['/T']: f.get_object() for f in fields}
    utf = lambda name: str(name)[1:].encode('latin1', 'ignore').decode('utf8', 'ignore') if all(ord(c) < 256 for c in name) else str(name)[1:]
    assert set(by) == {'글자 칸 1', '체크박스 1', '그룹 1', '드롭다운 1', '목록 1', '서명 1'}, list(by); assert by['글자 칸 1']['/V'] == '홍길동' and by['체크박스 1']['/V'] == '/Yes' == by['체크박스 1']['/AS'] and by['드롭다운 1']['/V'] == '부산' and list(by['드롭다운 1']['/Opt']) == ['서울', '부산', '제주'] and by['드롭다운 1']['/Ff'] & 131072 and list(by['목록 1']['/V']) == ['사과', '감'] and by['목록 1']['/Ff'] & 2097152, by
    kids = [k.get_object() for k in by['그룹 1']['/Kids']]; assert len(kids) == 2 and by['그룹 1']['/Ff'] & 32768 and utf(by['그룹 1']['/V']) == '여' and [utf(k['/AS']) for k in kids] == ['Off', '여'], (by['그룹 1'], kids); assert by['서명 1']['/FT'] == '/Sig' and '/V' not in by['서명 1']
    if shots: (shots / 'form.pdf').write_bytes(data)

    # opened again: as it was filled in, and to be changed
    picker.set_input_files([file('다시.pdf', data)]); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', '다시.pdf'); page.wait_for_timeout(1200); now = page.locator('[data-preview]').first
    expect(blanks('체크박스 1')).to_be_checked(); expect(blanks('그룹 1').nth(1)).to_be_checked(); expect(blanks('드롭다운 1')).to_have_attribute('data-value', '부산'); expect(page.locator('[data-signed="서명 1"]')).to_have_count(1); blanks('그룹 1').nth(0).check()
    page.keyboard.press('h'); page.wait_for_timeout(600); page.keyboard.press('v'); sheet = now.locator('[data-whole]').bounding_box(); page.mouse.click(sheet['x'] + 150 * pt, sheet['y'] + 190 * pt); expect(options).to_have_value('서울, 부산, 제주'); options.fill('서울, 부산, 제주, 광주'); options.press('Enter'); page.wait_for_timeout(300)
    page.mouse.click(sheet['x'] + 50 * pt, sheet['y'] + 100 * pt); page.keyboard.press('Delete'); page.wait_for_timeout(300); ed.esc(); ed.esc()
    r = PdfReader(io.BytesIO(save()), strict=True); by = {f.get_object()['/T']: f.get_object() for f in r.trailer['/Root']['/AcroForm']['/Fields']}; assert list(by['드롭다운 1']['/Opt'])[-1] == '광주' and by['드롭다운 1']['/V'] == '부산' and '체크박스 1' not in by and utf(by['그룹 1']['/V']) == '남', by

# flattened: all that's filled in and marked is in the page, and isn't a field or a mark any more; links and notes stay
from pypdf.generic import ArrayObject, BooleanObject, DictionaryObject, FloatObject, NameObject, NumberObject, TextStringObject
def entered():
    """A form whose file says what's in it, but not how that looks; with a link, a note, and a highlight"""
    w = PdfWriter(); p = w.add_blank_page(400, 500); rect = lambda *v: ArrayObject(FloatObject(x) for x in v); N = NameObject
    def look(code, wide, high): from pypdf.generic import StreamObject; s = StreamObject(); s._data = code.encode(); s.update({N('/Subtype'): N('/Form'), N('/BBox'): rect(0, 0, wide, high)}); return w._add_object(s)
    field = w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Widget'), N('/FT'): N('/Tx'), N('/T'): TextStringObject('name'), N('/V'): TextStringObject('김철수 Kim'), N('/DA'): TextStringObject('/Helv 12 Tf 0 g'), N('/Rect'): rect(50, 400, 250, 424), N('/F'): NumberObject(4)}))
    link = w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Link'), N('/Rect'): rect(50, 300, 150, 320), N('/A'): DictionaryObject({N('/S'): N('/URI'), N('/URI'): TextStringObject('https://example.com/')})}))
    note = w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Text'), N('/Rect'): rect(300, 300, 320, 320), N('/Contents'): TextStringObject('a note')}))
    mark = w._add_object(DictionaryObject({N('/Type'): N('/Annot'), N('/Subtype'): N('/Square'), N('/Rect'): rect(100, 100, 300, 200), N('/F'): NumberObject(4), N('/AP'): DictionaryObject({N('/N'): look('0 0.6 0.2 rg 0 0 50 25 re f', 50, 25)})}))
    p[N('/Annots')] = ArrayObject([field, link, note, mark]); w._root_object[N('/AcroForm')] = DictionaryObject({N('/Fields'): ArrayObject([field]), N('/NeedAppearances'): BooleanObject(True), N('/DA'): TextStringObject('/Helv 12 Tf 0 g'), N('/DR'): DictionaryObject({N('/Font'): DictionaryObject({N('/Helv'): DictionaryObject({N('/Type'): N('/Font'), N('/Subtype'): N('/Type1'), N('/BaseFont'): N('/Helvetica')})})})}); out = io.BytesIO(); w.write(out); return out.getvalue()
with editor() as ed:
    page, picker, dialog, shot = ed.use('page picker dialog shot'); page.evaluate('delete window.showSaveFilePicker'); said = dialog.locator('[data-flat]')
    def flat(name, given):
        picker.set_input_files([file(name, given)]); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', name); page.wait_for_timeout(900); page.keyboard.press('l'); expect(said).to_be_visible(timeout=15_000); told = said.inner_text(); shot(page, f'flat-{name[0]}')
        with page.expect_download() as d: dialog.get_by_role('button', name='평탄화한 사본 저장').click()
        assert d.value.suggested_filename == f'{name[:-4]} (평탄화).pdf', d.value.suggested_filename; expect(dialog).to_have_count(0); made = d.value.path().read_bytes(); return told, made, PdfReader(io.BytesIO(made), strict=True)
    told, made, r = flat('양식.pdf', data); text = r.pages[0].extract_text(); assert '/AcroForm' not in r.trailer['/Root'] and not r.pages[0].get('/Annots') and all(s in text for s in ('홍길동', '부산', '사과')) and '양식 칸' in told, (told, text, r.pages[0].get('/Annots'))
    picker.set_input_files([file('b.pdf', made)]); page.wait_for_timeout(1500); assert page.locator('[data-preview] [data-field]').count() == 0; shot(page, 'flat-form')
    told, made, r = flat('c.pdf', entered()); text = r.pages[0].extract_text(); left = [a.get_object()['/Subtype'] for a in r.pages[0]['/Annots']]; assert '김철수 Kim' in text and left == ['/Link', '/Text'] and '/AcroForm' not in r.trailer['/Root'] and '1개, 마크업 1개' in told and '메모 1개' in told, (told, text, left)
    picker.set_input_files([file('d.pdf', made)]); page.wait_for_timeout(1500); shot(page, 'flat-entered'); green = page.locator('[data-preview] canvas').last.evaluate("(c) => { const own = new OffscreenCanvas(c.width, c.height), pen = own.getContext('2d', { willReadFrequently: true }); pen.drawImage(c, 0, 0); const at = (x, y) => [...pen.getImageData(Math.round(x / 400 * c.width), Math.round((500 - y) / 500 * c.height), 1, 1).data]; return [at(110, 110), at(290, 190), at(90, 150), at(310, 150)] }"); assert all(g[1] > 120 and g[0] < 60 for g in green[:2]) and all(g[0] > 240 for g in green[2:]), green
