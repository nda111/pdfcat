// Pictures made into files (see encode.ts)
export type Ask = { id: number; bitmap: ImageBitmap; type: string; quality?: number }

self.onmessage = async ({ data: { id, bitmap, type, quality } }: MessageEvent<Ask>) => {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    bitmap.close()
    self.postMessage({ id, blob: await canvas.convertToBlob({ type, quality }) })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
