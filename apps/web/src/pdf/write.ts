import type { Markup } from '../markup'
import type { Job } from './arrange.worker'
import type { LockInfo } from './protect'
import type { Signature } from './signs'

type Answer = { blob?: Blob; lock?: LockInfo; signatures?: Signature[]; marks?: Map<number, Markup[]>; error?: string }

async function inWorker(job: Job): Promise<Answer> {
  const worker = new Worker(new URL('./arrange.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Answer>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<Answer>) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data))
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage(job)
    })
  } finally {
    worker.terminate()
  }
}

/** Has a PDF written in a worker */
export const write = async (job: Exclude<Job, { annotations: true }>): Promise<Blob> => (await inWorker(job)).blob!
/** The annotations in a file, page by page (see annotations.ts) */
export const annotationsIn = async (file: Blob) => (await inWorker({ blobs: [file], annotations: true })).marks!
/** A locked file without its lock, and what that was */
export const unlocked = async (file: Blob, password: string) => { const { blob, lock } = await inWorker({ blobs: [file], unlock: password }); return { blob: blob!, lock: lock! } }
/** The signatures in a file (see signs.ts); those without any aren't looked at closely */
export const signaturesIn = async (file: Blob): Promise<Signature[]> => ((await holds(file, '/ByteRange')) ? (await inWorker({ blobs: [file], signatures: true })).signatures! : [])
/** Whether it's one locked in our own way, inside another (see wrapped.ts) */
export const isWrapped = (file: Blob) => holds(file, '/pdfcat-ML-KEM')
async function holds(file: Blob, text: string) {
  const bytes = new Uint8Array(await file.arrayBuffer()), mark = new TextEncoder().encode(text)
  for (let i = bytes.indexOf(mark[0]!); i >= 0; i = bytes.indexOf(mark[0]!, i + 1)) if (mark.every((c, j) => bytes[i + j] === c)) return true
  return false
}
