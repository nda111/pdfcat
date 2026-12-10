// The settings' linked addresses (see linked.ts): an address typed in, or found (on the servers linked already), linked; under the box, a list of
// what's found (first, to be linked or ignored) and what's linked. The list grows up to five rows, then scrolls with a bar as pdfcat's (ScrollArea).
import { find, ignore, link, linkedIn, originOf, unlink, type Found } from '../../linked'

const say = (name: string) => browser.i18n.getMessage(name as never), still = matchMedia('(prefers-reduced-motion: reduce)'), soft = 'cubic-bezier(.35, .1, .15, 1)'
const ROW = 44
const section = document.querySelector<HTMLElement>('#linked')!, form = section.querySelector('form')!, address = form.querySelector('input')!, finder = section.querySelector<HTMLButtonElement>('#find')!
const wrong = section.querySelector<HTMLElement>('.wrong')!, note = section.querySelector<HTMLElement>('.note')!, box = section.querySelector<HTMLElement>('.box')!, list = box.querySelector('ul')!, thumb = box.querySelector<HTMLElement>('.thumb')!
let found: Found[] = []

type Row = { key: string; origin: string; app?: string; found: boolean }
function rowOf({ key, origin, app, found: isFound }: Row) {
  const row = document.createElement('li'), what = document.createElement('span'), tools = document.createElement('span')
  row.dataset.key = key
  if (isFound) row.dataset.found = ''
  what.className = 'what'
  if (app) { const name = document.createElement('b'); name.textContent = app; what.append(name, ' ') }
  what.append(origin)
  what.title = origin
  tools.className = 'tools'
  const button = (name: string, quiet: boolean, act: () => Promise<unknown>) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = say(name)
    if (quiet) b.className = 'quiet'
    b.addEventListener('click', () => void act().then(render))
    tools.append(b)
  }
  if (isFound) {
    button('setupIgnore', true, async () => { await ignore(origin); found = found.filter((f) => f.origin !== origin) })
    button('setupLink', false, async () => { if (await link(origin)) found = found.filter((f) => f.origin !== origin) })
  } else button('setupUnlink', true, () => unlink(origin))
  row.append(what, tools)
  return row
}
/** (the name faded at its end, where it's longer than there's room for) */
const fade = (row: HTMLElement) => { const what = row.querySelector<HTMLElement>('.what')!; what.dataset.long = String(what.scrollWidth > what.clientWidth + 1) }

/** What's there now, each row in or out as it comes and goes (one after another: it's asked for from more than one place) */
let drawn: Promise<void> = Promise.resolve()
export const render = () => (drawn = drawn.then(draw, draw))
async function draw() {
  const linked = await linkedIn(), rows: Row[] = [...found.map((f) => ({ key: `found ${f.origin}`, origin: f.origin, app: f.app, found: true })), ...linked.map((origin) => ({ key: `linked ${origin}`, origin, found: false }))]
  const keys = new Set(rows.map((r) => r.key)), there = new Map([...list.children].filter((e) => !(e as HTMLElement).dataset.going).map((e) => [(e as HTMLElement).dataset.key!, e as HTMLElement]))
  const quick = still.matches || box.hidden
  for (const [key, row] of there) {
    if (keys.has(key)) continue
    row.dataset.going = 'true'
    if (quick) { row.remove(); continue }
    void row.animate([{ height: `${ROW}px`, opacity: 1 }, { height: '0px', opacity: 0, paddingBlock: 0, borderTopWidth: 0 }], { duration: 260, easing: soft, fill: 'forwards' }).finished.then(() => { row.remove(); bar(); if (!list.children.length) box.hidden = true })
  }
  let before: Element | null = list.firstElementChild
  for (const r of rows) {
    while (before && (before as HTMLElement).dataset.going) before = before.nextElementSibling
    let row = there.get(r.key)
    if (!row) {
      row = rowOf(r)
      list.insertBefore(row, before)
      if (!quick) row.animate([{ height: '0px', opacity: 0 }, { height: `${ROW}px`, opacity: 1 }], { duration: 300, easing: soft })
    } else if (row !== before) list.insertBefore(row, before)
    else before = before.nextElementSibling
    fade(row)
  }
  if (rows.length) box.hidden = false
  else if (quick) box.hidden = true
  bar()
}

// ---- the bar: thin, shown while it's scrolled or the pointer is on it, and it can be held and moved
let hide = 0
function bar(show = false) {
  const { clientHeight: seen, scrollHeight: all, scrollTop: at } = list
  thumb.hidden = all <= seen + 1
  if (thumb.hidden) return
  const tall = Math.max(24, (seen / all) * seen)
  thumb.style.height = `${tall}px`
  thumb.style.transform = `translateY(${(at / (all - seen)) * (seen - tall)}px)`
  if (!show) return
  thumb.dataset.shown = 'true'
  clearTimeout(hide)
  hide = window.setTimeout(() => { if (!thumb.dataset.held && !box.matches(':hover')) delete thumb.dataset.shown }, 900)
}
list.addEventListener('scroll', () => bar(true), { passive: true })
box.addEventListener('pointerenter', () => bar(true))
box.addEventListener('pointerleave', () => bar(true))
thumb.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  thumb.setPointerCapture(e.pointerId)
  thumb.dataset.held = 'true'
  const from = e.clientY, top = list.scrollTop, per = (list.scrollHeight - list.clientHeight) / (list.clientHeight - thumb.offsetHeight)
  const move = (m: PointerEvent) => { list.scrollTop = top + (m.clientY - from) * per }
  thumb.addEventListener('pointermove', move)
  thumb.addEventListener('pointerup', () => { thumb.removeEventListener('pointermove', move); delete thumb.dataset.held; bar(true) }, { once: true })
})
new ResizeObserver(() => { bar(); for (const row of list.children) fade(row as HTMLElement) }).observe(list)

// ---- typed in
address.placeholder = say(address.dataset.hint!)
address.addEventListener('input', () => { wrong.hidden = true })
form.addEventListener('submit', (e) => {
  e.preventDefault()
  const origin = originOf(address.value.trim())
  wrong.hidden = !!origin
  if (origin) void link(origin).then((done) => { if (done) { address.value = ''; found = found.filter((f) => f.origin !== origin) } return render() })
})

// ---- found
let noted = 0
export async function look() {
  finder.disabled = true
  finder.textContent = say('setupFinding')
  try {
    const now = await find(), known = new Set(found.map((f) => f.origin))
    found = [...now.filter((f) => !known.has(f.origin)), ...found.filter((f) => now.some((n) => n.origin === f.origin))]
    note.hidden = now.length > 0
    clearTimeout(noted)
    if (!now.length) noted = window.setTimeout(() => { note.hidden = true }, 5000)
    await render()
    list.scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' })
  } finally {
    finder.disabled = false
    finder.textContent = say('setupFind')
  }
}
finder.addEventListener('click', () => void look())
