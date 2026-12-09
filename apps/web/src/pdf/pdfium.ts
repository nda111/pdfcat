// What's shown of pages is drawn by PDFium, in a worker (see pdfium.worker.ts); what can't be, by pdf.js, as everything else
import wasm from '@embedpdf/pdfium/pdfium.wasm?url'
import type { PdfiumJob } from './pdfium.worker'
import type { Source } from './source'

type Answer = { id: number; error?: string; has?: boolean; drawn?: ImageBitmap }
let worker: Worker | undefined, last = 0
const asked = new Map<number, (a: Answer) => void>(), refused = new Set<string>()
function ask(job: PdfiumJob extends infer J ? (J extends PdfiumJob ? Omit<J, 'id'> : never) : never, transfer: Transferable[] = []): Promise<Answer> {
  if (!worker) {
    worker = new Worker(new URL('./pdfium.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Answer>) => { asked.get(data.id)?.(data); asked.delete(data.id) }
    worker.onerror = () => { for (const tell of asked.values()) tell({ id: 0, error: 'the worker failed' }); asked.clear(); worker = undefined }
    worker.postMessage({ id: 0, wasm: new URL(wasm, document.baseURI).href } satisfies PdfiumJob)
  }
  const id = ++last
  return new Promise((resolve) => { asked.set(id, resolve); worker!.postMessage({ ...job, id }, transfer) })
}

/** A page drawn that big (px); null: PDFium can't, and pdf.js is to */
export async function pdfiumDraw(source: Source, index: number, width: number, height: number): Promise<ImageBitmap | null> {
  if (refused.has(source.id)) return null
  if (!(await ask({ has: source.id })).has) {
    const opened = await ask({ open: source.id, data: await source.blob.arrayBuffer() })
    if (opened.error) { refused.add(source.id); console.warn('PDFium:', opened.error); return null }
  }
  const { drawn, error } = await ask({ draw: source.id, index, width, height })
  if (error) console.warn('PDFium:', error)
  return drawn ?? null
}
/** (closed: let go of there too) */
export const pdfiumForget = (id: string) => { refused.delete(id); if (worker) void ask({ close: id }) }
