"""A box drawn with the pointer wandering, over none, one and many: while it's drawn only the box and what it covers change; let go, the rest
follows once; Escape puts back what was there."""
from editor import *

# What changed in the page but for the box and the pages or rows themselves (an attribute written again as it was is no change; nor is a
# field's name, which React takes away and puts back; and the scrollbar goes by itself, a while after the last scroll;
# pdf.js measures letters on a canvas that isn't seen)
WATCH = """() => { const seen = window.seen = []; window.watching = new MutationObserver((all) => { for (const m of all) {
  const e = m.target.nodeType === 1 ? m.target : m.target.parentElement
  if (!e || e === document.documentElement || e.closest('.corecat-marquee, [data-band], [data-page], [data-tab]')) continue
  if (['name', 'data-shown'].includes(m.attributeName)) continue
  if (m.type === 'attributes' && m.oldValue === e.getAttribute(m.attributeName)) continue
  if (m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 1 && (n.matches('.corecat-marquee') || n.style.display === 'none'))) continue
  seen.push(`${m.type} ${m.attributeName ?? ''} ${e.tagName} ${(e.getAttribute('aria-label') ?? e.className?.toString() ?? '').slice(0, 60)} ${[...m.addedNodes, ...m.removedNodes].map((n) => (n.outerHTML ?? n.data ?? '').slice(0, 120))}`) } })
  watching.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true }) }"""

with editor() as e:
    page = e.page
    e.picker.set_input_files([file(f'{name}.pdf', make_pdf(n)) for name, n in (('a', 5), ('b', 4), ('c', 6), ('d', 3))])
    expect(page.locator('[data-tab]')).to_have_count(4)

    def now():
        return page.evaluate("""() => ({ pages: document.querySelectorAll('main [data-page][aria-selected=true]').length, rows: document.querySelectorAll('[data-tab] [data-on=true]').length,
          sections: document.querySelectorAll('main [data-section]').length, previews: document.querySelectorAll('[data-preview]').length })""")

    def wander(start, places):
        """Pressed at `start`, then three times round `places`: what was there at each, once nothing else has changed"""
        page.mouse.move(*start); page.wait_for_timeout(900)
        page.evaluate(WATCH)
        page.mouse.down()
        was = []
        for _ in range(3):
            for at in places:
                page.mouse.move(*at, steps=5); page.wait_for_timeout(60)
                was.append(now())
        seen = page.evaluate('() => { watching.disconnect(); return seen }')
        assert not seen, (len(seen), sorted(set(seen))[:20])
        assert page.evaluate("'boxing' in document.documentElement.dataset")
        return was

    def settled():
        page.wait_for_timeout(900)
        assert not page.evaluate("'boxing' in document.documentElement.dataset")
        return now()

    # The pages: the page view goes on showing all of them until it's let go of
    e.tab('c.pdf').click(); expect(page.locator('main [data-page]')).to_have_count(6); page.wait_for_timeout(900)
    boxes = [page.locator('main [data-page]').nth(i).bounding_box() for i in range(3)]
    x, y = boxes[0]['x'] - 8, boxes[0]['y'] + 20
    places = [(boxes[0]['x'] + 90, y + 40), (boxes[2]['x'] + 60, y + 40), (x + 1, y + 2)]
    was, before = wander((x, y), places), now()
    assert [w['pages'] for w in was[:3]] == [1, 3, 0], was[:3]
    assert len({w['previews'] for w in was}) == 1, was
    page.mouse.move(*places[1]); page.wait_for_timeout(60); page.mouse.up()
    assert settled()['pages'] == 3
    expect(page.locator('main footer')).to_contain_text('3')
    # (with some selected before: Escape, and it's those again)
    was = wander((x, boxes[0]['y'] + 5), [(boxes[0]['x'] + 90, y + 40), (x + 1, y + 2)])
    page.keyboard.press('Escape'); page.mouse.up()
    assert settled()['pages'] == 3
    e.esc(); assert settled()['pages'] == 0

    # The documents: the workspace goes on showing the one that was shown
    rows = [page.locator('[data-tab]').nth(i).bounding_box() for i in range(4)]
    x, y = rows[0]['x'] - 4, rows[0]['y'] + 5
    places = [(x + 60, rows[1]['y'] + 20), (x + 60, rows[3]['y'] + 20), (x + 1, y + 1)]
    was = wander((x, y), places)
    assert [w['rows'] for w in was[:2]] == [2, 4] and {w['rows'] for w in was} == {1, 2, 4}, was[:3]
    assert {w['sections'] for w in was} == {1}, was
    page.mouse.move(*places[1]); page.wait_for_timeout(60); page.mouse.up()
    end = settled(); assert (end['rows'], end['sections']) == (4, 4), end
    wander((x, y), places[:1]); page.keyboard.press('Escape'); page.mouse.up()
    end = settled(); assert (end['rows'], end['sections']) == (4, 4), end

    # With a tool in hand, Escape while drawing is the box's: the tool stays, and goes with the next
    rows = [page.locator('[data-tab]').nth(i).bounding_box() for i in range(4)]
    for tool, there in (('자르기', '[data-frame]'), ('마크업', '[role=radio][aria-label="메모"], [role=radio]:has-text("메모")')):
        e.tab('a.pdf').click(); page.wait_for_timeout(600)
        page.keyboard.press({'자르기': 'c', '마크업': 'h'}[tool]); expect(page.locator(there).first).to_be_visible(); page.wait_for_timeout(600)
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(*places[1], steps=5); page.keyboard.press('Escape'); page.mouse.up()
        assert settled()['rows'] == 1; expect(page.locator(there).first).to_be_visible()
        page.keyboard.press('Escape'); expect(page.locator(there)).to_have_count(0)

print('all passed')
