// Cropping pages: what's left of each. A frame is drawn on a page as it's shown, turned as it is, and kept in parts of the page
// as it is in its file.
import type { Crop, Page } from './documents'
import { drawPage, type Source } from './pdf/source'

export const WHOLE: Crop = { left: 0, top: 0, width: 1, height: 1 }
type Size = { width: number; height: number }
/** What other pages take from the one a frame is drawn on, if they're of another size: its margins, its size, or its proportions */
export type Basis = 'edges' | 'size' | 'parts'
const LEAST = 36 // (pt: what has to be left of a page)

/** A page's size (pt) as much of it as is left */
export function sizeOf({ index, crop = WHOLE }: Page, source: Source): Size {
  const { width, height } = source.sizes[index]!
  return { width: width * crop.width, height: height * crop.height }
}
/** The whole page's size as it's shown, turned */
export function shownSize({ index, rotation }: Page, source: Source): Size {
  const { width, height } = source.sizes[index]!
  return rotation % 180 ? { width: height, height: width } : { width, height }
}

const quarters = (rotation: number) => (((rotation / 90) % 4) + 4) % 4
function turned(crop: Crop, times: number): Crop {
  for (let i = 0; i < times; i++) crop = { left: 1 - crop.top - crop.height, top: crop.left, width: crop.height, height: crop.width }
  return crop
}
/** In parts of the page as it's shown, and back */
export const toShown = (crop: Crop | null | undefined, rotation: number) => turned(crop ?? WHOLE, quarters(rotation))
export const fromShown = (shown: Crop, rotation: number): Crop | null => (isWhole(shown) ? null : turned(shown, (4 - quarters(rotation)) % 4))
export const isWhole = (c: Crop) => c.width > 0.999 && c.height > 0.999
export const leastOf = (size: Size) => ({ width: Math.min(1, LEAST / size.width), height: Math.min(1, LEAST / size.height) })

/** A frame on one page as it would be on another (both in parts of them as shown); null: that's too small for it */
export function alike(frame: Crop, from: Size, to: Size, basis: Basis): Crop | null {
  if (basis === 'parts' || isWhole(frame)) return frame
  const left = frame.left * from.width, top = frame.top * from.height
  let width = frame.width * from.width, height = frame.height * from.height
  if (basis === 'edges') {
    width += to.width - from.width
    height += to.height - from.height
    if (width < Math.min(LEAST, to.width) || height < Math.min(LEAST, to.height)) return null
  } else if (width > to.width + 0.5 || height > to.height + 0.5) return null
  const part = (n: number, of: number) => Math.max(0, Math.min(1, n / of))
  const w = part(width, to.width), h = part(height, to.height)
  return { left: Math.min(1 - w, part(left, to.width)), top: Math.min(1 - h, part(top, to.height)), width: w, height: h }
}

/** A frame around all that's drawn on a page, as it's shown, with a little room; null: nothing is */
export async function contentOf(page: Page, source: Source, signal: AbortSignal): Promise<Crop | null> {
  const size = source.sizes[page.index]!, scale = 600 / Math.max(size.width, size.height)
  const canvas = await drawPage(source, page.index, size.width * scale, signal)
  signal.throwIfAborted()
  if (!canvas) return null
  const { width, height } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
  // (the paper's colour: what its corners have, or most of them)
  const corners = [0, width - 1, (height - 1) * width, height * width - 1].map((i) => [...data.slice(i * 4, i * 4 + 3)])
  const far = (i: number, c: number[]) => Math.abs(data[i]! - c[0]!) + Math.abs(data[i + 1]! - c[1]!) + Math.abs(data[i + 2]! - c[2]!)
  const paper = corners.find((c) => corners.filter((o) => Math.abs(o[0]! - c[0]!) + Math.abs(o[1]! - c[1]!) + Math.abs(o[2]! - c[2]!) < 30).length > 1) ?? [255, 255, 255]
  let x0 = width, x1 = -1, y0 = height, y1 = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (far((y * width + x) * 4, paper) < 60) continue
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    y1 = y
  }
  if (x1 < 0) return null
  const room = 8 * scale, l = Math.max(0, x0 - room) / width, t = Math.max(0, y0 - room) / height
  return toShown({ left: l, top: t, width: Math.min(width, x1 + 1 + room) / width - l, height: Math.min(height, y1 + 1 + room) / height - t }, page.rotation)
}

/** The margins all of these leave free, each in pt, as a frame on one of them */
export function together(frames: { frame: Crop; size: Size }[], on: Size): Crop {
  const least = (margin: (f: Crop, s: Size) => number) => Math.min(...frames.map(({ frame, size }) => margin(frame, size)))
  const left = least((f, s) => f.left * s.width), top = least((f, s) => f.top * s.height)
  const right = least((f, s) => (1 - f.left - f.width) * s.width), bottom = least((f, s) => (1 - f.top - f.height) * s.height)
  return { left: left / on.width, top: top / on.height, width: 1 - (left + right) / on.width, height: 1 - (top + bottom) / on.height }
}
