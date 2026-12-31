// askcat moving what's shown in pdfcat (corecat 1.13's page view tools, addPageView; the user, 2026-12-31: "figure 3로 이동해줘", "zoom-in
// 해줘"): go to a page, a figure or table by its caption, a section, or words; zoom; find; select pages; show the thumbnails, the pages or
// the outline; switch between open documents. Only what's shown changes: no card, no undo. Each move goes into the browser's history
// first, so Back returns to where it was (the place, the document, the zoom).
//
// The page's own controls are lent here by those that have them: App (going to a place, the document shown, the layout and side
// panel) and PreviewPanel (zoom, fit, find), as they're drawn (setControls).
import { addPageView } from '@corecat/client'
import type { Fit } from './PreviewPanel'
import { readText, partsOf } from './pdf/find'
import { outlineOf, type Section } from './pdf/outline'
import { getSource } from './pdf/source'
import { sightNow } from './reading'
import { parseRanges } from './ranges'
import { shownDocs, type OpenDocument, type Page } from './documents'
import { store } from './store'

type Parts = { left: number; top: number; width: number; height: number }[]
export type Controls = {
  /** (App) that place in sight, marked there for a moment if `flash` */
  reveal: (pageId: string, down: number, flash?: Parts) => void
  /** (App) the document shown alone, in front */
  show: (docId: string) => void
  /** (App) the pages as thumbnails, as a page view, or both; the outline (the side panel's) */
  layout: (to: 'workspace' | 'view' | 'both') => void
  outline: () => boolean
  /** (PreviewPanel) the page view's zoom and fit */
  zoom: (to: number) => void
  fit: (to: Fit) => void
  zoomNow: () => number
  fitNow: () => Fit
  /** (PreviewPanel) find */
  seek: (words: string) => void
  step: (by: 1 | -1) => void
  found: () => { count: number; at: number; looking: boolean }
}
const controls: Partial<Controls> = {}
/** Lent by what has them, as it's drawn; given back as it goes */
export function setControls(c: Partial<Controls>): () => void {
  Object.assign(controls, c)
  return () => { for (const k of Object.keys(c) as (keyof Controls)[]) if (controls[k] === c[k]) delete controls[k] }
}
const need = <K extends keyof Controls>(k: K): Controls[K] => {
  const c = controls[k]
  if (!c) throw new Error(k === 'zoom' || k === 'fit' || k === 'seek' ? 'The page view is not shown: show it first (show_panel pages).' : 'That is not here now.')
  return c as Controls[K]
}

// ---- where things are
/** The document in front: the one with the page in sight, else the active one, else the first shown; or the one named */
function docNamed(name: unknown): OpenDocument {
  const s = store.get(), all = s.docs.filter((d) => !d.missing), asked = String(name ?? '').trim().toLowerCase()
  if (asked) {
    const d = all.find((x) => x.name.toLowerCase() === asked) ?? all.find((x) => x.name.toLowerCase().replace(/\.pdf$/, '') === asked.replace(/\.pdf$/, '')) ?? all.find((x) => x.name.toLowerCase().includes(asked))
    if (!d) throw new Error(`No open document is called "${String(name)}". Open: ${all.map((x) => `"${x.name}"`).join(', ')}.`)
    return d
  }
  const id = sightNow()?.pageId, shown = shownDocs(s)
  const d = (id && shown.find((x) => x.pages.some((p) => p.id === id))) || shown.find((x) => x.id === s.activeId) || shown[0] || all[0]
  if (!d) throw new Error('No document is open in pdfcat.')
  return d
}
const pageOf = (d: OpenDocument, n: number) => {
  const p = d.pages[n - 1]
  if (!p) throw new Error(`"${d.name}" has ${d.pages.length} pages: the page is 1 to ${d.pages.length}.`)
  return p
}
const NAMES = { figure: ['figure', 'fig\\.?', '그림', 'fig'], table: ['table', 'tab\\.?', '표'] } as const
export type Caption = { kind: 'figure' | 'table'; parts: Parts; words: string; caption: boolean }
/** A figure's or a table's caption ("Figure 3", "Fig. 3", "그림 3", "Table 2", "표 2") on a page: where it is (in parts of the page as
 *  it is in its file), its words, and whether it's the caption (the label at a line's start, or followed by ":" or ".") rather than
 *  where the text speaks of it */
export async function captionOn(p: Page, label: string): Promise<Caption | null> {
  const m = /^\s*(figure|fig\.?|그림|table|tab\.?|표)?\s*([0-9]+[a-z]?|[ivx]+)\s*$/i.exec(label)
  if (!m) return null
  const kind = m[1] && /^(table|tab|표)/i.test(m[1]) ? 'table' : 'figure', no = m[2]!.toLowerCase()
  const re = new RegExp(`(?:^|[^\\p{L}])(${NAMES[kind].join('|')})\\s*${no.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9a-z])\\s*([:.|—–-])?`, 'giu')
  let fallback: Caption | null = null
  for (const { sourceId, index } of [p, ...(p.over ? [p.over] : [])]) {
    const source = getSource(sourceId)
    if (!source) continue
    const r = await readText(source, index)
    for (const hit of r.s.matchAll(re)) {
      const from = hit.index + (hit[0].length - hit[0].trimStart().length) + (/^[^\p{L}]/u.test(hit[0].trimStart()) ? 1 : 0), to = from + hit[0].trim().length
      const words = r.exact.slice(from, from + 90).replace(/\s+/g, ' ').trim()
      const caption = !!hit[2] || from === 0 || (r.exact[from - 1] === ' ' && /[.!?)]\s*$/.test(r.exact.slice(Math.max(0, from - 3), from)))
      // (the caption's line: up to its end, or 160 letters)
      const end = Math.min(r.s.length, to + 160), parts = partsOf(r, from, caption ? end : to)
      const at = { kind, parts: caption ? parts.filter((x) => Math.abs(x.top - parts[0]!.top) < 0.06) : parts, words, caption } as Caption
      if (caption) return at
      fallback ??= at
    }
  }
  return fallback
}
async function captioned(d: OpenDocument, label: string): Promise<{ n: number; down: number; parts: Parts; words: string } | null> {
  let fallback: { n: number; down: number; parts: Parts; words: string } | null = null
  for (const [i, p] of d.pages.entries()) {
    const c = await captionOn(p, label)
    if (!c) continue
    const top = c.parts[0]?.top ?? 0, at = { n: i + 1, down: Math.max(0, c.kind === 'figure' ? top - 0.45 : top - 0.04), parts: c.parts, words: c.words }
    if (c.caption) return at
    fallback ??= at
  }
  return fallback
}
/** A section by its heading (its file's outline, else its headings), its page and where */
async function sectionOf(d: OpenDocument, title: string): Promise<{ n: number; down: number; title: string } | null> {
  const source = getSource(d.baseId) ?? getSource(d.pages[0]?.sourceId ?? '')
  if (!source) return null
  const flat = (s: Section[]): Section[] => s.flatMap((x) => [x, ...flat(x.inside)]), want = title.trim().toLowerCase()
  const all = flat(await outlineOf(source)).filter((x) => x.at)
  const s = all.find((x) => x.title.trim().toLowerCase() === want) ?? all.find((x) => x.title.toLowerCase().includes(want)) ?? all.find((x) => want.includes(x.title.trim().toLowerCase()) && x.title.trim().length > 2)
  if (!s?.at) return null
  const n = d.pages.findIndex((p) => p.sourceId === source.id && p.index === s.at!.index) + 1
  return n ? { n, down: s.at.down, title: s.title } : null
}
/** Where the words are first (from the page in sight on), on a page and how far down */
async function wordsAt(d: OpenDocument, words: string): Promise<{ n: number; down: number; parts: Parts } | null> {
  const want = words.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!want) return null
  const from = Math.max(0, d.pages.findIndex((p) => p.id === sightNow()?.pageId))
  for (const k of d.pages.keys()) {
    const i = (from + k) % d.pages.length, p = d.pages[i]!
    for (const { sourceId, index } of [p, ...(p.over ? [p.over] : [])]) {
      const source = getSource(sourceId)
      if (!source) continue
      const r = await readText(source, index), at = r.s.indexOf(want)
      if (at >= 0) { const parts = partsOf(r, at, at + want.length); return { n: i + 1, down: Math.max(0, (parts[0]?.top ?? 0) - 0.1), parts } }
    }
  }
  return null
}

// ---- Back: each move a step in the browser's history, its place before it kept with the one it came from
type Place = { doc: string; page: string; down: number; zoom?: number; fit?: Fit }
const KEY = 'pdfcatView'
function placeNow(): Place | null {
  const s = sightNow(), d = s ? store.get().docs.find((x) => x.pages.some((p) => p.id === s.top.pageId)) : null
  return s && d ? { doc: d.id, page: s.top.pageId, down: s.top.down, ...(controls.zoomNow && { zoom: controls.zoomNow(), fit: controls.fitNow?.() }) } : null
}
/** Before a move: where it is now kept with this step of history, and a new step for where it goes */
function remembered() {
  const now = placeNow()
  if (!now) return
  history.replaceState({ ...(history.state ?? {}), [KEY]: now }, '')
  history.pushState({ [KEY]: now, viewMove: true }, '')
}
window.addEventListener('popstate', (e) => {
  const p = (e.state as Record<string, unknown> | null)?.[KEY] as Place | undefined
  if (!p || !store.get().docs.some((d) => d.id === p.doc)) return
  if (!store.get().shown.has(p.doc)) controls.show?.(p.doc)
  if (p.fit && p.fit !== 'free') controls.fit?.(p.fit)
  else if (p.zoom) controls.zoom?.(p.zoom)
  setTimeout(() => controls.reveal?.(p.page, p.down), 50)
})
/** After a move: its own place kept with its step (the place it came to), once it's drawn */
const settled = () => setTimeout(() => { const now = placeNow(); if (now && (history.state as Record<string, unknown> | null)?.viewMove) history.replaceState({ ...history.state, [KEY]: now }, '') }, 900)

function goTo(d: OpenDocument, n: number, down: number, flash?: Parts) {
  remembered()
  if (!store.get().shown.has(d.id)) need('show')(d.id)
  const p = pageOf(d, n)
  setTimeout(() => need('reveal')(p.id, down, flash), store.get().shown.has(d.id) ? 0 : 80)
  settled()
}
const said = (d: OpenDocument, n: number, more = '') => `p. ${n} of "${d.name}" is shown${more}.`

// ---- the tools
const PAGE = { type: 'integer', description: 'A page, from 1' }
const DOC = { type: 'string', description: 'Which open document, by its name (the one in front if none)' }
export function addViewTools(): () => void {
  const offs = [
    addPageView({
      name: 'go_to', about: 'Show a place of a PDF open in pdfcat: a page, a figure or table by its caption ("Figure 3", "Fig. 3", "그림 3", "Table 2", "표 2"), a section by its heading, or the first place some words are. One of page, figure, section, text.',
      params: { type: 'object', properties: { page: PAGE, figure: { type: 'string', description: 'A figure or table: "Figure 3", "Table 2", "그림 3", "표 2"' }, section: { type: 'string', description: "A section's heading" }, text: { type: 'string', description: 'Words in it' }, document: DOC } },
      done: { en: 'Went there', ko: '그곳으로 갔어요' },
      run: async (a) => {
        const d = docNamed(a.document)
        if (a.figure) {
          const at = await captioned(d, String(a.figure))
          if (!at) throw new Error(`No caption "${String(a.figure)}" was found in "${d.name}" (a scan's needs its text recognized first).`)
          goTo(d, at.n, at.down, at.parts)
          return said(d, at.n, `, with ${at.words ? `“${at.words}”` : String(a.figure)}`)
        }
        if (a.section) {
          const at = await sectionOf(d, String(a.section))
          if (!at) throw new Error(`No section "${String(a.section)}" was found in "${d.name}".`)
          goTo(d, at.n, at.down)
          return said(d, at.n, `, at the section “${at.title}”`)
        }
        if (a.text) {
          const at = await wordsAt(d, String(a.text))
          if (!at) throw new Error(`“${String(a.text)}” is not in "${d.name}" (as its text reads).`)
          goTo(d, at.n, at.down, at.parts)
          return said(d, at.n, `, where “${String(a.text)}” is`)
        }
        const n = Number(a.page)
        if (!Number.isInteger(n)) throw new Error('Say where: page, figure, section or text.')
        goTo(d, n, 0)
        return said(d, n)
      },
    }),
    addPageView({
      name: 'zoom', about: 'Zoom the page view of pdfcat: in or out (a step), to fit the width or the whole page, to a percent, or onto a figure or table (shown big).',
      params: { type: 'object', properties: { to: { type: 'string', description: 'in, out, width, page, or a percent like "150"' }, figure: { type: 'string', description: 'A figure or table to zoom onto: "Figure 3", "표 2"' }, document: DOC } },
      done: { en: 'Zoomed', ko: '확대·축소했어요' },
      run: async (a) => {
        const to = String(a.to ?? (a.figure ? '' : 'in')).trim().toLowerCase().replace('%', '')
        remembered()
        if (a.figure) {
          const d = docNamed(a.document), at = await captioned(d, String(a.figure))
          if (!at) throw new Error(`No caption "${String(a.figure)}" was found in "${d.name}".`)
          if (!store.get().shown.has(d.id)) need('show')(d.id)
          need('zoom')(Math.max(150, Math.round(need('zoomNow')() * 1.6)))
          // (once the pages are laid out at the new zoom, and again as they settle)
          for (const ms of [250, 800]) setTimeout(() => need('reveal')(pageOf(d, at.n).id, at.down, at.parts), ms)
          settled()
          return `${String(a.figure)} is shown zoomed in (${Math.max(150, Math.round(need('zoomNow')()))} %), p. ${at.n} of "${d.name}".`
        }
        const now = need('zoomNow')()
        if (to === 'width') need('fit')('width')
        else if (to === 'page' || to === 'height' || to === 'fit') need('fit')('height')
        else if (to === 'in' || to === '+') need('zoom')(Math.min(800, Math.round(now * 1.25)))
        else if (to === 'out' || to === '-') need('zoom')(Math.max(10, Math.round(now / 1.25)))
        else if (Number.isFinite(Number(to)) && Number(to) > 0) need('zoom')(Math.min(800, Math.max(10, Number(to))))
        else throw new Error('to is in, out, width, page, or a percent.')
        settled()
        await new Promise((done) => setTimeout(done, 300))
        return `The page view is at ${Math.round(need('zoomNow')())} %${need('fitNow')() !== 'free' ? ` (fit to the ${need('fitNow')() === 'width' ? 'width' : 'page'})` : ''}.`
      },
    }),
    addPageView({
      name: 'find', about: "Find words in the PDFs shown in pdfcat, as its Find bar does: every place marked, the first gone to; next or previous goes on to another.",
      params: { type: 'object', properties: { text: { type: 'string', description: 'The words (none: go on with what was found)' }, go: { type: 'string', enum: ['next', 'previous'], description: 'On to the next or previous found (next if text is none)' } } },
      done: { en: 'Found', ko: '찾았어요' },
      run: async (a) => {
        remembered()
        if (a.text) {
          need('seek')(String(a.text))
          for (let k = 0; k < 40; k++) { await new Promise((done) => setTimeout(done, 150)); const f = need('found')(); if (!f.looking && k > 3) break }
        } else need('step')(a.go === 'previous' ? -1 : 1)
        await new Promise((done) => setTimeout(done, 300))
        settled()
        const f = need('found')()
        return f.count ? `${f.count} found${f.looking ? ' so far' : ''}; number ${f.at} is shown, marked.` : `Nothing found${a.text ? ` for “${String(a.text)}”` : ''}.`
      },
    }),
    addPageView({
      name: 'select', about: 'Select pages of a PDF open in pdfcat (as clicking them does), for what comes next: "3", "2-5", "1,4", "odd", "even" or "all".',
      params: { type: 'object', properties: { pages: { type: 'string', description: '"3", "2-5", "1,4", "odd", "even" or "all"' }, document: DOC }, required: ['pages'] },
      done: { en: 'Selected', ko: '골랐어요' },
      run: (a) => {
        const d = docNamed(a.document), n = d.pages.length, said = String(a.pages ?? '').trim().toLowerCase()
        const numbers = said === 'all' ? d.pages.map((_, i) => i + 1) : said === 'odd' || said === 'even' ? d.pages.map((_, i) => i + 1).filter((x) => x % 2 === (said === 'odd' ? 1 : 0)) : (parseRanges(said, n) ?? []).flat()
        if (!numbers.length) throw new Error(`pages is like "3", "2-5", "odd" or "all", within its ${n} pages.`)
        if (!store.get().shown.has(d.id)) need('show')(d.id)
        store.dispatch({ type: 'selectThese', ids: new Set(numbers.map((x) => d.pages[x - 1]!.id)) })
        return `${numbers.length} page${numbers.length === 1 ? '' : 's'} of "${d.name}" selected (${said}).`
      },
    }),
    addPageView({
      name: 'show_panel', about: "Show pdfcat's thumbnails (the page grid), the page view, both side by side, or the outline (the document's sections).",
      params: { type: 'object', properties: { panel: { type: 'string', enum: ['thumbnails', 'pages', 'both', 'outline'] } }, required: ['panel'] },
      done: { en: 'Shown', ko: '보여 줬어요' },
      run: (a) => {
        const panel = String(a.panel)
        if (panel === 'outline') { if (!need('outline')()) throw new Error('The outline is shown in the viewer: open the PDF there (it has its sections beside the pages).'); return 'The outline is shown.' }
        need('layout')(panel === 'thumbnails' ? 'workspace' : panel === 'pages' ? 'view' : 'both')
        return panel === 'thumbnails' ? 'The thumbnails are shown.' : panel === 'pages' ? 'The page view is shown.' : 'The thumbnails and the page view are shown side by side.'
      },
    }),
    addPageView({
      name: 'switch_document', about: 'Show another of the PDFs open in pdfcat, by its name, in front.',
      params: { type: 'object', properties: { document: { type: 'string', description: 'Its name' } }, required: ['document'] },
      done: { en: 'Switched to {document}', ko: '{document}(으)로 바꿨어요' },
      run: (a) => {
        const d = docNamed(a.document)
        remembered()
        need('show')(d.id)
        settled()
        return `"${d.name}" is shown (${d.pages.length} pages).`
      },
    }),
  ]
  return () => offs.forEach((off) => off())
}
