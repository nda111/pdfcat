// Images as a PDF: each on a page of its own.
import { PDFDocument } from '@cantoo/pdf-lib'
import type { Word } from './ocr'
import { layWords, unseenFont } from './unseen-text'

export type ImageLayout = {
  /** image: the page is as big as the image; a4: on A4, upright or on its side as suits it */
  paper: 'image' | 'a4'
  /** around it (mm) */
  margin: number
}

const MM = 72 / 25.4
const A4 = [210 * MM, 297 * MM] as const
const MOST = 14400 // (pt: a PDF page can't be bigger)

/** `words`: for each image, those read in it (see ocr.ts), to lay over it */
export async function imagesToPdf(files: Blob[], { paper, margin }: ImageLayout, words?: Word[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = words && unseenFont(doc)
  for (const [i, file] of files.entries()) {
    const { bytes, jpeg } = await embeddable(file)
    const image = jpeg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes)
    const edge = margin * MM
    let width = image.width * 0.75, height = image.height * 0.75 // (px, 96 to the inch)
    let page: [number, number]
    if (paper === 'a4') {
      page = width > height ? [A4[1], A4[0]] : [A4[0], A4[1]]
      const scale = Math.min((page[0] - 2 * edge) / width, (page[1] - 2 * edge) / height)
      width *= scale
      height *= scale
    } else {
      const scale = Math.min(1, (MOST - 2 * edge) / Math.max(width, height))
      width *= scale
      height *= scale
      page = [width + 2 * edge, height + 2 * edge]
    }
    const at = { x: (page[0] - width) / 2, y: (page[1] - height) / 2, width, height }
    const sheet = doc.addPage(page)
    sheet.drawImage(image, at)
    if (font) layWords(sheet, font, words[i]!, { corner: [at.x, at.y + height], right: [at.x + width, at.y + height], bottom: [at.x, at.y] })
  }
  return doc.save()
}

/** JPEG and PNG go in as they are; others, and a JPEG to be turned (cameras only note which way up it is), are drawn anew */
async function embeddable(file: Blob): Promise<{ bytes: ArrayBuffer; jpeg: boolean }> {
  const bytes = await file.arrayBuffer()
  const head = new DataView(bytes)
  const jpeg = bytes.byteLength > 3 && head.getUint16(0) === 0xffd8
  if (jpeg && orientation(head) === 1) return { bytes, jpeg }
  if (bytes.byteLength > 8 && head.getUint32(0) === 0x89504e47) return { bytes, jpeg: false }
  const bitmap = await createImageBitmap(file) // (the right way up)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  const drawn = await canvas.convertToBlob(jpeg ? { type: 'image/jpeg', quality: 0.95 } : { type: 'image/png' })
  return { bytes: await drawn.arrayBuffer(), jpeg }
}

/** Which way up a JPEG is, from its Exif note: 1 is as it is */
function orientation(data: DataView): number {
  for (let at = 2; at + 4 < data.byteLength; ) {
    const marker = data.getUint16(at), size = data.getUint16(at + 2)
    if (marker === 0xffda || (marker & 0xff00) !== 0xff00) break // (the image itself)
    if (marker === 0xffe1 && at + 18 < data.byteLength && data.getUint32(at + 4) === 0x45786966) {
      const tiff = at + 10, little = data.getUint16(tiff) === 0x4949
      const entries = tiff + data.getUint32(tiff + 4, little)
      if (entries + 2 > data.byteLength) break
      for (let i = 0, n = data.getUint16(entries, little); i < n; i++) {
        const entry = entries + 2 + i * 12
        if (entry + 10 > data.byteLength) break
        if (data.getUint16(entry, little) === 0x0112) return data.getUint16(entry + 8, little) || 1
      }
      break
    }
    at += 2 + size
  }
  return 1
}
