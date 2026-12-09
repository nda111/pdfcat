// Making PDFs smaller (see shrink/index.ts), apart from the page
import { shrink } from './shrink'
import type { Level } from './shrink/pictures'

self.onmessage = async ({ data: { blob, level } }: MessageEvent<{ blob: Blob; level: Level }>) => {
  try {
    const made = await shrink(await blob.arrayBuffer(), level, (progress) => self.postMessage({ progress }))
    self.postMessage({ blob: new Blob([made as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) })
  } catch (e) {
    self.postMessage({ error: String(e), stack: (e as Error).stack })
  }
}
