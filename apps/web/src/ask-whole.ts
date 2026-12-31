// What the askcat panel asks about the whole document (pdfcat task 109): the words sent with a quick ask, and the person's own marks
// gathered. The document isn't pasted: askcat is told which file it is, in the person's files, and reads it by pages through pdfcat's
// tools (outline, search, read_page), as much as the question needs; so any model that takes tools can, however long the PDF is.
// Prompts are in English (what models read best); the answer comes in the person's language (AskBox's `lang`).
import type { AskPart } from '@corecat/client'
import { partText } from './Asking'
import type { OpenDocument, Page } from './documents'
import type { Node } from './drive'
import { isOnText, type Box } from './markup'
import { marksInFile, readMarks } from './pdf/marked'
import { outlineOf } from './pdf/outline'
import { getSource } from './pdf/source'

export type Quick = 'summary' | 'method' | 'limits' | 'contributions' | 'sections' | 'marks'
export const QUICK: Quick[] = ['summary', 'method', 'limits', 'contributions', 'sections']

const MARKS_MOST = 90_000 // (characters of marks sent at once: corecat takes 100,000 in all)

/** How the file is to be read: said once, as a chat starts */
export function howToRead(doc: OpenDocument, node: Node, inSight: number | null): AskPart {
  return {
    kind: 'text', label: 'How to read the PDF',
    text: [
      `The PDF open in pdfcat is "${doc.name}" (${doc.pages.length} page${doc.pages.length === 1 ? '' : 's'}); for pdfcat's tools its file is ${node.id} (give that as file; to the person, call it by its name and page numbers, never by the id).`,
      "Its text isn't given here. Read what the question needs through pdfcat's tools with that file: outline (its sections), search (words in it), and read_page (at most 10 pages at a time).",
      'When you say where something is, write the page as "p. 7" or "pp. 3–5" (the PDF\'s own page numbers, from 1), so the person can go there with a click.',
      ...(inSight ? [`The person is looking at p. ${inSight} now.`] : []),
    ].join('\n'),
  }
}

/** The file, as context: only its first page given with it (title, abstract); the rest read by pages through the tools */
export const fileContext = (node: Node, name: string): AskPart => ({ kind: 'file', node: node.id, pages: [1], label: name })

const ASKED: Record<Exclude<Quick, 'sections' | 'marks'>, string> = {
  summary: 'Summarize the whole document: what it is about, its main points and its conclusions, in a few short paragraphs. Go through it by pages (its outline first, then read_page in steps of up to 10 pages): don\'t stop after the first pages. Give the pages of what you say.',
  method: 'Explain the method or approach of this document: what was done and how, step by step, with the pages where each step is described. Find them through the outline and search, and read those pages.',
  limits: 'What are the limitations of the work in this document: those it states itself (look for a limitations or discussion section), and any others you notice? Give the page of each.',
  contributions: 'List the main contributions of this document, each in one or two sentences with its page. Look where it says what it contributes (the introduction, the conclusion), and read those pages.',
}

type Section = { title: string; from: number; to: number }

/** Its sections at the top of its outline, with their pages in it (none: it has no outline) */
export async function sectionsOf(doc: OpenDocument): Promise<Section[]> {
  const places = new Map(doc.pages.map((p, i) => [`${p.sourceId} ${p.index}`, i + 1])), found: { title: string; from: number }[] = []
  for (const id of new Set(doc.pages.map((p) => p.sourceId))) {
    const source = getSource(id)
    if (!source) continue
    for (const s of await outlineOf(source).catch(() => [])) {
      const at = s.at && places.get(`${id} ${s.at.index}`)
      if (at && s.title.trim()) found.push({ title: s.title.replace(/\s+/g, ' ').trim(), from: at })
    }
  }
  found.sort((a, b) => a.from - b.from)
  // (to where the next one starts: it may start partway down that page)
  return found.map((s, i) => ({ ...s, to: found[i + 1] ? Math.max(s.from, found[i + 1]!.from) : doc.pages.length }))
}

/** What's asked for a quick ask (as it's sent; the person sees its label) */
export async function quickPrompt(which: Exclude<Quick, 'marks'>, doc: OpenDocument): Promise<string> {
  if (which !== 'sections') return ASKED[which]
  const sections = (await sectionsOf(doc)).slice(0, 60)
  const head = 'Summarize this document section by section, following its outline: for each section, a heading with its title and its pages, then two or three sentences on what it says. Read each section\'s pages with read_page (up to 10 at a time) before you write about it.'
  if (!sections.length) return `${head}\n\nIt has no outline here: get it with the outline tool, or, if it has none, find its sections from its headings as you read it.`
  return `${head}\n\nIts sections:\n${sections.map((s, i) => `${i + 1}. ${s.title} (${s.from === s.to ? `p. ${s.from}` : `pp. ${s.from}–${s.to}`})`).join('\n')}`
}

export const MARKS_PROMPT = 'Summarize my highlights and notes in this document, given here with their pages: group them by theme, say in a sentence or two what each group is about, and give the pages ("p. 7"). Use only what I marked; keep it short, in Markdown.'

const KIND: Record<string, string> = { highlight: 'highlight', underline: 'underline', strike: 'struck out', note: 'note', text: 'text box' }

/** The words under a mark's lines, where it doesn't say them itself (one its file has, say) */
async function wordsUnder(page: Page, lines: Box[]) {
  const flat = { ...page, rotation: 0, crop: undefined }
  return (await Promise.all(lines.map((l) => partText(flat, l).catch(() => '')))).join(' ').replace(/\s+/g, ' ').trim()
}

/** The person's highlights and notes in it, in its pages' order: its file's own (but those taken away here) and those made here */
export async function gatherMarks(doc: OpenDocument): Promise<{ text: string; count: number }> {
  await Promise.all([...new Set(doc.pages.map((p) => p.sourceId))].map((id) => { const s = getSource(id); return s ? readMarks(s).catch((e) => console.error(e)) : undefined }))
  const lines: string[] = []
  let size = 0
  for (const [i, page] of doc.pages.entries()) {
    for (const m of [...marksInFile(page).filter((m) => !m.annot || !page.without?.includes(m.annot)), ...(page.markups ?? [])]) {
      let said = ''
      if (isOnText(m.kind) && 'lines' in m) {
        // (the words it's on; and what's written with it, if that's something else: a file's highlight has its note there)
        const words = await wordsUnder(page, m.lines), note = m.text.replace(/\s+/g, ' ').trim()
        said = words ? `"${words}"${note && note !== words ? `, with the note: ${note}` : ''}` : note && `"${note}"`
      } else if ((m.kind === 'note' || m.kind === 'text') && 'text' in m) said = m.text.trim()
      if (!said) continue
      const line = `- p. ${i + 1}, ${KIND[m.kind] ?? m.kind}: ${said}`
      if (size + line.length > MARKS_MOST) return { text: lines.join('\n'), count: lines.length }
      lines.push(line)
      size += line.length + 1
    }
  }
  return { text: lines.join('\n'), count: lines.length }
}
