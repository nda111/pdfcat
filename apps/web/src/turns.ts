// Places on a page that's turned (with nothing of the window in it: the worker that writes files uses this too)
import type { Crop } from './documents'

export const WHOLE: Crop = { left: 0, top: 0, width: 1, height: 1 }
export const quarters = (rotation: number) => (((rotation / 90) % 4) + 4) % 4
function turned(crop: Crop, times: number): Crop {
  for (let i = 0; i < times; i++) crop = { left: 1 - crop.top - crop.height, top: crop.left, width: crop.height, height: crop.width }
  return crop
}
/** In parts of the page as it's shown, and back */
export const toShown = (crop: Crop | null | undefined, rotation: number) => turned(crop ?? WHOLE, quarters(rotation))
export const fromShown = (shown: Crop, rotation: number): Crop | null => (isWhole(shown) ? null : turned(shown, (4 - quarters(rotation)) % 4))
export const isWhole = (c: Crop) => c.width > 0.999 && c.height > 0.999
