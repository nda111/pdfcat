"""Zooming the viewer every way there is (Ctrl and the wheel, quickly and slowly, the size slider by its keys, the size typed in, back
to 100%, Ctrl and +/-, two fingers on a touch screen), from the middle of a long document, with the computer slowed down so pages are
still being drawn as the next step comes: at every frame each page in sight shows a drawing (never blank or fading in from nothing
while it's redrawn), no page in sight is missing, and the place zoomed about (under the pointer or the fingers; the middle of the view
for the slider, the field and the keys) stays where it was. Made-up pages only.
Build first (npm run build), then: uv run python tests/test_zoom_flash.py"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

# Each frame: the pages in sight (as seen: one hidden on its way out isn't), how much of a drawing each shows, and where the place
# watched is on the page under it
REC = """([x, y, ms]) => { window.rec = []; const t0 = performance.now(); const sc = document.querySelector('[data-preview]').closest('[data-scroller]')
  const op = (e) => { let o = 1; for (let n = e; n && n !== sc; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o }
  const step = () => {
    const view = sc.getBoundingClientRect()
    const ps = [...sc.querySelectorAll('li[data-preview]')].filter((p) => getComputedStyle(p).visibility !== 'hidden').map((p) => ({ p, r: (p.querySelector('figure > div') ?? p).getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > view.top + 2 && r.top < view.bottom - 2 && r.right > view.left && r.left < view.right)
    const shown = ps.map(({ p, r }) => { const cs = [...p.querySelectorAll('canvas')].filter((c) => c.width && c.closest('li') === p && c.getBoundingClientRect().width > r.width * 0.5)
      return { id: p.dataset.preview, top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), ink: Math.max(0, ...cs.map(op)) } })
    const under = ps.find(({ r }) => y >= r.top && y <= r.bottom)
    window.rec.push({ t: Math.round(performance.now() - t0), shown, under: under?.p.dataset.preview ?? null, fy: under ? (y - under.r.top) / under.r.height : null, fx: under ? (x - under.r.left) / under.r.width : null, top: view.top, bottom: view.bottom, vw: view.width, uw: under ? under.r.width : 0, dbg: { st: Math.round(sc.scrollTop), sh: sc.scrollHeight, ul: sc.querySelector('ul')?.dataset.laid, lis: [...sc.querySelectorAll('li[data-preview]')].map((p) => [p.dataset.laid, getComputedStyle(p).visibility[0], Math.round(p.getBoundingClientRect().top), Math.round(+getComputedStyle(p).opacity * 100)]) } })
    if (performance.now() - t0 < ms) requestAnimationFrame(step) }
  requestAnimationFrame(step) }"""


def check(name, rec, zoomed_in=None):
    assert len(rec) > 30, (name, len(rec))
    bad = []
    for f in rec:
        if not f['shown']: bad.append((f['t'], 'nothing in sight', f['dbg'])); continue
        faint = [(s['id'], round(s['ink'], 2)) for s in f['shown'] if s['ink'] < 0.97]
        if faint: bad.append((f['t'], 'not drawn', faint))
        # (no gap where a page should be: pages one after another, the first at the top of the view or above it, the last down to its bottom)
        tops = sorted(f['shown'], key=lambda s: s['top'])
        gaps = [b['top'] - a['bottom'] for a, b in zip(tops, tops[1:])]
        if any(g > 60 for g in gaps): bad.append((f['t'], 'gap', gaps))
    assert not bad, (name, len(bad), bad[:4])
    # (the place zoomed about stays where it was: on the same page, within a few hundredths of it)
    fys = [f['fy'] for f in rec if f['under'] == rec[0]['under']]
    if len(fys) != len(rec):
        i = next(i for i, f in enumerate(rec) if f['under'] != rec[0]['under'])
        for f in rec[max(0, i - 2):i + 3]: print(f['t'], f['under'] and f['under'][:4], f['fy'], [(s['id'][:4], s['top'], s['bottom'], s['w']) for s in f['shown']])
    assert len(fys) == len(rec), (name, 'went to another page', rec[0]['under'], {f['under'] for f in rec})
    # (across, only once it's wider than the view: narrower, it's in the middle, and can't be moved sideways)
    fxs = [f['fx'] for f in rec if f['uw'] >= f['vw'] - 2] or [0]
    assert max(fys) - min(fys) < 0.03 and max(fxs) - min(fxs) < 0.03, (name, 'moved', min(fys), max(fys), min(fxs), max(fxs))
    if zoomed_in is not None:
        a, b = rec[0]['shown'][0]['w'], rec[-1]['shown'][0]['w']
        assert (b > a * 1.3) if zoomed_in else (b < a / 1.3), (name, a, b)
    print('ok', name)


def viewer(ed, touch=False):
    page, picker = ed.use('page picker')
    picker.set_input_files([file('긴.pdf', make_pdf(30))]); expect(page.locator('[data-page]').first).to_be_visible(); page.wait_for_timeout(1200)
    if touch: page.get_by_role('button', name='뷰어로 열기').click(); v = page  # (in this tab, where there's touch)
    else:
        with page.expect_popup() as pop: page.get_by_role('button', name='뷰어로 열기').click()
        v = pop.value; v.wait_for_load_state('load')
    expect(v.locator('[data-preview]').first).to_be_visible(timeout=15_000); v.wait_for_timeout(1500)
    return v


def to(v, percent):
    group = v.get_by_role('group', name='페이지 보기의 크기'); field = group.get_by_label('배율'); field.fill(str(percent)); field.press('Enter'); v.wait_for_timeout(800)


def middle(v, at=0.4):
    v.evaluate(f"() => {{ const sc = document.querySelector('[data-preview]').closest('[data-scroller]'); sc.scrollTo(sc.scrollLeft, sc.scrollHeight * {at}) }}"); v.wait_for_timeout(1500)
    box = v.evaluate("() => { const r = document.querySelector('[data-preview]').closest('[data-scroller]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }")
    return box


def slow(v, rate=4):
    cdp = v.context.new_cdp_session(v); cdp.send('Emulation.setCPUThrottlingRate', {'rate': rate}); return cdp


with editor() as ed:
    v = viewer(ed); cdp = slow(v)
    size = v.viewport_size

    # Ctrl and the wheel, quickly (a trackpad's pinch), then slowly (each step once the last is being drawn), in and out
    for name, steps, wait, dy, at in (('wheel quick in', 10, 30, -30, 0.4), ('wheel slow in', 6, 260, -40, 0.5), ('wheel slow out', 6, 260, 40, 0.45), ('wheel quick out', 10, 30, 30, 0.35)):
        to(v, 100 if dy < 0 else 300); middle(v, at); x, y = size['width'] * 0.55, size['height'] * 0.5
        v.mouse.move(x, y); v.wait_for_timeout(300)
        v.evaluate(REC, [x, y, steps * wait + 1800]); v.keyboard.down('Control')
        for _ in range(steps): v.mouse.wheel(0, dy); v.wait_for_timeout(wait)
        v.keyboard.up('Control'); v.wait_for_timeout(steps * wait + 1900)
        check(name, v.evaluate('window.rec'), dy < 0)

    # Ctrl and + / - (the pages, not the browser's page), about the middle of the view
    for name, key, n in (('ctrl+ keys', 'Control+Equal', 4), ('ctrl- keys', 'Control+Minus', 4)):
        to(v, 100); x, y = middle(v, 0.5)
        v.evaluate(REC, [x, y, n * 250 + 1800])
        for _ in range(n): v.keyboard.press(key); v.wait_for_timeout(250)
        v.wait_for_timeout(n * 250 + 1900)
        check(name, v.evaluate('window.rec'), key.endswith('Equal'))

    # The size slider, by its keys (as its buttons go: a step each), the size typed in, and back to 100%: about the middle of the view
    to(v, 100); x, y = middle(v, 0.5)
    group = v.get_by_role('group', name='페이지 보기의 크기'); slider = group.get_by_role('slider')
    v.evaluate(REC, [x, y, 6 * 200 + 1800]); slider.focus()
    for _ in range(6): v.keyboard.press('ArrowRight'); v.wait_for_timeout(200)
    v.wait_for_timeout(6 * 200 + 1900); check('slider', v.evaluate('window.rec'), True)
    x, y = middle(v, 0.3)
    field = group.get_by_label('배율')
    v.evaluate(REC, [x, y, 2400]); field.fill('60'); field.press('Enter'); v.wait_for_timeout(2500); check('typed', v.evaluate('window.rec'), False)
    x, y = middle(v, 0.6)
    v.evaluate(REC, [x, y, 2400]); group.get_by_role('button', name='100%로 되돌리기').click(); v.wait_for_timeout(2500); check('reset', v.evaluate('window.rec'), True)

TABLET = {'viewport': {'width': 1500, 'height': 800}, 'has_touch': True}  # (a computer with a touch screen: the viewer opens as on any)
with editor(TABLET) as ed:
    v = viewer(ed, True); cdp = slow(v); touch = v.context.new_cdp_session(v)
    send = lambda kind, pts: touch.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': px, 'y': py, 'id': i} for i, (px, py) in enumerate(pts)]})
    for name, spread, at in (('pinch in', 1, 0.4), ('pinch out', -1, 0.5)):
        to(v, 100 if spread > 0 else 250); middle(v, at); cx, cy = 820, 430
        v.evaluate(REC, [cx, cy, 2600])
        a, b = (60, 160) if spread > 0 else (160, 60)
        send('touchStart', [(cx - a, cy), (cx + a, cy)]); v.wait_for_timeout(30)
        for k in range(1, 13): d = a + (b - a) * k / 12; send('touchMove', [(cx - d, cy), (cx + d, cy)]); v.wait_for_timeout(30)
        send('touchEnd', []); v.wait_for_timeout(2400)
        check(name, v.evaluate('window.rec'), spread > 0)
print('all passed')
