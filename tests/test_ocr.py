"""Reading text in scans: what it needs comes the first time, and goes on from where it was; a form with a stamp over it; Ctrl+A in the page view. Build first (npm run build), then: uv run python tests/test_ocr.py [folder for screenshots]"""
import base64, io
from playwright.sync_api import expect
from pypdf import PdfReader
from editor import Quiet, editor, file, scans

# A form as a scanner has it: lines of a table, words in its cells, one written downwards, and a stamp over the last line
FORM = """() => { const W = 1240, H = 1754, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, W, H); g.fillStyle = '#111'; g.strokeStyle = '#222'; g.lineWidth = 2
  const font = (n, bold) => g.font = `${bold ? 'bold ' : ''}${n}px "Noto Sans KR", "Noto Sans CJK KR", sans-serif`
  font(44, true); g.fillText('자동차 검사 결과표', 400, 150); font(26)
  const rows = [['차명', '투싼(TUCSON)', '연료종류', '경유'], ['검사항목', '기준값', '측정값', '판정'], ['속도계', '32~44.4km/h', '37.6 km/h', '적합'], ['전조등', '3,000cd 이상', '18,400 cd', '적합']]
  rows.forEach((row, i) => row.forEach((text, k) => { g.strokeRect(160 + k * 230, 240 + i * 70, 230, 70); g.fillText(text, 180 + k * 230, 285 + i * 70) }))
  g.strokeRect(80, 240, 80, 280); ['앞', '축'].forEach((s, i) => g.fillText(s, 106, 330 + i * 40))
  g.fillText('이 검사 결과표는 고객서비스 차원에서 수행되는 검사 결과표입니다.', 160, 640); font(30); g.fillText('종합검사대행자 서천제일자동차공업', 300, 760)
  g.strokeStyle = 'rgba(214, 40, 40, .75)'; g.lineWidth = 7; g.beginPath(); g.arc(760, 720, 70, 0, 7); g.stroke(); g.fillStyle = 'rgba(214, 40, 40, .75)'; font(34, true); g.fillText('검사', 725, 735)
  return [c.toDataURL('image/jpeg', .92), W, H] }"""

with editor() as ed:
    page, picker, dialog, shot = ed.use('page picker dialog shot')
    url, w, h = page.evaluate(FORM); picker.set_input_files([file('검사.pdf', scans([(base64.b64decode(url.split(',')[1]), w, h)]))]); page.wait_for_timeout(1500)
    # the first time, what it needs comes, as is told; the page isn't left meanwhile without being asked, and nothing that's come is lost
    Quiet.slow = 0.06; coming = page.locator('[data-ocr-coming]'); asked = []; page.on('dialog', lambda d: (asked.append(d.type), d.accept()))
    page.evaluate('window.asksOcr = true'); page.keyboard.press('o'); expect(coming).to_contain_text('받을까요?'); assert Quiet.asked == []; shot(page, 'ocr-ask'); ed.ocr_yes.click(); expect(coming).to_contain_text('처음 한 번만'); page.keyboard.press('Escape'); page.mouse.click(5, 5); page.wait_for_timeout(2500); shot(page, 'ocr-coming')
    expect(coming).to_be_visible(); bar = coming.get_by_role('progressbar'); done = int(bar.get_attribute('aria-valuenow')); assert 0 < done < 100, done
    page.reload(); page.evaluate('window.asksOcr = true'); assert asked == ['beforeunload'], asked; expect(page.locator('[data-tab]')).to_have_count(1); kept = page.evaluate("async () => (await (await caches.open('ocr-files')).keys()).length"); assert kept > 2, kept
    Quiet.slow = 0; Quiet.asked.clear(); page.wait_for_timeout(800); page.keyboard.press('o'); expect(coming).to_contain_text('받을까요?'); ed.ocr_yes.click(); page.keyboard.press('o'); expect(page.get_by_text('이미 인식하고 있는 페이지입니다')).to_be_visible(); expect(page.locator('[data-job=ocr]')).to_have_count(1)
    expect(page.get_by_text('1 페이지의 글자를 인식했습니다')).to_be_visible(timeout=120_000); expect(coming).to_have_count(0)
    assert any(start > 0 for _, start in Quiet.asked), Quiet.asked
    words = PdfReader(io.BytesIO(ed.save())).pages[0].extract_text().replace(' ', '').replace('\n', '')
    for said in ('자동차검사결과표', '투싼(TUCSON)', '32~44.4km/h', '18,400cd', '고객서비스', '서천제일자동차공업', '앞축'): assert said in words, (said, words)
    # what was read, corrected where it is: pressed, a word can be written anew; that's what the file has then, and it's undone as anything else
    page.keyboard.press('Shift+O'); bar = page.locator('[data-ocr-review-bar]'); expect(bar).to_be_visible(); word = page.locator('[data-word][title="속도계"]'); expect(word).to_have_count(1); word.click(); field = page.locator('[data-word-input]'); expect(field).to_have_value('속도계'); shot(page, 'ocr-review')
    field.fill('속도계기'); field.press('Enter'); expect(page.locator('[data-word][title="속도계기"]')).to_have_count(1, timeout=10_000); fixed = PdfReader(io.BytesIO(ed.save())).pages[0].extract_text().replace(' ', ''); assert '속도계기' in fixed and '자동차검사결과표' in fixed, fixed
    if page.locator('[data-doubt]').count(): page.keyboard.press('Tab'); expect(page.locator('[data-word-input]')).to_be_visible(); page.keyboard.press('Escape'); expect(page.locator('[data-word-input]')).to_have_count(0)
    page.keyboard.press('Escape'); expect(bar).to_have_count(0); page.keyboard.press('Control+z'); page.wait_for_timeout(500); assert '속도계기' not in PdfReader(io.BytesIO(ed.save())).pages[0].extract_text().replace(' ', '')
    # kept: the next time, nothing comes, and it's soon done; called off, it's gone at once
    Quiet.asked.clear(); page.locator('[data-page]').first.click(); page.keyboard.press('o'); job = page.locator('[data-job=ocr]'); expect(job).to_have_count(1); job.get_by_role('button').click(); expect(job).to_have_count(0, timeout=1000); assert not Quiet.asked, Quiet.asked

    # Ctrl+A in the page view: its text, all of it, and nothing else; pressed elsewhere, not any more
    ed.ctx.grant_permissions(['clipboard-read', 'clipboard-write']); shown = page.locator('[data-preview]').first; shown.click(position={'x': 40, 'y': 40}); page.keyboard.press('Control+a'); panel = page.locator('[data-all-text]'); expect(panel).to_have_count(1); shot(page, 'all-text')
    assert page.evaluate('getSelection().toString()') == ''; page.wait_for_timeout(500); page.keyboard.press('Control+c'); page.wait_for_timeout(300); copied = page.evaluate('navigator.clipboard.readText()'); assert '자동차 검사 결과표' in copied and '서천제일자동차공업' in copied, copied
    page.locator('[data-page]').first.click(); expect(panel).to_have_count(0); page.keyboard.press('Control+a'); expect(page.locator('[data-page][aria-selected=true]')).to_have_count(1); expect(panel).to_have_count(0)

    # closed, it's told, and can be had back from there
    ed.tab('검사.pdf').hover(); ed.button('검사.pdf 닫기').click(); told = page.locator('[data-sonner-toast]').filter(has_text='검사.pdf을(를) 닫았습니다'); expect(told).to_be_visible(); shot(page, 'closed'); told.get_by_role('button', name='다시 열기').click(); expect(page.locator('[data-tab]')).to_have_count(1)

    # what one in doubt may have been: in a menu while the pointer is on it, steadily; picked from there, it's that
    MIXED = """() => { const c = document.createElement('canvas'); c.width = 1240; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1240, 600); g.fillStyle = 'rgb(130,130,130)'; g.font = '30px "Noto Sans KR", sans-serif'; g.fillText('설치높이', 150, 300); g.fillText('Il1lO0', 410, 300); return [c.toDataURL('image/jpeg', .6), 1240, 600] }"""
    url, w, h = page.evaluate(MIXED); picker.set_input_files([file('섞임.pdf', scans([(base64.b64decode(url.split(',')[1]), w, h)]))]); page.wait_for_timeout(1200); page.keyboard.press('o'); expect(page.get_by_text('틀렸을 수 있는 단어가 1개')).to_be_visible(timeout=120_000)
    page.keyboard.press('Shift+O'); doubt = page.locator('[data-doubt]'); expect(doubt).to_have_count(1); menu = page.locator('[data-word-menu]'); expect(menu).to_have_count(0)
    doubt.hover(); expect(menu).to_be_visible(); seen = []
    for _ in range(10): page.wait_for_timeout(100); seen.append(menu.count())
    assert seen == [1] * 10, seen; assert doubt.get_attribute('title') is None; read = doubt.get_attribute('data-text'); expect(menu.locator(f'[data-pick="{read}"]')).to_have_count(1); picks = menu.locator('[data-pick]'); assert picks.count() >= 2, picks.all_inner_texts(); shot(page, 'ocr-menu')
    b, m = doubt.bounding_box(), menu.bounding_box(); page.mouse.move(b['x'] + 3, b['y'] + b['height'] - 2); page.mouse.move(m['x'] + 20, m['y'] + 10, steps=6); page.wait_for_timeout(300); expect(menu).to_be_visible()
    page.mouse.move(5, 400); expect(menu).to_have_count(0)
    doubt.hover(); chosen = picks.nth(1).get_attribute('data-pick'); picks.nth(1).click(); expect(page.locator(f'[data-word][title="{chosen}"]')).to_have_count(1, timeout=10_000); expect(page.locator('[data-doubt]')).to_have_count(0)
    page.locator('[data-word]').first.click(); expect(page.locator('[data-word-input]')).to_be_visible(); expect(menu).to_have_count(0)
