import type { Edges, Tone } from './flatten'
import type { Look } from './look'
import type { ScanJob } from './scan.worker'

async function inWorker<T>(job: ScanJob, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<T>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onmessage = ({ data }: MessageEvent<T & { error?: string }>) => (data.error ? reject(new Error(data.error)) : resolve(data))
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage(job)
    })
  } finally {
    worker.terminate()
  }
}
/** What a scanned page needs (see look.ts) */
export const lookedAt = async (page: HTMLCanvasElement, signal?: AbortSignal) => (await inWorker<{ look: Look }>({ look: await createImageBitmap(page) }, signal)).look
/** Where the sheet in a photo is; all of it, if there's none to be told */
export const sheetIn = async (file: Blob, signal?: AbortSignal) => (await inWorker<{ edges: Edges }>({ file, find: true }, signal)).edges
/** A photo of a sheet as if it had been scanned (see flatten.ts) */
export const scanned = async (file: Blob, edges: Edges | null, tone: Tone, most: number, signal?: AbortSignal) => (await inWorker<{ blob: Blob }>({ file, edges, tone, most }, signal)).blob
