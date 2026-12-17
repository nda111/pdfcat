// A paper's title: which of what's told of it in its file is one, and, where none is, which of what's written on its first page looks like
// it. The second is a guess, and is said to be one wherever it goes.
import type { TextPiece } from '../pdf/source'

/** What a program, or a template, left as the title: a file's name, a number, "untitled" */
const MADE = /^(?:(?:microsoft\s+)?(?:word|powerpoint)\s+-\s|untitled\b|제목\s*없음|(?:새|이름\s*없는)\s*문서|(?:new\s+)?(?:document|presentation|microsoft\s+word\s+document)\s*\d*$|(?:title|paper|main|manuscript|article|draft|template|output|print|layout|slide)\s*\d*$|.*\.(?:docx?|pptx?|tex|pdf|dvi|e?ps|rtf|odt|hwpx?|indd|qxd)$|(?:pii|doi|arxiv)\s*:|10\.\d{4,9}\/|https?:|.*\(use style: paper title\)|\S+\s+\d+\.\.\d+$|[^\s\p{L}]*$|[\w.-]*\d{4,}[\w.-]*$)/iu
/** Beside a paper's title, or over it, and not it: what's stamped on it, where it was published, the journal's name, a heading */
const BESIDE = /^(?:arxiv\s*:|(?:published|accepted|presented|submitted|to\s+appear)\s+(?:as|at|in|to|by|for|on)\b|under\s+review\b|(?:proceedings\s+of|journal\s+of|ieee\s+transactions\s+on|contents\s+lists\s+available|downloaded\s+from|vol(?:ume|\.)?\s*\d)|(?:doi\s*:|https?:|www\.)|(?:(?:original|research|review|short)\s+)?(?:articles?|papers?|letters?|reviews?|research|reports?|communications?|contributions?)$|(?:open\s+access|check\s+for\s+updates|preprint|technical\s+report|abstract|contents|table\s+of\s+contents|introduction|references|초록|요약|목차|서론|nature|science|cell|the\s+lancet|pnas|plos\s+one)$)/i

const plain = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The title the file tells of itself, if that's one. However short: "BERT" is one, "main" isn't. `page`: what's on its first page, where
 *  a title of one word has to be as well (if there's any text) */
export function toldTitle(told: string, page: string) {
  const title = told.replace(/\s+/g, ' ').trim()
  if (!title || MADE.test(title)) return ''
  return /\s/.test(title) || !plain(page) || plain(page).includes(plain(title)) ? title : ''
}

type Line = { text: string; x: number; right: number; y: number; size: number }
/** The lines of what's written level, each as big as its biggest letters (small capitals are smaller than the capitals beside them) */
function linesOf(pieces: TextPiece[]) {
  const lines: Line[] = []
  let space = false
  for (const p of pieces) {
    const line = lines.at(-1), text = p.text.replace(/\s+/g, ' ')
    if (!text.trim()) { space ||= !!text; continue }
    const size = Math.max(line?.size ?? 0, p.size), gap = line ? p.x - line.right : 0
    if (line && Math.abs(p.y - line.y) < size * 0.3 && Math.min(line.size, p.size) > size * 0.6 && gap > -size && gap < size * 3) {
      line.text += (space || gap > size * 0.2 ? ' ' : '') + text
      line.right = Math.max(line.right, p.x + p.width)
      line.size = size
    } else lines.push({ text, x: p.x, right: p.x + p.width, y: p.y, size: p.size })
    space = false
  }
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
}

/** What's written biggest on a first page, and could be a title; '': nothing there could */
export function biggestOn(pieces: TextPiece[]) {
  // (level: as most of the page is, which may have been scanned or set sideways. What's stamped up the margin isn't)
  const turns = new Map<number, number>(), turn = (p: TextPiece) => ((Math.round(p.angle / 5) * 5) % 360 + 360) % 360
  for (const p of pieces) turns.set(turn(p), (turns.get(turn(p)) ?? 0) + p.text.trim().length)
  const level = [...turns].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (level === undefined) return ''
  const a = (level * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  const lines = linesOf(pieces.filter((p) => turn(p) === level).map((p) => ({ ...p, x: p.x * cos + p.y * sin, y: p.y * cos - p.x * sin })))
  // (one over the other, as big: one piece of writing)
  const blocks: Line[] = []
  let last: Line | null = null
  for (const line of lines) {
    const block = blocks.at(-1)
    if (block && last && Math.abs(line.size - last.size) < last.size * 0.08 && line.y > last.y && line.y - last.y < line.size * 2 && line.x < block.right && line.right > block.x && !BESIDE.test(line.text) && !BESIDE.test(last.text)) {
      block.text = /\p{L}-$/u.test(block.text) && /^\p{Ll}/u.test(line.text) ? block.text.slice(0, -1) + line.text : `${block.text} ${line.text}`
      block.x = Math.min(block.x, line.x)
      block.right = Math.max(block.right, line.right)
    } else blocks.push({ ...line })
    last = line
  }
  // (a letter set big at a paragraph's start is none, nor is a page written all in one size)
  const could = blocks.map((b) => ({ ...b, text: b.text.replace(/[\s*∗⋆†‡§¶]+$/u, '') })).filter((b) => (b.text.match(/\p{L}/gu)?.length ?? 0) > 2 && b.text.length <= 300 && !BESIDE.test(b.text) && !MADE.test(b.text))
  const most = Math.max(...could.map((b) => b.size))
  return could.find((b) => b.size > most * 0.96)?.text ?? ''
}
