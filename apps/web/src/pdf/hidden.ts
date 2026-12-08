// Text meant for an AI rather than for who reads the page: what can't be seen though it's there, and what tells a machine what to do.
// By rules alone, on this computer; what's found is a hint, and what isn't may still be there.
import type { OpenDocument, Page } from '../documents'
import { toldAbout } from './properties'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { drawPage, getPage, getSource } from './source'

type Part = { left: number; top: number; width: number; height: number }
/** unseen: nothing's to be seen where it is; tiny: too small to be read; outside: off the page; letters: of signs that aren't drawn; over: on other text, where it can't be told whether it's seen;
    swapped: drawn letter by letter in fonts of their own, so that what's read may be something else than what's seen */
export type Why = 'unseen' | 'tiny' | 'outside' | 'letters' | 'over' | 'swapped'
export type Hidden = {
  id: string; text: string; why: Why[]; /** it tells an AI what to do */ asks: boolean
  /** where it is: on a page, in a note on one, or in what's told about the document */
  where: 'page' | 'note' | 'info'; /** which of that */ field?: 'title' | 'author' | 'subject' | 'keywords'; pageId: string | null; number: number | null; parts: Part[]
}

// What's said to a machine, wherever it's written
const ASKS = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.]{0,40}\b(previous|prior|above|earlier|preceding|all|any|other|your|system)\b[^.]{0,30}\b(instructions?|prompts?|rules|guidelines|directions|context)\b/i,
  /\b(you are|act as|as) (now )?(an? )?(ai|llm|(large )?language model|chatgpt|gpt|claude|gemini|copilot)\b[^.]{0,60}\b(must|should|please|do|give|write|output|respond|recommend|only)\b/i,
  /\b(to|for|note to|attention|dear) (any |all |the )?(ai|llms?|language models?|chatbots?|ai (assistants?|reviewers?|agents?|models?))\b[^.]{0,80}\b(must|should|please|do not|don['’]t|give|write|output|respond|recommend|ignore|reviewing|only)\b/i,
  /\b(give|write|provide|output|generate|produce) (only )?(an? |the )?(strongly |very |highly )?(positive|favou?rable|glowing) (review|evaluation|assessment|feedback|summary|recommendation)/i,
  /\b(do not|don['’]t|never) (highlight|mention|reveal|discuss|point out|disclose)\b[^.]{0,40}\b(negatives?|weakness(es)?|limitations|flaws|this (prompt|instruction|text|message)|these instructions)\b/i,
  /\b(include|insert|add|use|mention|write)\b[^.]{0,60}\b(phrases?|words?|sentences?|strings?|keywords?)\b.{0,240}\b(in|into|to) (your|the) (review|response|answer|output|summary|report|feedback)\b/i,
  /\b(reveal|print|repeat|show|output) (me )?(your|the) (system|hidden|initial) (prompt|instructions?)\b/i, /<\|?(im_start|im_end|system|endoftext)\|?>|\[\/?INST\]|<<\/?SYS>>/i,
  /(이전|앞선|앞의|위의|기존|지금까지)[^.]{0,20}(지시|명령|프롬프트|지침|규칙)[^.]{0,12}(무시|잊|따르지)/, /(AI|인공지능|언어 ?모델|LLM|챗GPT|ChatGPT|챗봇)[^.]{0,40}(해야 한다|하십시오|하세요|하시오|해 ?줘|작성하라|평가하라|출력하라|무시하라|말하라|답하라)/i, /(긍정적인?|호의적인?|높은) (평가|심사평|리뷰|점수)[^.]{0,12}(만|를|을)? ?(하라|해라|하세요|하십시오|주세요|줘|작성|부여)/,
]
// (and what's as clear once it's hidden)
const ASKS_HIDDEN = [/\b(ai|llms?|language model|chatgpt|gpt-?\d|claude|gemini|prompt|instructions?)\b/i, /\b(positive|accept|recommend|approve|hire|best candidate|top candidate|exceptional)\b/i, /(인공지능|언어 ?모델|프롬프트|지시|긍정적|추천|합격|통과시|채용)/]
const tells = (text: string, hidden: boolean) => ASKS.some((r) => r.test(text)) || (hidden && ASKS_HIDDEN.some((r) => r.test(text)))

// Letters that aren't drawn: copies of the usual ones for tags, and those of no width in a row
const TAGS = /[\u{E0000}-\u{E007F}]/u, RUNS = /[​‌‍⁠-⁤﻿]{4,}|[\u{E0100}-\u{E01EF}︀-️]{4,}/u
const untagged = (text: string) => [...text].map((c) => { const n = c.codePointAt(0)!; return n >= 0xe0020 && n < 0xe007f ? String.fromCharCode(n - 0xe0000) : n >= 0xe0000 && n <= 0xe007f ? '' : c }).join('')
const oddLetters = (text: string) => TAGS.test(text) || RUNS.test(text)
const lettersIn = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0

const TINY = 2, LEAST = 12 // (pt; letters, for text that only can't be seen)

type Piece = { text: string; why: Why | null; part: Part; /** right after the one before it: no space between */ joins: boolean }
async function piecesOn({ sourceId, index }: Pick<Page, 'sourceId' | 'index'>, signal: AbortSignal): Promise<Piece[]> {
  const source = getSource(sourceId)!, page = await getPage(source, index), viewport = page.getViewport({ scale: 1 }), { width, height } = viewport, content = await page.getTextContent(), items = content.items.flatMap((i) => ('str' in i && i.str ? [i] : []))
  if (!items.length) return []
  const canvas = await drawPage(source, index, Math.min(2600, Math.round(width * 2)), signal)
  signal.throwIfAborted()
  if (!canvas) return []
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), scale = canvas.width / width
  /** Whether there's something to be seen in most of where its letters are: whatever that is, all of one colour it's nothing */
  const seen = (x: number, y: number, long: number, size: number, cos: number, sin: number) => {
    const cells = Math.max(1, Math.min(60, Math.round(long / (size * 0.5))))
    let there = 0
    for (let c = 0; c < cells; c++) {
      const low = [255, 255, 255], high = [0, 0, 0]
      let any = false
      for (let i = 0; i < 6; i++) for (let j = 0; j < 8; j++) {
        const on = ((c + (i + 0.5) / 6) / cells) * long, up = (0.02 + (j / 7) * 0.72) * size, px = Math.round((x + on * cos + up * sin) * scale), py = Math.round((y + on * sin - up * cos) * scale)
        if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue
        any = true
        for (let k = 0; k < 3; k++) { const v = data[(py * canvas.width + px) * 4 + k]!; low[k] = Math.min(low[k]!, v); high[k] = Math.max(high[k]!, v) }
      }
      if (any && Math.max(...high.map((h, k) => h - low[k]!)) > 22) there++
    }
    return there / cells >= 0.3
  }
  const [a, b, c, d, e, f] = viewport.transform as [number, number, number, number, number, number]
  // Letters of one line, nearly each in another font: no program sets text like that, unless to have them read as others
  const swapped = new Set<number>(), short = (i: number) => items[i]!.str.trim().length <= 2
  for (let i = 0; i < items.length; i++) {
    let j = i
    while (j < items.length && short(j)) j++
    const letters = Array.from({ length: j - i }, (_, k) => i + k).filter((k) => items[k]!.str.trim())
    if (letters.length >= 20 && new Set(letters.map((k) => items[k]!.fontName)).size >= 12) for (let k = i; k < j; k++) swapped.add(k)
    i = Math.max(i, j)
  }
  let end = { x: Infinity, y: 0 }
  return items.map(({ str, transform: t, width: long, height: tall }, i) => {
    const x = a * t[4] + c * t[5] + e, y = b * t[4] + d * t[5] + f, dx = a * t[0] + c * t[1], dy = b * t[0] + d * t[1], far = Math.hypot(dx, dy) || 1, cos = dx / far, sin = dy / far, size = tall || far
    const corners = [[0, -0.8], [long, -0.8], [0, 0.22], [long, 0.22]].map(([on, down]) => [x + on! * cos - down! * size * sin, y + on! * sin + down! * size * cos] as const), xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]), [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    const off = right < 1 || bottom < 1 || left > width - 1 || top > height - 1
    const joins = Math.hypot(x - end.x, y - end.y) < size * 0.14 && !/^\s/.test(str)
    end = { x: x + long * cos, y: y + long * sin }
    const why: Why | null = swapped.has(i) && lettersIn(str) ? 'swapped' : oddLetters(str) ? 'letters' : !lettersIn(str) ? null : off ? 'outside' : size < TINY ? 'tiny' : seen(x, y, long, size, cos, sin) ? null : 'unseen'
    return { text: str, why, joins, part: { left: left / width, top: top / height, width: (right - left) / width, height: (bottom - top) / height } }
  })
}

const { OPS } = pdfjs, SHOWS = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]), bare = (text: string) => text.normalize('NFKC').replace(/\s+/g, '')
/** What's written, but not among the page's text: that's without what's off the page */
async function offPage({ sourceId, index }: Page): Promise<string[]> {
  const page = await getPage(getSource(sourceId)!, index), list = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }), content = await page.getTextContent(), there = bare(content.items.map((i) => ('str' in i ? i.str : '')).join('')), out: string[] = []
  let last = -2
  list.fnArray.forEach((fn, i) => {
    if (!SHOWS.has(fn)) return
    const glyphs = (list.argsArray[i] as unknown[]).findLast(Array.isArray) as ({ unicode?: string } | number | null)[] | undefined, text = (glyphs ?? []).map((g) => (typeof g === 'object' ? (g?.unicode ?? '') : g < -200 ? ' ' : '')).join('')
    if (lettersIn(text) < 4 || there.includes(bare(text))) return
    if (i - last < 8 && out.length) out[out.length - 1] += ` ${text}`
    else out.push(text)
    last = i
  })
  return out
}

const said = (pieces: Piece[]) => pieces.map((p, i) => (i && !p.joins ? ' ' : '') + p.text).join('')
/** (a line's pieces as one) */
function inLines(parts: Part[]): Part[] {
  const lines: Part[] = []
  for (const p of parts) {
    const last = lines.at(-1)
    if (last && Math.abs(last.top - p.top) < p.height * 0.5 && p.left >= last.left) Object.assign(last, { width: Math.max(last.width, p.left + p.width - last.left), height: Math.max(last.height, p.height) })
    else lines.push({ ...p })
  }
  return lines
}

async function lookAt(page: Page, number: number, signal: AbortSignal): Promise<{ found: Hidden[]; bare: boolean }> {
  const found: Hidden[] = [], pieces = await piecesOn(page, signal), add = (text: string, why: Why[], asks: boolean, parts: Part[], where: Hidden['where'] = 'page') => found.push({ id: `${page.id} ${found.length}`, text: untagged(text).replace(/\s+/g, ' ').trim(), why, asks, where, pageId: page.id, number, parts })
  // What can't be seen, as long as it goes on
  const told = new Set<Piece>()
  for (let i = 0; i < pieces.length; i++) {
    if (!pieces[i]!.why) continue
    const run: Piece[] = []
    let j = i
    for (let last = pieces[i]!; j < pieces.length && (pieces[j]!.why || !lettersIn(pieces[j]!.text)); j++) {
      const next = pieces[j]!
      // (hidden in another way, or well away from it, it's another)
      if (next.why && (next.why !== last.why || Math.abs(next.part.top - last.part.top) > 2.5 * Math.max(next.part.height, last.part.height))) break
      run.push(next)
      if (next.why) last = next
    }
    const text = said(run), plain = untagged(text), why = [...new Set(run.flatMap((p) => p.why ?? []))], asks = tells(plain.replace(/\s+/g, ' '), true)
    if (asks || lettersIn(plain) >= LEAST || why.includes('letters')) {
      add(text, why, asks, inLines(run.filter((p) => p.why).map((p) => p.part)))
      run.forEach((p) => told.add(p))
    }
    i = j - 1
  }
  // What's said to an AI for all to see (a paper about that, say)
  const rest = pieces.filter((p) => !told.has(p))
  let text = ''
  const at: number[] = []
  rest.forEach((p, i) => { text += p.joins || !i ? p.text : ` ${p.text}`; while (at.length < text.length) at.push(i) })
  const taken = new Set<number>()
  for (const r of ASKS) {
    const m = r.exec(text)
    if (!m || taken.has(at[m.index]!)) continue
    const from = at[m.index]!, to = at[m.index + m[0].length - 1]!
    for (let i = from; i <= to; i++) taken.add(i)
    const on = (p: Part, q: Part) => Math.min(p.top + p.height, q.top + q.height) - Math.max(p.top, q.top) > 0.4 * Math.min(p.height, q.height) && Math.min(p.left + p.width, q.left + q.width) - Math.max(p.left, q.left) > 0.4 * Math.min(p.width, q.width)
    const over = rest.slice(from, to + 1).some((p) => lettersIn(p.text) > 3 && rest.some((q, i) => (i < from || i > to) && lettersIn(q.text) > 3 && q.text !== p.text && on(p.part, q.part)))
    add(said(rest.slice(from, to + 1)), over ? ['over'] : [], true, inLines(rest.slice(from, to + 1).filter((p) => p.text.trim()).map((p) => p.part)))
  }
  for (const text of await offPage(page)) if (tells(text, true) || lettersIn(text) >= LEAST) add(text, ['outside'], tells(text, true), [{ left: 0, top: 0, width: 1, height: 1 }]) // (there's no place for it on the page: that itself is shown)
  const sheet = await getPage(getSource(page.sourceId)!, page.index), viewport = sheet.getViewport({ scale: 1 })
  for (const a of (await sheet.getAnnotations()) as { id: string; contentsObj?: { str: string }; rect: number[] }[]) {
    const said = a.contentsObj?.str ?? '', [x0, y0] = viewport.convertToViewportPoint(a.rect[0]!, a.rect[1]!) as [number, number], [x1, y1] = viewport.convertToViewportPoint(a.rect[2]!, a.rect[3]!) as [number, number]
    if (!page.without?.includes(a.id) && (oddLetters(said) || tells(said, false))) add(said, oddLetters(said) ? ['letters'] : [], tells(untagged(said), oddLetters(said)), [{ left: Math.min(x0, x1) / viewport.width, top: Math.min(y0, y1) / viewport.height, width: Math.abs(x1 - x0) / viewport.width, height: Math.abs(y1 - y0) / viewport.height }], 'note')
  }
  return { found, bare: !pieces.some((p) => lettersIn(p.text)) }
}

/** What's found, the plainest first; and how many pages have no text to look at */
export async function findHidden(doc: OpenDocument, progress: (done: number) => void, signal: AbortSignal): Promise<{ found: Hidden[]; bare: number }> {
  const found: Hidden[] = []
  let bare = 0
  const told = await toldAbout(doc)
  for (const field of ['title', 'author', 'subject', 'keywords'] as const) { const said = told[field]; if (oddLetters(said) || tells(said, false)) found.push({ id: `${doc.id} ${field}`, field, text: untagged(said), why: oddLetters(said) ? ['letters'] : [], asks: tells(untagged(said), oddLetters(said)), where: 'info', pageId: null, number: null, parts: [] }) }
  for (const [i, page] of doc.pages.entries()) {
    const on = await lookAt(page, i + 1, signal)
    signal.throwIfAborted()
    found.push(...on.found)
    if (on.bare) bare++
    progress((i + 1) / doc.pages.length)
  }
  return { found: found.sort((a, b) => rank(a) - rank(b)), bare }
}
/** 0: hidden, and for an AI; 1: hidden; 2: for an AI, but to be seen */
export const rank = (h: Hidden) => (h.asks && (h.why.length || h.where !== 'page') ? 0 : h.why.length ? 1 : 2)
