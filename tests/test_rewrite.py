"""Files written anew: smaller, as PDF/A, and damaged ones made whole. Build first (npm run build), then: uv run python tests/test_rewrite.py [folder for screenshots]"""
import io, os, zlib
from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, NameObject, NumberObject, StreamObject
from editor import editor, file, make_pdf, shots

N = NameObject


def with_picture():
    """Pages with a big picture on the first (noise over a slope: what's made smaller by having fewer pixels), attached to, with links and fields"""
    w = PdfWriter(clone_from=io.BytesIO(make_pdf(4))); side = 1600; noise = os.urandom(side * side)
    data = bytes(min(255, (x % side) // 8 + (n & 31)) for x, n in enumerate(noise) for _ in range(3)); image = StreamObject(); image._data = zlib.compress(data)
    image.update({N('/Type'): N('/XObject'), N('/Subtype'): N('/Image'), N('/Width'): NumberObject(side), N('/Height'): NumberObject(side), N('/BitsPerComponent'): NumberObject(8), N('/ColorSpace'): N('/DeviceRGB'), N('/Filter'): N('/FlateDecode')})
    page = w.pages[0]; page['/Resources'][N('/XObject')] = DictionaryObject({N('/I'): w._add_object(image)}); old = page['/Contents'].get_object(); new = StreamObject(); new._data = old.get_data() + b' q 200 0 0 200 60 90 cm /I Do Q'; page[N('/Contents')] = w._add_object(new)
    w.add_attachment('note.txt', b'hello'); out = io.BytesIO(); w.write(out); return out.getvalue()


def without_font():
    """Korean, in a font that isn't in the file"""
    w = PdfWriter(clone_from=io.BytesIO(make_pdf(1))); page = w.pages[0]
    under = w._add_object(DictionaryObject({N('/Type'): N('/Font'), N('/Subtype'): N('/CIDFontType0'), N('/BaseFont'): N('/HYSMyeongJo-Medium'), N('/CIDSystemInfo'): DictionaryObject()}))
    page['/Resources']['/Font'][N('/F2')] = w._add_object(DictionaryObject({N('/Type'): N('/Font'), N('/Subtype'): N('/Type0'), N('/BaseFont'): N('/HYSMyeongJo-Medium'), N('/Encoding'): N('/UniKS-UCS2-H'), N('/DescendantFonts'): ArrayObject([under])}))
    out = io.BytesIO(); w.write(out); return out.getvalue()


with editor() as ed:
    page, picker, dialog, shot, problems = ed.use('page picker dialog shot problems')
    def saved(act):
        with page.expect_download(timeout=60000) as d: act()
        return d.value.suggested_filename, open(d.value.path(), 'rb').read()
    links = lambda r: sum(a.get_object()['/Subtype'] == '/Link' for p in r.pages for a in p.get('/Annots') or [])
    shown = lambda p: tuple(round(float(v)) for v in (p.mediabox.width, p.mediabox.height)[::-1 if p.rotation % 180 else 1])
    texts = lambda r: [next((c for c in 'ABCDEFGHI' if f'Page-{c}' in p.extract_text()), '') for p in r.pages]

    # smaller: how big each would be is told, the links, bookmarks and turns stay, and the document here is as it was
    big = with_picture(); picker.set_input_files([file('큰.pdf', big)]); page.wait_for_timeout(900); page.keyboard.press('z'); expect(dialog).to_be_visible(); made = dialog.locator('[data-made]')
    for i in range(3): expect(made.nth(i)).to_contain_text('%', timeout=60000)
    shot(page, 'compress'); dialog.get_by_text('가장 작게').click(); name, least = saved(dialog.get_by_role('button', name='줄인 사본 저장').click); expect(dialog).to_have_count(0)
    r = PdfReader(io.BytesIO(least)); assert name == '큰 (압축).pdf' and len(least) < len(big) / 5, (name, len(least), len(big)); assert texts(r) == list('ABCD') and links(r) == 2 and len(r.outline) == 4 and shown(r.pages[2]) == (400, 300), (texts(r), links(r), r.outline, shown(r.pages[2]))
    assert {k: v['/V'] for k, v in r.get_fields().items()} == {f'field-{c}': f'value-{c}' for c in 'ABCD'} and list(r.attachments) == ['note.txt'], r.get_fields()
    expect(page.get_by_role('img', name='저장 안 됨')).to_have_count(0)

    # as PDF/A, which says so; the links are still there, what's attached isn't
    page.keyboard.press('p'); dialog.get_by_role('button', name='PDF/A', exact=True).click(); shot(page, 'pdfa'); name, kept = saved(dialog.get_by_role('button', name='내보내기').click); r = PdfReader(io.BytesIO(kept)); about = r.trailer['/Root']['/Metadata'].get_data().decode()
    assert name == '큰 (PDF-A).pdf' and 'pdfaid:part' in about and texts(r) == list('ABCD') and links(r) == 2 and not list(r.attachments) and '/OutputIntents' in r.trailer['/Root'], (name, texts(r), links(r))
    if shots: (shots / 'archive.pdf').write_bytes(kept); (shots / 'small.pdf').write_bytes(least); (shots / 'big.pdf').write_bytes(big)

    # its font isn't there: a PDF/A would be without its text, and that's told
    picker.set_input_files([file('글꼴 없음.pdf', without_font())]); page.wait_for_timeout(900); page.keyboard.press('p'); dialog.get_by_role('button', name='PDF/A', exact=True).click(); dialog.get_by_role('button', name='내보내기').click(); expect(page.get_by_text('글꼴이 파일에 들어 있지 않아')).to_be_visible(timeout=30000)

    # damaged: cut off, and with nothing left at the end. What's there is opened, as not saved, and can be.
    whole = make_pdf(9)
    for title, bad, least in (('잘림.pdf', whole[:int(len(whole) * 0.6)], 3), ('끝 없음.pdf', whole[:whole.rindex(b'xref\n', 0, whole.rindex(b'startxref'))], 9)):
        picker.set_input_files([file(title, bad)]); expect(page.get_by_text(f'"{title}"이(가) 손상되어')).to_be_visible(timeout=15000); expect(page.locator('[data-section]:not([inert])')).to_have_attribute('aria-label', title); page.wait_for_timeout(500)
        _, out = saved(ed.button('저장').click); got = texts(PdfReader(io.BytesIO(out))); assert len(got) >= least and got == list('ABCDEFGHI')[:len(got)], (title, got)
    before = len(problems); picker.set_input_files([file('아님.pdf', b'%PDF-1.7 nothing')]); expect(page.get_by_text('아님.pdf').first).to_be_visible(); page.wait_for_timeout(500); del problems[before:]  # (said in the console too)
