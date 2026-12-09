"""QR codes and barcodes on pages: told under the pointer, opened or copied once they're clicked. Build first (npm run build), then: uv run python tests/test_codes.py [folder for screenshots]"""
from playwright.sync_api import expect
from editor import ROOT, editor

with editor() as ed:
    page, picker, dialog, shot = ed.use('page picker dialog shot'); fetched = []; page.on('response', lambda r: fetched.append(r.url) if 'zxing' in r.url else None)
    page.context.grant_permissions(['clipboard-read', 'clipboard-write']); picker.set_input_files(str(ROOT / 'tests/files/codes.pdf')); first, second = page.locator('[data-preview]').nth(0), page.locator('[data-preview]').nth(1); codes = first.locator('[data-code]')
    expect(codes).to_have_count(4, timeout=15_000); told = sorted(c.get_attribute('title') for c in codes.all()); assert told == ['QR코드\nWIFI:S:lab;T:WPA;P:비밀;;', 'QR코드\nhttps://example.com/a?b=c', '바코드\n5901234123457', '바코드\nPDFCAT-29'], told
    s = first.locator('[data-whole]').bounding_box(); b = first.get_by_role('button', name='https://example.com').bounding_box(); at = [round(v * 595 / s['width']) for v in (b['x'] - s['x'], b['y'] - s['y'], b['width'], b['height'])]; assert 52 < at[0] < 66 and 82 < at[1] < 96 and 80 < at[2] < 106, at
    first.get_by_role('button', name='https://example.com').click(); expect(dialog).to_contain_text('https://example.com/a?b=c'); expect(dialog.get_by_role('button', name='열기')).to_be_visible(); shot(page, 'code-link'); page.keyboard.press('Escape'); expect(dialog).to_have_count(0)
    first.get_by_role('button', name='WIFI').click(); expect(dialog.get_by_role('heading', name='QR코드')).to_be_visible(); expect(dialog.get_by_role('button', name='닫기', exact=True)).to_be_visible(); shot(page, 'code-text'); dialog.get_by_role('button', name='내용 복사').click(); page.wait_for_timeout(300); assert page.evaluate('navigator.clipboard.readText()') == 'WIFI:S:lab;T:WPA;P:비밀;;'; page.keyboard.press('Escape')
    second.scroll_into_view_if_needed(); page.wait_for_timeout(1500); assert second.locator('[data-code]').count() == 0 and fetched, fetched

# in a file a pipeline made, with a watermark over them and made smaller: the same ones, at the same places
with editor() as ed:
    page, picker, dialog = ed.use('page picker dialog'); page.evaluate('delete window.showSaveFilePicker'); picker.set_input_files(str(ROOT / 'tests/files/codes.pdf')); expect(page.locator('[data-tab]')).to_have_count(1); codes = page.locator('[data-preview]').nth(0).locator('[data-code]')
    def there():
        expect(codes).to_have_count(4, timeout=20_000); s = page.locator('[data-preview] [data-whole]').first.bounding_box(); return {c.get_attribute('title'): [round((b[k] - s.get(k, 0) * (k in 'xy')) * 595 / s['width']) for k in ('x', 'y', 'width', 'height')] for c in codes.all() if (b := c.bounding_box())}
    was = there(); page.keyboard.press('q')
    for kind in ('watermark', 'compress'):
        dialog.locator(f'[data-add="{kind}"]').click(); page.wait_for_timeout(450)
        if kind == 'watermark': dialog.get_by_role('textbox', name='워터마크', exact=True).fill('초안')
    dialog.get_by_role('checkbox', name='codes.pdf', exact=True).set_checked(True)
    with page.expect_download(timeout=60_000) as d: dialog.get_by_role('button', name='실행', exact=True).click()
    made = d.value.path().read_bytes(); page.reload(); expect(page.locator('[data-tab]')).to_have_count(1); page.wait_for_timeout(500); picker.set_input_files([{'name': 'made.pdf', 'mimeType': 'application/pdf', 'buffer': made}]); expect(page.locator('[data-tab]')).to_have_count(2); page.locator('[data-tab]').nth(1).click(); page.wait_for_timeout(1500)
    now = there(); assert was.keys() == now.keys() and all(abs(a - b) <= 4 for k in was for a, b in zip(was[k], now[k])), (was, now)
