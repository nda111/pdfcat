"""Every script, and emoji, kept when text is saved into a PDF (pieces.ts): text boxes in Japanese, Chinese (simplified and
traditional), Arabic and Hebrew (right to left, joined), Hindi and Thai (laid out with HarfBuzz), Greek, Russian, Georgian, Armenian,
symbols and emoji; a watermark in Arabic and Japanese with an emoji. Each is written in the fonts that have its letters, emoji as pictures; none is left out. Made-up text only.
Build first (npm run build), then: uv run python tests/test_scripts.py [folder for screenshots]   (PDFCAT_KEEP=file.pdf keeps what's saved)"""
import io, os, pathlib, re
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from editor import editor, file

def blank():
    w = PdfWriter(); w.add_blank_page(595, 842); out = io.BytesIO(); w.write(out); return out.getvalue()

TEXTS = [
    ('日本語のテキストです', ['NotoSansJP']), ('中文测试文本', ['NotoSansSC']), ('繁體中文測試', ['NotoSans']),
    ('مرحبا بالعالم', ['NotoSansArabic']), ('שלום עולם', ['Arimo']), ('नमस्ते दुनिया', ['NotoSansDevanagari']),
    ('สวัสดีชาวโลก', ['NotoSansThai']), ('Γειά σου Κόσμε', ['Arimo']), ('Привет мир', ['Arimo']), ('გამარჯობა', ['NotoSansGeorgian']),
    ('Բարեւ', ['NotoSansArmenian']), ('done ✓ ★ ∑', ['Arimo', 'NotoSansSymbols']), ('fun 😀 👍🏽 🇰🇷', ['Arimo']),
]

with editor() as ed:
    page, picker, shot, save = ed.use('page picker shot save')
    picker.set_input_files([file('글자들.pdf', blank())]); page.wait_for_timeout(900)
    first = page.locator('[data-preview]').first; s = first.locator('[data-whole]').bounding_box(); pt = s['width'] / 595
    page.keyboard.press('h'); expect(page.locator('[data-markup-bar]')).to_be_visible(); page.wait_for_timeout(500)
    for i, (text, _) in enumerate(TEXTS):
        page.keyboard.press('t'); page.wait_for_timeout(300); s = first.locator('[data-whole]').bounding_box()  # (the bar's height may change with the tool, the page with it)
        page.mouse.click(s['x'] + 40 * pt, s['y'] + (40 + 58 * i) * pt); expect(page.locator('[data-writer] textarea'), f'box {i}').to_be_visible()
        page.keyboard.insert_text(text); page.keyboard.press('Control+Enter'); expect(first.locator('[data-markup=text]')).to_have_count(i + 1)
    shot(page, 'scripts')
    # a watermark (written into the page itself), in Arabic and Japanese, with an emoji
    ed.esc(); ed.esc(); ed.esc(); page.keyboard.press('w'); field = page.locator('[data-mark-bar]').get_by_role('textbox'); expect(field).to_be_focused()
    page.keyboard.press('Control+a'); page.keyboard.insert_text('سري 日本語 😀'); page.keyboard.press('Enter'); expect(page.locator('[data-page] [data-marks]')).to_have_count(1); page.wait_for_timeout(400)
    made = save()
    if os.environ.get('PDFCAT_KEEP'): pathlib.Path(os.environ['PDFCAT_KEEP']).write_bytes(made)
    r = PdfReader(io.BytesIO(made), strict=True); boxes = {str(a.get_object()['/Contents']): a.get_object() for a in r.pages[0]['/Annots'] if a.get_object()['/Subtype'] == '/FreeText'}
    assert set(boxes) == {t for t, _ in TEXTS}, set(boxes)
    for text, faces in TEXTS:
        look = boxes[text]['/AP']['/N']; got = [str(f.get_object()['/BaseFont']) for f in look['/Resources'].get('/Font', {}).values()]
        for face in faces: assert any(face in g for g in got), (text, face, got)
        drawn = look.get_data().decode('latin-1')
        if '😀' in text: assert len(look['/Resources']['/XObject']) == 3 and drawn.count(' Do Q') == 3, (text, list(look['/Resources'].get('/XObject', {})))  # (the three emoji, pictures)
        else: assert '/XObject' not in look['/Resources'], (text, 'no picture: a font has each letter')
    # (laid out: Arabic's letters joined, fewer than its characters; Hindi's, its vowel signs as rules put them; both told as their text)
    for text, face in (('مرحبا بالعالم', 'NotoSansArabic'), ('नमस्ते दुनिया', 'NotoSansDevanagari')):
        font = next(f.get_object() for f in boxes[text]['/AP']['/N']['/Resources']['/Font'].values() if face in str(f.get_object()['/BaseFont']))
        told = font['/ToUnicode'].get_data().decode('latin-1'); hexes = [h for block in re.findall(r'beginbfchar(.*?)endbfchar', told, re.S) for h in re.findall(r'<[0-9A-Fa-f]{4}> <([0-9A-Fa-f]+)>', block)]
        said = ''.join(bytes.fromhex(h).decode('utf-16-be') for h in hexes)
        assert set(said.replace(' ', '')) <= set(text.replace(' ', '')) and len(set(said)) >= len(set(text.replace(' ', ''))) - 1, (text, said)
    # (its words told as they are, the Arabic too; the emoji, a picture on the page)
    said = re.sub(r'[\x00-\x1f\s]', '', r.pages[0].extract_text()); assert '日本語' in said and 'سري' in said, said  # (a letter of a laid-out word that isn't one by itself, as nothing)
    content = r.pages[0].get_contents().get_data().decode('latin-1'); assert content.count('/PdfcatImage') >= 1, 'the emoji, a picture'
print('all passed')
