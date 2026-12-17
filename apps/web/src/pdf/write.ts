import type { Markup } from '../markup'
import type { ReadWord } from './ocr-words'
import type { Job } from './arrange.worker'
import type { Flattened } from './flatten'
import type { LockInfo } from './protect'
import type { Signature } from './signs'

type Answer = { words?: ReadWord[]; blob?: Blob; lock?: LockInfo; signatures?: Signature[]; marks?: Map<number, Markup[]>; flat?: Flattened; error?: string }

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
/** The words read on a page of a file of them (see ocr-words.ts); and it with some of them written anew */
export const wordsIn = async (file: Blob, index: number) => (await inWorker({ blobs: [file], readWords: index })).words!
export const fixedWords = async (file: Blob, index: number, told: Record<number, string>) => (await inWorker({ blobs: [file], fixWords: { index, told } })).blob!
/** A locked file without its lock, and what that was */
export const unlocked = async (file: Blob, password: string) => { const { blob, lock } = await inWorker({ blobs: [file], unlock: password }); return { blob: blob!, lock: lock! } }
/** A file with its fields and marks drawn into its pages (see flatten.ts) */
export const flattened = async (file: Blob) => { const { blob, flat } = await inWorker({ blobs: [file], flatten: true }); return { blob: blob!, flat: flat! } }
/** A damaged file made whole again, as far as that goes (see mend.ts); null: nothing of it can be read */
export const mended = async (file: Blob) => (await inWorker({ blobs: [file], mend: true })).blob ?? null
/** A file as it's printed: without its JavaScript, which the browser's viewer would run (see quiet.ts). One that can't be written anew: as it is */
export const quietly = async (file: Blob) => (await inWorker({ blobs: [file], quiet: true }).catch((e) => { console.warn('printed as it is:', e); return {} as Answer })).blob ?? file
/** Whether a file ends as one does: cut off, it may still be shown, but not be written anew */
export const isWhole = async (file: Blob) => /startxref/.test(await file.slice(Math.max(0, file.size - 2048)).text())
/** The signatures in a file (see signs.ts); those without any aren't looked at closely */
export const signaturesIn = async (file: Blob): Promise<Signature[]> => ((await holds(file, '/ByteRange')) ? (await inWorker({ blobs: [file], signatures: true })).signatures! : [])
/** Whether it's one locked in our own way, inside another (see wrapped.ts) */
export const isWrapped = (file: Blob) => holds(file, '/pdfcat-ML-KEM')
async function holds(file: Blob, text: string) {
  const bytes = new Uint8Array(await file.arrayBuffer()), mark = new TextEncoder().encode(text)
  for (let i = bytes.indexOf(mark[0]!); i >= 0; i = bytes.indexOf(mark[0]!, i + 1)) if (mark.every((c, j) => bytes[i + j] === c)) return true
  return false
}
