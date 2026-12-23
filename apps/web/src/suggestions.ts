// Suggested highlights (task 109, 7): what askcat proposes to highlight, read out of its answer (a fenced JSON list of {page, text, why},
// asked for; a model may say it otherwise, so it's read leniently: JSON a little wrong, objects one by one, or quoted lines), and each
// found on its page by its words, as Find finds them (pdf/find.ts): exactly, then with only its letters and digits compared, then by its
// first and last words. What isn't found isn't guessed at.
import type { Page } from './documents'
import type { Markup } from './markup'
import { partsOf, readText, type Part, type Read } from './pdf/find'
import { getSource } from './pdf/source'

export type Kind = 'claim' | 'result' | 'limit'
export type Proposal = { page: number | null; text: string; why: string; kind: Kind | null }
export type Placed = Proposal & { id: string; pageId: string; /** where, in parts of the page as it is in its file */ lines: Part[]; turn: number; found: string }

const MOST = 40
const KEYS = {
  page: ['page', 'p', 'pg', 'page_number', 'pagenumber', 'pageno', 'page_no'],
  text: ['text', 'quote', 'passage', 'sentence', 'highlight', 'excerpt', 'span', 'words', 'content'],
  why: ['why', 'reason', 'because', 'rationale', 'explanation', 'note', 'comment', 'description'],
  kind: ['kind', 'type', 'category', 'label', 'role', 'tag'],
}
function field(o: Record<string, unknown>, keys: string[]): unknown {
  for (const [k, v] of Object.entries(o)) if (keys.includes(k.toLowerCase().replace(/[\s-]/g, '_'))) return v
  return undefined
}
const pageOf = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(/\d+/.exec(v)?.[0]) : NaN
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : null
}
export function kindOf(v: unknown): Kind | null {
  const s = String(v ?? '').toLowerCase()
  if (/claim|contribution|thesis|argument|주장|기여/.test(s)) return 'claim'
  if (/result|finding|evidence|outcome|결과|발견/.test(s)) return 'result'
  if (/limit|weak|caveat|threat|한계|제약/.test(s)) return 'limit'
  return null
}
function proposalOf(v: unknown): Proposal | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>, text = field(o, KEYS.text)
  if (typeof text !== 'string' || text.replace(/\s/g, '').length < 4) return null
  const why = field(o, KEYS.why)
  return { page: pageOf(field(o, KEYS.page)), text: unquoted(text), why: typeof why === 'string' ? why.trim() : '', kind: kindOf(field(o, KEYS.kind)) }
}
const unquoted = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, '').trim()

/** JSON, or as near it as a model writes it: curly quotes, trailing commas, keys unquoted, comments */
function parsed(s: string): unknown {
  const tries = [s, s.replace(/\/\/[^\n"]*$/gm, '').replace(/,\s*([}\]])/g, '$1').replace(/([{,]\s*)([A-Za-z_][\w]*)\s*:/g, '$1"$2":').replace(/[“”„]/g, '"')]
  for (const one of tries) {
    try { return JSON.parse(one) } catch { /* (the next) */ }
  }
  return undefined
}
/** The list in what's parsed: itself, or the first list in it ({"highlights": [...]}) */
function listIn(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v
  if (v && typeof v === 'object') for (const x of Object.values(v)) if (Array.isArray(x)) return x
  return null
}

/** What askcat proposed, read out of its answer */
export function proposalsIn(answer: string): Proposal[] {
  const out: Proposal[] = [], add = (p: Proposal | null) => { if (p && out.length < MOST && !out.some((o) => o.text === p.text)) out.push(p) }
  const fenced = [...answer.matchAll(/```[\w-]*[ \t]*\n?([\s\S]*?)(?:```|$)/g)].map((m) => m[1]!)
  const first = answer.indexOf('['), last = answer.lastIndexOf(']')
  for (const s of [...fenced, answer, ...(first >= 0 && last > first ? [answer.slice(first, last + 1)] : [])]) {
    const list = listIn(parsed(s.trim()))
    if (list?.length) { list.forEach((v) => add(proposalOf(v))); if (out.length) return out }
  }
  // (objects one by one: a list cut short, or not quite JSON around them)
  for (const m of answer.matchAll(/\{[^{}]*\}/g)) add(proposalOf(parsed(m[0])))
  if (out.length) return out
  // (lines with a quote in them, and maybe a page: "p. 3: “...” – why")
  for (const line of answer.split('\n')) {
    const q = /[“"«]([^”"»]{8,})[”"»]/.exec(line)
    if (!q) continue
    const page = /(?:\bp(?:age|g)?\.?\s*|\bpage\s+)(\d+)|(\d+)\s*쪽/i.exec(line), rest = line.slice(q.index + q[0].length).replace(/^[\s:–—-]+/, '').trim()
    add({ page: page ? Number(page[1] ?? page[2]) : null, text: unquoted(q[1]!), why: rest, kind: kindOf(line) })
  }
  return out
}

// ---- found on the pages
const lower = (text: string) => [...text].map((c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c }).join('')
const LETTER = /[\p{L}\p{N}]/u
/** Only its letters and digits, and where each was */
function squeezed(s: string) {
  let t = ''
  const at: number[] = []
  for (let i = 0; i < s.length; i++) if (LETTER.test(s[i]!)) { t += s[i]; at.push(i) }
  return { t, at }
}
const plain = (s: string) => lower(s.normalize('NFKC').replace(/\s+/g, ' ').trim())

/** Where the words are in a page's text (from, to), or null */
export function located(r: Read, words: string): [number, number] | null {
  const q = plain(words)
  if (q.length < 4) return null
  const i = r.s.indexOf(q)
  if (i >= 0) return [i, i + q.length]
  const S = squeezed(r.s), Q = squeezed(q).t
  if (Q.length < 4) return null
  const j = S.t.indexOf(Q)
  if (j >= 0) return [S.at[j]!, S.at[j + Q.length - 1]! + 1]
  // (around an ellipsis, or by its first and last words: the model left something out, or changed a word in the middle)
  const pieces = q.split(/\s*(?:\.{3}|…)\s*/).filter((p) => squeezed(p).t.length >= 6), all = q.split(' ')
  const [head, tail] = pieces.length > 1 ? [pieces[0]!, pieces.at(-1)!] : all.length >= 8 ? [all.slice(0, 4).join(' '), all.slice(-4).join(' ')] : [null, null]
  if (!head || !tail) return null
  const h = squeezed(head).t, tl = squeezed(tail).t, a = S.t.indexOf(h)
  if (a < 0 || h.length < 6 || tl.length < 6) return null
  const b = S.t.indexOf(tl, a + h.length)
  if (b < 0 || S.at[b + tl.length - 1]! - S.at[a]! > q.length * 2 + 80) return null
  return [S.at[a]!, S.at[b + tl.length - 1]! + 1]
}

/** Each found on its page (or one near it, or any), as a highlight would mark it; and those that weren't found */
export async function placed(pages: Page[], proposals: Proposal[]): Promise<{ placed: Placed[]; lost: Proposal[] }> {
  const out: Placed[] = [], lost: Proposal[] = []
  for (const p of proposals) {
    const at = p.page ? p.page - 1 : 0, order = [...new Set([at, at - 1, at + 1, ...pages.keys()])].filter((i) => i >= 0 && i < pages.length)
    let done = false
    for (const i of p.page ? order : [...pages.keys()]) {
      const page = pages[i]!
      for (const { sourceId, index } of [page, ...(page.over ? [page.over] : [])]) {
        const source = getSource(sourceId)
        if (!source) continue
        const r = await readText(source, index), where = located(r, p.text)
        if (!where) continue
        const lines = partsOf(r, where[0], where[1]), { left, top, width, height } = page.crop ?? { left: 0, top: 0, width: 1, height: 1 }
        // (cropped off, it isn't there)
        if (!lines.length || !lines.some((b) => b.left + b.width / 2 > left && b.left + b.width / 2 < left + width && b.top + b.height / 2 > top && b.top + b.height / 2 < top + height)) continue
        const piece = r.at.slice(where[0], where[1]).find((x) => x)?.[0], angle = piece === undefined ? 0 : r.pieces[piece]!.angle
        const found = r.exact.slice(where[0], where[1])
        // (the same words proposed twice: once)
        if (!out.some((o) => o.pageId === page.id && o.found === found)) out.push({ ...p, page: i + 1, id: crypto.randomUUID(), pageId: page.id, lines, turn: (((Math.round(angle / 90)) % 4) + 4) % 4, found })
        done = true
        break
      }
      if (done) break
    }
    if (!done) lost.push(p)
  }
  return { placed: out, lost }
}

/** A suggestion kept: a highlight of pdfcat's own on its page (as one made with the Highlight tool) */
export const highlightOf = (p: Placed, style = { color: '#ffd83b', opacity: 0.55 }): Markup => ({ id: crypto.randomUUID(), kind: 'highlight', ...style, time: Date.now(), lines: p.lines, turn: p.turn, text: p.found })

/** The pages' text for askcat to read, as Find reads it, page by page, up to `most` characters: and how many pages that is */
export async function pagesText(pages: Page[], most: number): Promise<{ text: string; pages: number }> {
  let text = '', n = 0
  for (const [i, page] of pages.entries()) {
    const said: string[] = []
    for (const { sourceId, index } of [page, ...(page.over ? [page.over] : [])]) {
      const source = getSource(sourceId)
      if (source) said.push((await readText(source, index)).exact.trim())
    }
    const one = `[Page ${i + 1}]\n${said.filter(Boolean).join('\n')}\n\n`
    if (text.length + one.length > most && n) break
    text += one.slice(0, most - text.length)
    n = i + 1
  }
  return { text, pages: n }
}
