import { merge, partOf, type OpenDocument, type Page } from '../documents'
import { zip } from '../zip'
import type { Block } from './layout'
import type { Arrangement } from './arrange'
import { drawPage, getSource, pageText, type FileHandle, type TextPiece } from './source'
import { write } from './write'

type FolderHandle = FileSystemDirectoryHandle
type Pickers = { showSaveFilePicker?: (o: object) => Promise<FileHandle>; showDirectoryPicker?: (o: object) => Promise<FolderHandle> }
const pickers = () => window as Pickers

/** Asks where to; undefined if the browser can't ask (then it's downloaded), null if the user changed their mind */
async function ask<T>(asking: Promise<T> | undefined): Promise<T | undefined | null> {
  try {
    return await asking
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

const PDF = { description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }
/** Asks for a file, starting where the document is from (or was last saved), its name filled in */
const askForFile = (doc: OpenDocument | undefined, suggestedName: string, types: object[]) => {
  const startIn = doc && (handles.get(doc.id)?.handle ?? getSource(doc.baseId)?.handle)
  return ask(pickers().showSaveFilePicker?.call(window, { suggestedName, types, ...(startIn ? { startIn } : { id: 'pdfcat' }) }))
}

/** Where each document was saved to, under which name: saved again, it goes there without asking (renamed, it asks) */
const handles = new Map<string, { handle: FileHandle; name: string }>()
export const forgetSave = (docId: string) => handles.delete(docId)

/** A document's name as a file's: ending in .pdf, without what file names can't have */
export const fileName = (name: string) => `${name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')}.pdf`

/** Saves documents: one to a file, several into a folder. `done` is told of each; false if the user changed their mind. */
export async function saveDocuments(docs: OpenDocument[], done: (doc: OpenDocument) => void): Promise<boolean> {
  const known = (doc: OpenDocument) => {
    const before = handles.get(doc.id)
    return before?.name === fileName(doc.name) ? before.handle : undefined
  }
  const asked = docs.filter((d) => !known(d)), first = asked[0]
  // (asked first: the browser allows it only right after the click)
  const file = asked.length === 1 ? await askForFile(first, fileName(first!.name), [PDF]) : undefined
  const startIn = first && getSource(first.baseId)?.handle
  const folder = asked.length > 1 ? await ask(pickers().showDirectoryPicker?.call(window, { mode: 'readwrite', ...(startIn ? { startIn } : { id: 'pdfcat' }) })) : undefined
  if (file === null || folder === null) return false
  for (const doc of docs) {
    const blob = await build(doc)
    const handle = known(doc) ?? file ?? (folder && (await freshFile(folder, fileName(doc.name))))
    if (handle) {
      await putInto(handle, blob)
      handles.set(doc.id, { handle, name: fileName(doc.name) })
    } else download(blob, fileName(doc.name))
    done(doc)
  }
  return true
}

/** A new file in a folder: one already there is never written over, the new one is numbered */
async function freshFile(folder: FolderHandle, name: string) {
  for (let n = 1; ; n++) {
    const tried = n === 1 ? name : name.replace(/\.pdf$/, ` (${n}).pdf`)
    try {
      await folder.getFileHandle(tried)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return folder.getFileHandle(tried, { create: true })
      if (!(e instanceof DOMException && e.name === 'TypeMismatchError')) throw e // (a folder of that name: the next)
    }
  }
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

export type ImageType = 'image/png' | 'image/jpeg'
const PNG = { description: 'PNG', accept: { 'image/png': ['.png'] } }, JPEG = { description: 'JPEG', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }

/** A page as a picture, turned as it is */
export async function pageImage(page: Page, type: ImageType, dpi = 200, signal = new AbortController().signal): Promise<Blob> {
  const source = getSource(page.sourceId)!
  const { width, height } = source.sizes[page.index]!
  const scale = Math.min(dpi / 72, 8192 / Math.max(width, height)) // (canvases have their limits)
  const canvas = await drawPage(source, page.index, width * scale, signal, page.rotation)
  signal.throwIfAborted()
  if (!canvas) throw new Error('the file was closed')
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no image'))), type, 0.92))
}

async function putInto(handle: FileHandle, blob: Blob) {
  const out = await handle.createWritable()
  await out.write(blob)
  await out.close()
}

/** Saves some pages as a file of their own: a PDF, or a single page as a picture too. Its name; null if the user changed their mind. */
export async function savePages(docs: OpenDocument[], picked: ReadonlySet<string>): Promise<string | null> {
  const from = docs.filter((d) => d.pages.some((p) => picked.has(p.id)))
  const parts = from.map((d) => partOf(d, d.pages.flatMap((p, i) => (picked.has(p.id) ? [i + 1] : []))))
  const made = parts.length > 1 ? merge(parts, parts.map((d) => d.name).join(', ')) : parts[0]!
  const single = made.pages.length === 1
  const handle = await askForFile(from[0], fileName(made.name), single ? [PDF, PNG, JPEG] : [PDF])
  if (handle === null) return null
  const ending = handle?.name.split('.').at(-1)!.toLowerCase()
  const type = single && ending === 'png' ? 'image/png' : single && /^jpe?g$/.test(ending ?? '') ? 'image/jpeg' : null
  const blob = type ? await pageImage(made.pages[0]!, type) : await build(made)
  if (handle) await putInto(handle, blob)
  else download(blob, fileName(made.name))
  return handle?.name ?? fileName(made.name)
}

/** The documents, with the pages picked of each */
export type Picked = { doc: OpenDocument; pages: { page: Page; number: number }[] }[]
export type Export = { from: Picked } & ({ as: ImageType; dpi: number } | { as: 'pptx'; editable: boolean } | { as: 'docx' | 'xlsx' | 'markdown' | 'html' | 'text' })

const stem = (doc: OpenDocument) => fileName(doc.name).replace(/\.pdf$/, '')
const FORMATS = {
  pptx: { ending: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', description: 'PowerPoint' },
  docx: { ending: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', description: 'Word' },
  xlsx: { ending: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', description: 'Excel' },
  markdown: { ending: 'md', mime: 'text/markdown', description: 'Markdown' },
  html: { ending: 'html', mime: 'text/html', description: 'HTML' },
  text: { ending: 'txt', mime: 'text/plain', description: 'Text' },
}

const heightOf = ({ sourceId, index, rotation }: Page) => getSource(sourceId)!.sizes[index]![rotation % 180 ? 'width' : 'height']

/** A page's text, with what was read in it by OCR */
export async function textOfPage(page: Page): Promise<TextPiece[]> {
  const own = await pageText(getSource(page.sourceId)!, page.index, page.rotation), over = page.over && getSource(page.over.sourceId)
  return over ? [...own, ...(await pageText(over, page.over!.index, page.rotation))] : own
}

/** Asks where to save what's to be exported (right after the click: the browser allows it only then); null: not at all */
export async function askForExport(what: Export): Promise<{ handle?: FileHandle; name: string } | null> {
  const first = what.from[0]!
  let name: string, types: object[]
  if (what.as === 'image/png' || what.as === 'image/jpeg') {
    const single = what.from.length === 1 && first.pages.length === 1, ending = what.as === 'image/png' ? 'png' : 'jpg'
    name = single ? `${stem(first.doc)}-${String(first.pages[0]!.number).padStart(String(first.doc.pages.length).length, '0')}.${ending}` : `${stem(first.doc)}.zip`
    types = single ? [what.as === 'image/png' ? PNG : JPEG] : [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }]
  } else {
    const { ending, mime, description } = FORMATS[what.as]
    name = `${stem(first.doc)}.${ending}`
    types = [{ description, accept: { [mime]: [`.${ending}`] } }]
  }
  const handle = await askForFile(first.doc, name, types)
  return handle === null ? null : { handle, name: handle?.name ?? name }
}

/** Writes it there, or has it downloaded; `progress` is told how far it is (0 to 1) */
export async function exportAs(what: Export, { handle, name }: { handle?: FileHandle; name: string }, progress: (done: number) => void, signal: AbortSignal) {
  if (what.as === 'image/png' || what.as === 'image/jpeg') return exportImages(what.as, what.dpi, what.from, { handle, name }, progress, signal)
  const pages = what.from.flatMap((f) => f.pages.map((p) => p.page))
  let blob: Blob
  if (what.as === 'pptx') blob = await (await import('./pptx')).toPptx(pages, what.editable, progress, signal)
  else {
    const layout = await import('./layout')
    const read: { pieces: TextPiece[]; height: number }[] = []
    for (const page of pages) {
      signal.throwIfAborted()
      read.push({ pieces: await textOfPage(page), height: heightOf(page) })
      progress(read.length / pages.length)
    }
    const blocks: Block[][] = layout.blocksOf(read)
    if (!blocks.flat().length) throw new NoTextError()
    if (what.as === 'docx' || what.as === 'xlsx') {
      const { toDocx, toXlsx } = await import('./ooxml')
      const { sourceId, index, rotation } = pages[0]!, { width, height } = getSource(sourceId)!.sizes[index]!
      blob = what.as === 'xlsx' ? await toXlsx(read.map((p) => p.pieces)) : await toDocx(blocks, rotation % 180 ? { width: height, height: width } : { width, height })
    } else {
      const text = what.as === 'markdown' ? layout.toMarkdown(blocks) : what.as === 'html' ? layout.toHtml(blocks, name.replace(/\.\w+$/, '')) : layout.toText(blocks)
      blob = new Blob([text], { type: `${FORMATS[what.as].mime};charset=utf-8` })
    }
  }
  signal.throwIfAborted()
  if (handle) await putInto(handle, blob)
  else download(blob, name)
}
/** Nothing is written on these pages that could be taken out: they're images */
export class NoTextError extends Error {}

/** Saves pages as images: one as it is, more in a ZIP file, which is written as they're drawn */
async function exportImages(type: ImageType, dpi: number, from: Picked, { handle, name }: { handle?: FileHandle; name: string }, progress: (done: number) => void, signal: AbortSignal) {
  const ending = type === 'image/png' ? 'png' : 'jpg'
  const taken = new Set<string>()
  const files = from.flatMap(({ doc, pages }) => {
    let first = stem(doc)
    for (let n = 2; taken.has(first); n++) first = `${stem(doc)} (${n})`
    taken.add(first)
    const digits = String(doc.pages.length).length
    return pages.map(({ page, number }) => ({ page, name: `${first}-${String(number).padStart(digits, '0')}.${ending}` }))
  })
  const single = files.length === 1
  const parts: Blob[] = []
  const out = handle && (await handle.createWritable())
  const put = async (part: Blob) => { if (out) await out.write(part); else parts.push(part) }
  try {
    const pack = zip(put)
    for (const [i, file] of files.entries()) {
      signal.throwIfAborted()
      const image = await pageImage(file.page, type, dpi, signal)
      if (single) await put(image)
      else await pack.add(file.name, image)
      progress((i + 1) / files.length)
    }
    if (!single) await pack.end()
    signal.throwIfAborted()
    await out?.close()
  } catch (e) {
    await out?.abort() // (what was there before stays)
    throw e
  }
  if (!out) download(new Blob(parts, { type: single ? type : 'application/zip' }), name)
}

let printing: HTMLIFrameElement | undefined

/** Prints what's put in a frame of its own, out of sight */
async function printFrame(fill: (frame: HTMLIFrameElement) => void, draw?: (page: Document) => Promise<unknown>) {
  if (printing?.src.startsWith('blob:')) URL.revokeObjectURL(printing.src)
  printing?.remove() // (the one before: kept till now, as its dialog may have been open)
  const frame = (printing = document.createElement('iframe'))
  frame.dataset.print = ''
  frame.style.cssText = 'position: fixed; right: 100%; width: 800px; height: 600px; border: 0' // (one not shown at all isn't loaded)
  fill(frame)
  await new Promise((loaded) => {
    frame.onload = loaded
    document.body.append(frame)
  })
  if (draw) await draw(frame.contentDocument!)
  frame.contentWindow!.focus()
  frame.contentWindow!.print()
}

/** Prints documents, one after another as if merged: the PDF itself, through the browser's own viewer, not this page */
export async function print(docs: OpenDocument[]) {
  const blob = await build(docs.length > 1 ? merge(docs, docs.map((d) => d.name).join(', ')) : docs[0]!)
  await printFrame((frame) => { frame.src = URL.createObjectURL(blob) })
}

const PAPER = `@page { margin: 18mm } body { font: 11pt/1.6 system-ui, "Noto Sans KR", sans-serif; color: #222; overflow-wrap: anywhere }
pre, code { font-family: ui-monospace, monospace; font-size: .9em; white-space: pre-wrap } pre { background: #f5f5f5; padding: 1em; border-radius: 6px }
table { border-collapse: collapse } th, td { border: 1px solid #bbb; padding: .3em .6em } blockquote { margin-left: 0; padding-left: 1em; border-left: 3px solid #ccc; color: #555 }
img { max-width: 100% } h1, h2, h3 { line-height: 1.3; break-after: avoid } pre, table, img { break-inside: avoid }`

/**
 * Prints a Markdown, HTML, Word or PowerPoint file, to be saved as a PDF in the browser's dialog (only the browser can lay out such a page, and
 * it gives the result to the user alone). Nothing in it is run, and nothing it refers to elsewhere is fetched.
 */
export async function printFile(file: File) {
  const title = document.createElement('title')
  title.textContent = file.name.replace(/\.\w+$/, '') // (what it's called in the dialog)
  const sealed = (frame: HTMLIFrameElement, html: string) => {
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals') // (no scripts)
    frame.srcdoc = html
  }
  if (/\.(docx|pptx)$/i.test(file.name)) {
    const { drawDocx, drawPptx } = await import('./office')
    return printFrame((frame) => sealed(frame, `<!doctype html><meta charset="utf-8">${title.outerHTML}<body>`), (page) => (/\.pptx$/i.test(file.name) ? drawPptx : drawDocx)(file, page))
  }
  const text = await file.text()
  const html = /\.html?$/i.test(file.name) || file.type === 'text/html'
    ? text : `<!doctype html><meta charset="utf-8">${title.outerHTML}<style>${PAPER}</style>${await (await import('marked')).marked.parse(text)}`
  await printFrame((frame) => sealed(frame, html))
}

async function build(doc: OpenDocument): Promise<Blob> {
  if (doc.pages === doc.original) return getSource(doc.baseId)!.blob // (nothing changed: the file as it was)
  const ids = [...new Set([...doc.pages.map((p) => p.sourceId), ...doc.pages.flatMap((p) => p.over?.sourceId ?? [])])]
  const arrangement: Arrangement = {
    pages: doc.pages.map(({ sourceId, index, rotation, over }) => ({
      source: ids.indexOf(sourceId), index, rotation, over: over && { source: ids.indexOf(over.sourceId), index: over.index },
    })),
    base: Math.max(0, ids.indexOf(doc.baseId)), derived: !doc.original,
    title: doc.mergedFrom ? doc.name.replace(/\.pdf$/i, '') : undefined,
  }
  return write({ blobs: ids.map((id) => getSource(id)!.blob), arrangement })
}
