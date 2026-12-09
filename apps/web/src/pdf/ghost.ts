import type { GhostAnswer } from './ghost.worker'

/** A font it's written with isn't in the file: it can't be written anew here */
export class FontMissingError extends Error {}

/** Has a PDF written anew as PDF/A, by Ghostscript (see ghost.worker.ts) */
export async function toArchive(file: Blob, progress: (done: number) => void, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./ghost.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onmessage = ({ data }: MessageEvent<GhostAnswer>) => {
        if ('progress' in data) progress(data.progress)
        else if ('error' in data) reject(/font not in the file/.test(data.error) ? new FontMissingError() : new Error(data.error))
        else resolve(data.blob)
      }
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage(file)
    })
  } finally {
    worker.terminate()
  }
}
