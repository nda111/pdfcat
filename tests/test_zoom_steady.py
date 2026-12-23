"""Zooming the viewer by small Ctrl+wheel steps (as a trackpad's pinch comes), from the middle of a long document: at every frame the
pages that should be in sight are there (none missing for a frame as the step's scroll was told late), none glides in from where it was
before the zoom (one that had been out of sight a moment), nothing moves once the last step is done, and the place under the pointer
stays under it. Made-up pages only. Build first (npm run build), then: uv run python tests/test_zoom_steady.py"""
from playwright.sync_api import expect
from editor import editor, file, make_pdf

REC = """([x, y]) => { window.rec = []; const t0 = performance.now(); const step = () => {
  const ps = [...document.querySelectorAll('[data-preview]')].filter((p) => getComputedStyle(p).visibility !== 'hidden').map((p) => ({ id: p.dataset.preview, r: p.getBoundingClientRect() })).filter(({ r }) => r.bottom > 0 && r.top < innerHeight)  // (as seen: one hidden on its way out isn't)
  const under = ps.find(({ r }) => y >= r.top && y <= r.bottom)
  window.rec.push({ t: performance.now() - t0, ps: ps.map(({ id, r }) => [id, Math.round(r.top), Math.round(r.left), Math.round(r.width)]), fy: under ? (y - under.r.top) / under.r.height : null, under: under?.id })
  if (performance.now() - t0 < 1800) requestAnimationFrame(step) }; requestAnimationFrame(step) }"""

with editor() as ed:
    page, picker = ed.use('page picker')
    picker.set_input_files([file('긴.pdf', make_pdf(30))]); expect(page.locator('[data-page]')).to_have_count(30); page.wait_for_timeout(1200)
    with page.expect_popup() as pop: page.get_by_role('button', name='뷰어로 열기').click()
    v = pop.value; v.wait_for_load_state('load'); expect(v.locator('[data-preview]').first).to_be_visible(timeout=15_000); v.wait_for_timeout(1500)
    v.evaluate("() => { const sc = document.querySelector('[data-preview]').closest('[data-scroller]'); sc.scrollTo(0, sc.scrollHeight * 0.4) }"); v.wait_for_timeout(1200)
    size = v.viewport_size; x, y = size['width'] * 0.55, size['height'] * 0.5
    v.mouse.move(x, y); v.wait_for_timeout(400)
    v.evaluate(REC, [x, y])
    v.keyboard.down('Control')
    for _ in range(10): v.mouse.wheel(0, -30); v.wait_for_timeout(30)
    v.keyboard.up('Control')
    v.wait_for_timeout(1900)
    rec = v.evaluate('window.rec')
    assert len(rec) > 40, len(rec)
    # (every frame: some page in sight, and the one under the pointer there)
    assert all(f['ps'] and f['under'] for f in rec), [f for f in rec if not (f['ps'] and f['under'])][:3]
    # (each page in sight is as big as the others then: none drawn at the size it had before a step, on its way to its place)
    for f in rec:
        widths = {w for _, _, _, w in f['ps']}; assert max(widths) - min(widths) <= 2, f
    # (once the last step is done, nothing moves: no page gliding to its place afterwards)
    last = max(i for i in range(1, len(rec)) if rec[i]['ps'] != rec[i - 1]['ps'])
    assert rec[last]['t'] < rec[-1]['t'] - 1000, (rec[last]['t'], rec[-1]['t'])
    still = [f for f in rec if f['t'] > rec[last]['t']]; assert still and all(f['ps'] == rec[last]['ps'] for f in still)
    # (the place under the pointer stays under it, within a few hundredths of a page, across the whole zoom)
    fys = [f['fy'] for f in rec if f['under'] == rec[0]['under']]; assert len(fys) == len(rec) and max(fys) - min(fys) < 0.03, (min(fys), max(fys))
    assert rec[-1]['ps'][0][3] > rec[0]['ps'][0][3] * 2, (rec[0]['ps'], rec[-1]['ps'])  # (zoomed in, a lot)
print('all passed')
