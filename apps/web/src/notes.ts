// Notes beside a PDF (the user's step 5): an answer of askcat's, kept as Markdown in the person's files, in the PDF's own folder, as
// "<the PDF's name, without .pdf>.notes.md" (Paper.pdf: Paper.notes.md). One file for each PDF, each answer kept added at its end, so
// dbcat (or any editor) shows and changes it as the person's own; pdfcat finds it by that name beside the PDF, and shows it.
// Not for a locked PDF: its notes would be beside it unlocked.
import { FilesError, type Node } from '@corecat/client/files'
import { files } from './drive'

export const notesName = (pdf: string) => `${pdf.replace(/\.pdf$/i, '') || 'document'}.notes.md`

/** Its notes file, if there's one beside it (null: none, or its folder can't be looked in) */
export async function notesOf(pdf: Node, name: string): Promise<Node | null> {
  if (!pdf.parent || pdf.locked) return null
  const want = notesName(name)
  try {
    for (let offset = 0; ; offset += 500) {
      const { nodes, total } = await files.list(pdf.parent, { offset, limit: 500 })
      const found = nodes.find((n) => n.kind === 'file' && !n.name_locked && n.name === want && !n.trashed)
      if (found) return found
      if (offset + nodes.length >= total || !nodes.length) return null
    }
  } catch (e) {
    if (e instanceof FilesError && e.status >= 400 && e.status < 500) return null
    throw e
  }
}

/** What's in it now (pdfcat may read it from now on: it's the person's file beside one they opened here) */
export async function readNotes(n: Node): Promise<{ node: Node; text: string }> {
  const node = await files.pick(n.id, 'write')
  return { node, text: await (await files.read(node.id, { version: node.object })).text() }
}

export type Kept = { question: string; answer: string; about: string; when?: Date }

/** One answer as it's written in the file */
export function noteOf({ question, answer, about, when = new Date() }: Kept) {
  const day = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`
  const heading = question.replace(/\s+/g, ' ').trim() || 'askcat'
  return `## ${heading}\n\n*${[about, day, 'askcat'].filter(Boolean).join(' · ')}*\n\n${answer.trim()}\n`
}

/** Kept at the end of its notes (made beside it, if there aren't any yet): the notes file */
export async function keepNote(pdf: Node, name: string, kept: Kept): Promise<Node> {
  if (pdf.locked) throw new Error('locked')
  const note = noteOf(kept)
  for (let tries = 0; ; tries++) {
    const there = await notesOf(pdf, name)
    const before = there ? await readNotes(there) : null
    const text = before ? `${before.text.replace(/\s*$/, '')}\n\n${note}` : `# Notes on ${name}\n\n${note}`
    const blob = new Blob([text], { type: 'text/markdown' })
    try {
      const n = await files.upload(blob, before
        ? { replace: before.node.id, base: before.node.object, type: 'text/markdown' }
        : { parent: pdf.parent!, name: notesName(name), type: 'text/markdown', conflict: 'fail' })
      return before ? n : await files.pick(n.id, 'write')
    } catch (e) {
      // (changed meanwhile, or made meanwhile by another tab: once more, with it as it is now)
      if (tries < 2 && e instanceof FilesError && e.status === 409) continue
      throw e
    }
  }
}
