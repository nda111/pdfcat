// The PDF that goes with a paper handed to bibcat (bibcat's task 53): the document as it was last saved. One that's in the person's files
// (My files, dbcat's) is that file; any other is put there first, where bibcat keeps its PDFs, and bibcat is told which file it is. With no
// server, bibcat's page asks this one for it. One that's locked isn't handed on (what would go is its unlocked copy), nor one never saved.
import { isDirty, type OpenDocument } from './documents'
import { files, hasDrive, nodeAt, putIn, type Node } from './drive'
import { build, fileName } from './pdf/save'
import { getSource } from './pdf/source'
import { docKeys } from './shelf'

export type Pdf = { doc: OpenDocument; name: string; size?: number; state: 'with' | 'last' | 'locked' | 'unsaved' }
/** (`last`: as last saved, changed since) */
export function pdfOf(doc: OpenDocument): Pdf {
  const node = nodeAt(doc.shelf), name = fileName(doc.name), from = new Set([doc.baseId, ...(doc.saved ?? []).flatMap((p) => [p.sourceId, ...(p.over ? [p.over.sourceId] : [])])])
  const locked = !!node?.locked || (!!doc.shelf && docKeys.has(doc.shelf)) || [...from].some((id) => getSource(id)?.lock)
  const size = doc.savedSize ?? (doc.saved && doc.saved === doc.original && !doc.savedInfo ? getSource(doc.baseId)?.blob.size : undefined)
  return { doc, name, size, state: locked ? 'locked' : doc.missing || !doc.saved ? 'unsaved' : isDirty(doc) ? 'last' : 'with' }
}
export const goes = (pdf: Pdf | undefined): pdf is Pdf & { state: 'with' | 'last' } => pdf?.state === 'with' || pdf?.state === 'last'

/** Its bytes, as last saved */
export const savedFile = ({ doc }: Pdf) => build({ ...doc, pages: doc.saved!, info: doc.savedInfo })

/** Where bibcat keeps its PDFs, made as far as it isn't there (as its own sync.ts has it) */
async function bibcatsFolder() {
  let at = (await files.spaces()).find((s) => s.space === 'files')!.root.id
  for (const name of ['AppData', 'bibcat', 'PDFs']) {
    const there = (await files.list(at, { limit: 2000 })).nodes.find((n) => n.kind === 'folder' && !n.name_locked && n.name.toLowerCase() === name.toLowerCase())
    at = (there ?? await files.mkdir(name, { parent: at })).id
  }
  return at
}

export type FileTold = { work: number; node: string; hash: string; name: string; size: number }
/** Told of a document that is one of the person's files from now on (App.tsx: saved there, and shown as there) */
let onFile: (doc: OpenDocument, node: Node) => void = () => {}
export const whenInMyFiles = (fn: typeof onFile) => { onFile = fn; return () => { onFile = () => {} } }
/** Which of the person's files it is, put there if it's none yet; `link`: the document is that file from then on, if it wasn't. Throws: it
 *  can't be (no room, not reached) */
export async function inMyFiles(pdf: Pdf, work: number): Promise<{ file: FileTold; link?: () => void }> {
  const told = (n: Node, fresh = true) => ({ file: { work, node: n.id, hash: n.sha256!, name: n.name, size: n.size ?? 0 }, ...(fresh && { link: () => onFile(doc, n) }) })
  const { doc, name } = pdf, mine = nodeAt(doc.shelf)
  if (!(await hasDrive())) throw new Error('no files on this server')
  // (as it is there now; in the trash or gone, it's put there again)
  const now = mine && await files.get(mine.id).catch(() => null)
  if (now && !now.in_trash && !now.locked && now.sha256) return told(now, false)
  const blob = await savedFile(pdf), hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (x) => x.toString(16).padStart(2, '0')).join('')
  const same = (n: Node) => n.kind === 'file' && !n.locked && n.sha256 === hash
  // (there already, by this name anywhere, or among bibcat's: not put there twice)
  const called = (await files.find(name, { type: 'application/pdf' }).catch(() => [])).find(same)
  // (one that's there: pdfcat may save to it from now on)
  const mayWrite = (n: Node) => files.pick(n.id, 'write')
  if (called) return told(await mayWrite(called))
  const parent = await bibcatsFolder(), kept = (await files.list(parent, { limit: 2000 })).nodes.find(same)
  return told(kept ? await mayWrite(kept) : await putIn({ parent }, blob, name, { under: doc.id }))
}
