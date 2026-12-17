// Writing PDFs, apart from the page, which stays responsive while a big one is written
import { readAnnotations } from './annotations'
import { arrange, type Arrangement } from './arrange'
import { imagesToPdf, sheetsToPdf, type ImageLayout, type Sheet } from './images'
import type { PageFix } from './fix'
import type { Word } from './ocr'
import type { TextFont } from './real-text'
import type { Lock, Signing } from './protect'
import { textPages, type TextPage } from './unseen-text'

export type Job = { blobs: Blob[] } & ({ arrangement: Arrangement } | { layout: ImageLayout; words?: Word[][] } | { textPages: TextPage[] } | { annotations: true } | { flatten: true } | { /** without its JavaScript (quiet.ts) */ quiet: true } | { fix: PageFix[] } | { readWords: number } | { fixWords: { index: number; told: Record<number, string> } } | { /** a locked file's password ('': it only has limits) */ unlock: string } | { protect: { lock: Lock | null; signing: Signing | null }; cover: Blob | null } | { signatures: true } | { /** it's damaged */ mend: true } | { sheets: Sheet[]; fonts: TextFont[] })

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    if ('annotations' in data) return self.postMessage({ marks: await readAnnotations(await data.blobs[0]!.arrayBuffer()) })
    // (what it takes to lock and sign is fetched for that only)
    const pdf = (all: Uint8Array) => new Blob([all as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
    if ('signatures' in data) return self.postMessage({ signatures: await (await import('./signs')).signaturesIn(await data.blobs[0]!.arrayBuffer()) })
    if ('flatten' in data) {
      const { bytes, ...flat } = await (await import('./flatten')).flatten(await data.blobs[0]!.arrayBuffer())
      return self.postMessage({ blob: pdf(bytes), flat })
    }
    if ('readWords' in data) return self.postMessage({ words: await (await import('./ocr-words')).readWords(await data.blobs[0]!.arrayBuffer(), data.readWords) })
    if ('fixWords' in data) return self.postMessage({ blob: pdf(await (await import('./ocr-words')).fixWords(await data.blobs[0]!.arrayBuffer(), data.fixWords.index, data.fixWords.told)) })
    if ('fix' in data) return self.postMessage({ blob: pdf(await (await import('./fix')).fixPages(await data.blobs[0]!.arrayBuffer(), data.fix)) })
    if ('mend' in data) {
      const made = await (await import('./mend')).mend(await data.blobs[0]!.arrayBuffer())
      return self.postMessage(made ? { blob: pdf(made.bytes) } : {})
    }
    if ('quiet' in data) {
      const bytes = await (await import('./quiet')).quiet(await data.blobs[0]!.arrayBuffer())
      return self.postMessage(bytes ? { blob: pdf(bytes) } : {})
    }
    if ('unlock' in data) {
      const { bytes, lock } = await (await import('./protect')).unlock(await data.blobs[0]!.arrayBuffer(), data.unlock)
      return self.postMessage({ blob: pdf(bytes), lock })
    }
    if ('protect' in data) return self.postMessage({ blob: pdf(await (await import('./protect')).protect(await data.blobs[0]!.arrayBuffer(), data.protect.lock, data.protect.signing, (await data.cover?.arrayBuffer()) ?? null)) })
    const bytes = 'textPages' in data ? await textPages(data.textPages) : 'sheets' in data ? await sheetsToPdf(data.sheets, data.fonts) : 'layout' in data
      ? await imagesToPdf(data.blobs, data.layout, data.words)
      : await arrange(await Promise.all(data.blobs.map((blob) => blob.arrayBuffer())), data.arrangement)
    self.postMessage({ blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
