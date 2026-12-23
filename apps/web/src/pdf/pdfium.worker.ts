// Pages drawn by PDFium (the engine of Chrome's own viewer): its letters are fitted to the screen's pixels (hinted), and so sharp however small they are.
// The files are kept open here, the last ones used.
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

export type PdfiumJob = { id: number } & ({ wasm: string } | { has: string } | { open: string; data: ArrayBuffer } | { draw: string; index: number; width: number; height: number } | { close: string })
const FLAGS = 0x01 | 0x10 // (its annotations too; red first, as a canvas has it)
const MOST = 2 // (each is its file whole, in its memory, which never gets smaller)

let engine: Promise<WrappedPdfiumModule> | undefined, url = ''
const open = new Map<string, { doc: number; data: number }>()
const memory = (m: WrappedPdfiumModule) => new Uint8Array((m.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8.buffer)

async function load() {
  const m = await init({ wasmBinary: await (await fetch(url)).arrayBuffer() })
  m.PDFiumExt_Init()
  return m
}
function close(m: WrappedPdfiumModule, id: string) {
  const it = open.get(id)
  if (!it) return
  m.FPDF_CloseDocument(it.doc)
  m.pdfium.wasmExports.free(it.data)
  open.delete(id)
}

self.onmessage = async ({ data: job }: MessageEvent<PdfiumJob>) => {
  const say = (answer: object, transfer: Transferable[] = []) => self.postMessage({ id: job.id, ...answer }, { transfer })
  try {
    if ('wasm' in job) return void ((url = job.wasm), say({}))
    const m = await (engine ??= load())
    if ('has' in job) return say({ has: open.has(job.has) })
    if ('close' in job) return void (close(m, job.close), say({}))
    if ('open' in job) {
      close(m, job.open)
      const bytes = new Uint8Array(job.data), data = m.pdfium.wasmExports.malloc(bytes.length)
      memory(m).set(bytes, data)
      const doc = m.FPDF_LoadMemDocument(data, bytes.length, '')
      if (!doc) { m.pdfium.wasmExports.free(data); return say({ error: `not opened (${m.FPDF_GetLastError()})` }) }
      open.set(job.open, { doc, data })
      for (const old of [...open.keys()].slice(0, -MOST)) close(m, old)
      return say({})
    }
    const it = open.get(job.draw)
    if (!it) return say({ error: 'not open' })
    // (the last one used is kept longest)
    open.delete(job.draw)
    open.set(job.draw, it)
    const page = m.FPDF_LoadPage(it.doc, job.index)
    if (!page) return say({ error: 'no such page' })
    const { width: w, height: h } = job, bitmap = m.FPDFBitmap_CreateEx(w, h, 4, 0, 0)
    try {
      m.FPDFBitmap_FillRect(bitmap, 0, 0, w, h, 0xffffffff)
      m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, w, h, 0, FLAGS)
      const at = m.FPDFBitmap_GetBuffer(bitmap), stride = m.FPDFBitmap_GetStride(bitmap), heap = memory(m), pixels = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++) pixels.set(heap.subarray(at + y * stride, at + y * stride + w * 4), y * w * 4)
      const drawn = await createImageBitmap(new ImageData(pixels, w, h))
      say({ drawn }, [drawn])
    } finally {
      m.FPDFBitmap_Destroy(bitmap)
      m.FPDF_ClosePage(page)
    }
  } catch (e) {
    say({ error: String(e) })
  }
}
