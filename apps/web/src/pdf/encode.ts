import type { Ask } from './encode.worker'

let worker: Worker | undefined, last = 0
const asked = new Map<number, { resolve: (blob: Blob) => void; reject: (e: Error) => void }>()

/** A drawing as a file. (In a worker: the page itself does that when it's idle, which takes a second each in a window that isn't seen.) */
export async function encode(canvas: HTMLCanvasElement | OffscreenCanvas, type: string, quality?: number): Promise<Blob> {
  if (!worker) {
    worker = new Worker(new URL('./encode.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
      const mine = asked.get(data.id)
      asked.delete(data.id)
      if (data.blob) mine?.resolve(data.blob)
      else mine?.reject(new Error(data.error))
    }
    worker.onerror = (e) => {
      for (const { reject } of asked.values()) reject(new Error(e.message))
      asked.clear()
      worker = undefined
    }
  }
  const bitmap = await createImageBitmap(canvas), id = ++last
  return new Promise((resolve, reject) => {
    asked.set(id, { resolve, reject })
    worker!.postMessage({ id, bitmap, type, quality } satisfies Ask, [bitmap])
  })
}
