import { lookAt } from './look'
import { evened, findSheet, flatten, WHOLE, type Edges, type Tone } from './flatten'

export type ScanJob = { look: ImageBitmap } | { file: Blob } & ({ find: true } | { /** null: as they're found */ edges: Edges | null; tone: Tone; most: number })
self.onmessage = async ({ data: job }: MessageEvent<ScanJob>) => {
  try {
    if ('look' in job) {
      const { width, height } = job.look, pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
      pen.drawImage(job.look, 0, 0)
      return self.postMessage({ look: lookAt(pen.getImageData(0, 0, width, height)) })
    }
    const bitmap = await createImageBitmap(job.file), pixels = (most: number) => {
      const by = Math.min(1, most / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * by)), Math.max(1, Math.round(bitmap.height * by))), pen = canvas.getContext('2d', { willReadFrequently: true })!
      pen.imageSmoothingQuality = 'high'
      pen.fillStyle = '#fff'
      pen.fillRect(0, 0, canvas.width, canvas.height)
      pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return pen.getImageData(0, 0, canvas.width, canvas.height)
    }
    if ('find' in job) return self.postMessage({ edges: findSheet(pixels(480)) ?? WHOLE })
    const edges = job.edges ?? findSheet(pixels(480)) ?? WHOLE, made = evened(flatten(pixels(Math.max(1600, job.most * 1.4)), edges, job.most), job.tone), canvas = new OffscreenCanvas(made.width, made.height)
    canvas.getContext('2d')!.putImageData(new ImageData(made.data as Uint8ClampedArray<ArrayBuffer>, made.width, made.height), 0, 0)
    self.postMessage({ blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 }), edges })
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
