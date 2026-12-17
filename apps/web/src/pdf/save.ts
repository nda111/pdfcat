import { NO_EXTENSIONS } from '../compact'
import { toShown } from '../crop'
import { isWrittenOn, writtenOn, type Extra } from '../marks'
import { merge, newDocument, partOf, type OpenDocument, type Page } from '../documents'
import { zip } from '../zip'
import { encode } from './encode'
import type { Block } from './layout'
import type { Arrangement } from './arrange'
import { t } from '../i18n'
import { FRAMED } from '../windows'
import type { Lock, Signing } from './protect'
import { closeSource, drawPage, getSource, openSource, pageText, type FileHandle, type TextPiece } from './source'
import type { Flattened } from './flatten'
import { flattened, quietly, write } from './write'

type FolderHandle = FileSystemDirectoryHandle
type Pickers = { showSaveFilePicker?: (o: object) => Promise<FileHandle>; showDirectoryPicker?: (o: object) => Promise<FolderHandle> }
// (not on a phone or a tablet: there the file the picker makes may be left empty, as writing into it fails. Downloaded instead)
const pickers = (): Pickers => (FRAMED || NO_EXTENSIONS ? {} : (window as Pickers))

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
export const askForFile = (doc: Pick<OpenDocument, 'id' | 'baseId'> | undefined, suggestedName: string, types: object[]) => {
  const startIn = doc && (handles.get(doc.id)?.handle ?? getSource(doc.baseId)?.handle)
  return ask(pickers().showSaveFilePicker?.call(window, { suggestedName, types, ...(startIn ? { startIn } : { id: 'pdfcat' }) }))
}

/** Where each document was saved to, under which name: saved again, it goes there without asking (renamed, it asks) */
const handles = new Map<string, { handle: FileHandle; name: string }>()

/** Whether it has a file on this computer that it's saved to, so Save goes there at once */
export const hasFile = (doc: OpenDocument) => handles.get(doc.id)?.name === fileName(doc.name)

/** A document's name as a file's: ending in .pdf, without what file names can't have */
export const fileName = (name: string) => `${name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')}.pdf`

/** Saves documents: one to a file, several into a folder. `done` is told of each; false if the user changed their mind. */
export async function saveDocuments(docs: OpenDocument[], done: (doc: OpenDocument, size: number) => void, /** (Download: asked where, though it's been saved somewhere) */ anew = false): Promise<boolean> {
  const known = (doc: OpenDocument) => (!anew && hasFile(doc) ? handles.get(doc.id)!.handle : undefined)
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
    done(doc, blob.size)
  }
  return true
}

/** Asks where files that are yet to be made go: one, or a folder for several (where the browser can't ask, one is downloaded, several in a ZIP file). Null: nowhere */
export async function askForPlace(doc: OpenDocument | /** one that isn't open: what it's called */ string, name: string, one: boolean): Promise<{ put: (files: { name: string; blob: Blob }[]) => Promise<void> } | null> {
  const open = typeof doc === 'string' ? undefined : doc, startIn = open && getSource(open.baseId)?.handle, suggested = fileName(`${open ? stem(open) : fileName(String(doc)).replace(/\.pdf$/, '')} (${name})`), file = one ? await askForFile(open, suggested, [PDF]) : undefined
  const folder = one ? undefined : await ask(pickers().showDirectoryPicker?.call(window, { mode: 'readwrite', ...(startIn ? { startIn } : { id: 'pdfcat' }) }))
  if (file === null || folder === null) return null
  return {
    put: async (files) => {
      if (folder) for (const f of files) await putInto(await freshFile(folder, f.name), f.blob)
      else if (file) await putInto(file, files[0]!.blob)
      else if (one || files.length === 1) download(files[0]!.blob, one ? suggested : files[0]!.name)
      else {
        const parts: Blob[] = [], pack = zip(async (part) => { parts.push(part) })
        for (const f of files) await pack.add(f.name, f.blob)
        await pack.end()
        download(new Blob(parts, { type: 'application/zip' }), `${fileName(name).replace(/\.pdf$/, '')}.zip`)
      }
    },
  }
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

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  follow(url, name)
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
/** A link to it clicked (in the page: some browsers follow only those) */
function follow(href: string, name: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
}

export type ImageType = 'image/png' | 'image/jpeg'
const PNG = { description: 'PNG', accept: { 'image/png': ['.png'] } }, JPEG = { description: 'JPEG', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }

/** A page as a picture, turned and cropped as it is, with what's written on it; `all`: its document's pages, which tell its number */
export async function pictureOf(page: Page, all: Page[], type: ImageType, dpi?: number, signal?: AbortSignal): Promise<Blob> {
  if (!isWrittenOn(page)) return pageImage(page, type, dpi, signal)
  const source = await openSource(await build({ ...asOne, pages: [page] }, { all: [all] }))
  try {
    return await pageImage(newDocument('', source.id, 1).pages[0]!, type, dpi, signal)
  } finally {
    closeSource(source.id)
  }
}

/** The page's own drawing as a picture, without that */
export async function pageImage(page: Page, type: ImageType, dpi = 200, signal = new AbortController().signal, without?: 'text'): Promise<Blob> {
  const source = getSource(page.sourceId)!
  const { width, height } = source.sizes[page.index]!
  const scale = Math.min(dpi / 72, 8192 / Math.max(width, height)) // (canvases have their limits)
  let canvas = await drawPage(source, page.index, width * scale, signal, page.rotation, without)
  signal.throwIfAborted()
  if (!canvas) throw new Error('the file was closed')
  if (page.crop) {
    const all = canvas, { left, top, width: w, height: h } = toShown(page.crop, page.rotation)
    canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * all.width))
    canvas.height = Math.max(1, Math.round(h * all.height))
    canvas.getContext('2d')!.drawImage(all, -Math.round(left * all.width), -Math.round(top * all.height))
  }
  const image = canvas
  return encode(image, type, 0.92)
}

export async function putInto(handle: FileHandle, blob: Blob) {
  const out = await handle.createWritable()
  await out.write(blob)
  await out.close()
}

/** Some pages of documents, as one */
function together(from: OpenDocument[], picked: ReadonlySet<string>) {
  const parts = from.map((d) => partOf(d, d.pages.flatMap((p, i) => (picked.has(p.id) ? [i + 1] : []))))
  return parts.length > 1 ? merge(parts, parts.map((d) => d.name).join(', ')) : parts[0]!
}

/** Saves what was made of a document beside it, its name with `what` after it. That name; null if the user changed their mind. */
export async function saveCopy(doc: OpenDocument, blob: Blob, what: string): Promise<string | null> {
  const name = `${stem(doc)} (${what}).pdf`, handle = await askForFile(doc, name, [PDF])
  if (handle === null) return null
  if (handle) await putInto(handle, blob)
  else download(blob, name)
  return handle?.name ?? name
}

/** A document with its fields and marks drawn into its pages, and how many there were */
export async function flat(file: Blob): Promise<{ blob: Blob; flat: Flattened }> {
  const first = await flattened(file)
  if (!Object.keys(first.flat.bare).length) return first
  // (what's entered in some of them is drawn by who shows the file, not by the file: that's done here first, as if it were entered now)
  const source = await openSource(file)
  try {
    const doc = newDocument('', source.id, source.sizes.length), filled = await build({ ...doc, pages: doc.pages.map((p, i) => (i ? p : { ...p, fields: first.flat.bare })) })
    return await flattened(filled)
  } finally { closeSource(source.id) }
}

/** Saves some pages as a file of their own: a PDF, or a single page as a picture too. Its name; null if the user changed their mind. */
export async function savePages(docs: OpenDocument[], picked: ReadonlySet<string>): Promise<string | null> {
  const from = docs.filter((d) => d.pages.some((p) => picked.has(p.id)))
  const made = together(from, picked)
  const single = made.pages.length === 1
  const handle = await askForFile(from[0], fileName(made.name), single ? [PDF, PNG, JPEG] : [PDF])
  if (handle === null) return null
  const ending = handle?.name.split('.').at(-1)!.toLowerCase()
  const type = single && ending === 'png' ? 'image/png' : single && /^jpe?g$/.test(ending ?? '') ? 'image/jpeg' : null
  const blob = type ? await pictureOf(made.pages[0]!, made.pages, type) : await build(made)
  if (handle) await putInto(handle, blob)
  else download(blob, fileName(made.name))
  return handle?.name ?? fileName(made.name)
}

/** The documents, with the pages picked of each */
export type Picked = { doc: OpenDocument; pages: { page: Page; number: number }[] }[]
type TextExport = Extract<Export, { as: 'pptx' | keyof typeof FORMATS }>
export type Export = { from: Picked } & ({ as: ImageType; dpi: number } | { as: 'pptx'; editable: boolean; /** tables are tables, not pictures of them */ tables: boolean } | { as: 'docx'; tables: boolean } | { as: 'xlsx' | 'markdown' | 'html' | 'text' } | { as: 'pdfa' })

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

/** All that's written on pages, as plain text */
export async function plainText(pages: Page[]): Promise<string> {
  const layout = await import('./layout'), read: { pieces: TextPiece[]; height: number }[] = []
  for (const page of pages) read.push({ pieces: await textOfPage(page), height: heightOf(page) })
  return layout.toText(layout.blocksOf(read))
}

/** Asks where to save what's to be exported (right after the click: the browser allows it only then); null: not at all */
export async function askForExport(what: Export): Promise<{ handle?: FileHandle; name: string } | null> {
  const first = what.from[0]!
  let name: string, types: object[]
  if (what.as === 'image/png' || what.as === 'image/jpeg') {
    const single = what.from.length === 1 && first.pages.length === 1, ending = what.as === 'image/png' ? 'png' : 'jpg'
    name = single ? `${stem(first.doc)}-${String(first.pages[0]!.number).padStart(String(first.doc.pages.length).length, '0')}.${ending}` : `${stem(first.doc)}.zip`
    types = single ? [what.as === 'image/png' ? PNG : JPEG] : [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }]
  } else if (what.as === 'pdfa') {
    name = `${stem(first.doc)} (PDF-A).pdf`
    types = [PDF]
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
  if (what.as === 'pdfa') {
    const whole = what.from.length === 1 && what.from[0]!.pages.length === what.from[0]!.doc.pages.length
    const file = await build(whole ? what.from[0]!.doc : together(what.from.map((f) => f.doc), new Set(what.from.flatMap((f) => f.pages.map((p) => p.page.id)))))
    const blob = await (await import('./ghost')).toArchive(file, progress, signal)
    return handle ? putInto(handle, blob) : download(blob, name)
  }
  const given = what.from.flatMap((f) => f.pages.map((p) => p.page))
  // (those cropped or written on are taken from a file where they are so: everything on them is then where it's seen)
  const cropped = given.some((p) => p.crop || isWrittenOn(p)) ? await openSource(await build({ ...asOne, pages: given }, { all: what.from.map((f) => f.doc.pages) })) : null
  try {
    await exportPages(what as TextExport, cropped ? newDocument(name, cropped.id, given.length).pages : given, { handle, name }, progress, signal)
  } finally {
    if (cropped) closeSource(cropped.id)
  }
}

async function exportPages(what: TextExport, pages: Page[], { handle, name }: { handle?: FileHandle; name: string }, progress: (done: number) => void, signal: AbortSignal) {
  let blob: Blob
  if (what.as === 'docx') blob = await (await import('./docx')).toDocx(pages, what.tables, progress, signal, () => new NoTextError())
  else if (what.as === 'pptx') blob = await (await import('./pptx')).toPptx(pages, what.editable, what.tables, progress, signal)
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
    if (what.as === 'xlsx') blob = await (await import('./ooxml')).toXlsx(read.map((p) => p.pieces))
    else {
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
    return pages.map(({ page, number }) => ({ page, all: doc.pages, name: `${first}-${String(number).padStart(digits, '0')}.${ending}` }))
  })
  const single = files.length === 1
  const parts: Blob[] = []
  const out = handle && (await handle.createWritable())
  const put = async (part: Blob) => { if (out) await out.write(part); else parts.push(part) }
  try {
    const pack = zip(put)
    for (const [i, file] of files.entries()) {
      signal.throwIfAborted()
      const image = await pictureOf(file.page, file.all, type, dpi, signal)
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

/** Prints documents, one after another as if merged: the PDF itself, through the browser's own viewer, not this page */
export async function print(docs: OpenDocument[]) {
  // (each with its own page numbers)
  const blob = await quietly(await (docs.length > 1 ? build({ ...asOne, pages: docs.flatMap((d) => d.pages), mergedFrom: [], name: docs.map((d) => d.name).join(', ') }, { all: docs.map((d) => d.pages) }) : build(docs[0]!)))
  if (printing) URL.revokeObjectURL(printing.src)
  printing?.remove() // (the one before: kept till now, as its dialog may have been open)
  const frame = (printing = document.createElement('iframe'))
  frame.dataset.print = ''
  frame.style.cssText = 'position: fixed; right: 100%; width: 800px; height: 600px; border: 0' // (one not shown at all isn't loaded)
  frame.src = URL.createObjectURL(blob)
  await new Promise((loaded) => {
    frame.onload = loaded
    document.body.append(frame)
  })
  frame.contentWindow!.focus()
  frame.contentWindow!.print()
}

/** Saves a copy of a document, as it is now, with a lock, a signature or both; false if the user changed their mind */
export async function saveProtected(doc: OpenDocument, lock: Lock | null, signing: Signing | null): Promise<string | false> {
  const name = `${fileName(doc.name).replace(/\.pdf$/, '')} (${[lock && t('lockedName'), signing && t('signedName')].filter(Boolean).join(', ')}).pdf`
  // (made first when there's a certificate, whose password may be wrong: the place is asked for then)
  const make = async () => write({ blobs: [await build(doc)], protect: { lock, signing }, cover: lock?.algorithm === 'ML-KEM' ? await coverPage() : null }), early = signing ? await make() : null
  const handle = await askForFile(doc, name, [PDF])
  if (handle === null) return false
  const blob = early ?? (await make())
  if (handle) await putInto(handle, blob)
  else download(blob, name)
  return handle?.name ?? name
}
/** What's seen of a document other programs can't open: what to open it with, in both languages */
async function coverPage(): Promise<Blob> {
  const canvas = new OffscreenCanvas(1190, 1684), pen = canvas.getContext('2d')!, font = getComputedStyle(document.body).fontFamily
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 1190, 1684)
  pen.textAlign = 'center'
  ;[['pdfcat', 64, '#d31510', 700], ['이 문서는 ML-KEM으로 잠겨 있습니다.', 38, '#24211e', 600], ['pdfcat.ghyeok.com에서 열고 암호를 입력하세요.', 30, '#6b645d', 400], ['This document is locked with ML-KEM.', 38, '#24211e', 600], ['Open it at pdfcat.ghyeok.com and enter its password.', 30, '#6b645d', 400]].forEach(([text, size, color, weight], i) => {
    pen.font = `${weight} ${size}px ${font}`
    pen.fillStyle = String(color)
    pen.fillText(String(text), 595, [560, 700, 758, 880, 938][i]!)
  })
  return canvas.convertToBlob({ type: 'image/png' })
}

/** For some pages by themselves */
const asOne = { baseId: '', original: null, mergedFrom: null, name: '' }

/** (`all`: the pages of the documents its pages are from, where they're numbered, if not its own; `extras`: what's written on each besides) */
export async function build(doc: Pick<OpenDocument, 'pages' | 'original' | 'baseId' | 'mergedFrom' | 'name' | 'info'>, { all = [], extras }: { all?: Page[][]; extras?: Extra[] } = {}): Promise<Blob> {
  if (doc.pages === doc.original && !doc.info) return getSource(doc.baseId)!.blob // (nothing changed: the file as it was)
  const ids = [...new Set([...doc.pages.map((p) => p.sourceId), ...doc.pages.flatMap((p) => p.over?.sourceId ?? [])])]
  const arrangement: Arrangement = {
    pages: doc.pages.map(({ sourceId, index, rotation, crop, markups, without, fields, over }, i) => ({
      margin: extras?.[i]?.margin, source: ids.indexOf(sourceId), index, rotation, crop, markups, without, fields, over: over && { source: ids.indexOf(over.sourceId), index: over.index },
    })),
    // (of a file with pages straightened, what there is is a copy)
    base: Math.max(0, ids.indexOf(ids.includes(doc.baseId) ? doc.baseId : doc.pages.find((p) => p.fixed?.from === doc.baseId)?.sourceId ?? '')), derived: !doc.original,
    written: await writtenOn(doc, all.length ? all : [doc.pages], extras),
    title: doc.mergedFrom ? doc.name.replace(/\.pdf$/i, '') : undefined, info: doc.info,
  }
  return write({ blobs: ids.map((id) => getSource(id)!.blob), arrangement })
}
