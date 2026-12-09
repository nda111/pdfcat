import type { Level } from './shrink/pictures'

/** Has a PDF made smaller in a worker (see shrink/index.ts) */
export async function smaller(blob: Blob, level: Level, signal: AbortSignal, progress: (done: number) => void = () => {}): Promise<Blob> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./shrink.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onmessage = ({ data }: MessageEvent<{ progress: number } | { error: string } | { blob: Blob }>) => {
        if ('progress' in data) progress(data.progress)
        else if ('error' in data) reject(new Error(data.error))
        else resolve(data.blob)
      }
      worker.onerror = (e) => reject(new Error(e.message))
      worker.postMessage({ blob, level })
    })
  } finally {
    worker.terminate()
  }
}

/** What's offered: for printing, for screens, and as small as it gets */
export const LEVELS = { fine: { dpi: 220, quality: 0.85 }, usual: { dpi: 150, quality: 0.72 }, most: { dpi: 96, quality: 0.5 } } satisfies Record<string, Level>
export type LevelName = keyof typeof LEVELS
