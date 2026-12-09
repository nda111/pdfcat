// Text read in pictures and on pages that have none (see ocr.ts), and laid over them
import type { Page } from '../documents'
import { inTurn } from '../jobs'
import { DOUBT, openReader } from './ocr'
import { pageImage } from './save'
import { getSource, openSource, pagePlace, pageText, type Source } from './source'
import { unreadOn } from './unread'
import type { TextPage } from './unseen-text'
import { write } from './write'

/** The words in images, or in what gives one when its turn comes */
export async function readImages(images: (Blob | (() => Promise<Blob>))[], progress: (done: number) => void, signal: AbortSignal) {
  const reader = openReader(signal)
  try {
    const words = []
    for (const [i, image] of images.entries()) words.push(await reader.read(typeof image === 'function' ? await image() : image, (part) => progress((i + part) / images.length)))
    return words
  } finally {
    reader.close()
  }
}

/** A file with what's read on pages, and which of them lies over which. Null: there's nothing to read on them. `again`: those read before are, once more */
export async function readPages(pages: Page[], again: boolean, progress: (done: number) => void, signal: AbortSignal): Promise<{ source: Source; over: Map<string, { sourceId: string; index: number }>; doubtful: number } | null> {
  const bare: Page[] = [], written = new Set<Page>()
  for (const p of pages) {
    signal.throwIfAborted()
    const unread = again || !p.over ? await unreadOn(getSource(p.sourceId)!, p.index) : null
    if (unread) bare.push(p)
    // (read without the text it has, however little: that would be there twice)
    if (unread === 'pictures' || (unread && (await pageText(getSource(p.sourceId)!, p.index)).some((piece) => piece.text.trim()))) written.add(p)
  }
  if (!bare.length) return null
  const words = await inTurn(() => readImages(bare.map((p) => () => pageImage({ ...p, crop: undefined }, 'image/png', 300, signal, written.has(p) ? 'text' : undefined)), progress, signal), signal)
  // (nothing found on one, an empty page say: nothing's laid over it)
  const found = bare.flatMap((page, i) => (words[i]!.some((w) => w.text.trim()) ? [{ page, words: words[i]! }] : [])), over: TextPage[] = []
  if (!found.length) return null
  for (const { page: p, words } of found) over.push({ ...(await pagePlace(getSource(p.sourceId)!, p.index, p.rotation)), words })
  const source = await openSource(await write({ blobs: [], textPages: over }))
  signal.throwIfAborted()
  return { source, over: new Map(found.map(({ page }, index) => [page.id, { sourceId: source.id, index }])), /** words it isn't sure of */ doubtful: found.reduce((n, f) => n + f.words.filter((w) => (w.sure ?? 1) < DOUBT).length, 0) }
}
