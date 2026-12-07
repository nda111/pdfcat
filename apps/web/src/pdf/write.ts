import type { Job } from './arrange.worker'

/** Has a PDF written in a worker */
export async function write(job: Job): Promise<Blob> {
  const worker = new Worker(new URL('./arrange.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ blob?: Blob; error?: string }>) =>
        e.data.blob ? resolve(e.data.blob) : reject(new Error(e.data.error))
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage(job)
    })
  } finally {
    worker.terminate()
  }
}
