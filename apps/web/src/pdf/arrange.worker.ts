// Writing PDFs, apart from the page, which stays responsive while a big one is written
import { arrange, type Arrangement } from './arrange'
import { imagesToPdf, sheetsToPdf, type ImageLayout, type Sheet } from './images'
import type { Word } from './ocr'
import type { TextFont } from './real-text'
import { textPages, type TextPage } from './unseen-text'

export type Job = { blobs: Blob[] } & ({ arrangement: Arrangement } | { layout: ImageLayout; words?: Word[][] } | { textPages: TextPage[] } | { sheets: Sheet[]; fonts: TextFont[] })

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const bytes = 'textPages' in data ? await textPages(data.textPages) : 'sheets' in data ? await sheetsToPdf(data.sheets, data.fonts) : 'layout' in data
      ? await imagesToPdf(data.blobs, data.layout, data.words)
      : await arrange(await Promise.all(data.blobs.map((blob) => blob.arrayBuffer())), data.arrangement)
    self.postMessage({ blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
