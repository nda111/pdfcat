// Links' text in the app's own red, whatever colour it has in the file: where it's read only, never in what's saved or exported.
import { seenLinks } from './named'
import type { Source } from './source'

const INK = [211, 21, 16] as const // (the theme's red on paper, which is light in a dark window too)

/** On a drawing of the page. A link's box is looked at pixel by pixel: one colour on another is writing, anything else is left as it is. */
export async function tintLinks(canvas: HTMLCanvasElement, source: Source, index: number) {
  const links = await seenLinks(source, index), { height } = source.sizes[index]!
  if (!links.length) return
  const context = canvas.getContext('2d')!
  for (const { left, top, width: w, height: h, cut } of links.flatMap((l) => l.ink)) {
    if (h * height > 60) continue // (a picture, or a whole area)
    const x = Math.max(0, Math.floor(left * canvas.width)), y = Math.max(0, Math.floor(top * canvas.height))
    const wide = Math.min(canvas.width - x, Math.ceil(w * canvas.width)), high = Math.min(canvas.height - y, Math.ceil(h * canvas.height))
    if (wide < 1 || high < 1) continue
    let image = context.getImageData(x, y, wide, high), from = x
    if (cut) {
      const gap = gapIn(image, cut * wide)
      from = Math.min(canvas.width - 1, x + gap)
      image = context.getImageData(from, y, Math.max(1, wide - gap), high)
    }
    if (recolor(image.data, image.width)) context.putImageData(image, from, y)
  }
}

/** Where between two words: the middle of the widest gap near that (px) */
function gapIn({ data, width, height }: ImageData, near: number) {
  const empty = Array.from({ length: width }, (_, x) => {
    let light = 255, dark = 255
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4, v = (data[i]! + data[i + 1]! + data[i + 2]!) / 3
      light = y ? Math.max(light, v) : v
      dark = Math.min(dark, v)
    }
    return light - dark < 24
  })
  let best = { at: Math.round(near), score: 0 }
  for (let x = 0; x < width; x++) {
    if (!empty[x]) continue
    let end = x
    while (end + 1 < width && empty[end + 1]) end++
    const middle = (x + end + 1) / 2, off = Math.abs(middle - near) / height
    if (x > 0 && end < width - 1 && off < 1 && (end - x + 1) * (1 - off) > best.score) best = { at: Math.round(middle), score: (end - x + 1) * (1 - off) }
    x = end
  }
  return best.at
}

function recolor(data: Uint8ClampedArray, wide: number): boolean {
  // The paper is the lightest there is, the ink what's farthest from it
  let paper = 0, light = -1
  for (let i = 0; i < data.length; i += 4) {
    const sum = data[i]! + data[i + 1]! + data[i + 2]!
    if (sum > light) [light, paper] = [sum, i]
  }
  if (light < 600) return false
  const from = [data[paper]!, data[paper + 1]!, data[paper + 2]!]
  let most = 0, ink = 0
  for (let i = 0; i < data.length; i += 4) {
    const far = (data[i]! - from[0]!) ** 2 + (data[i + 1]! - from[1]!) ** 2 + (data[i + 2]! - from[2]!) ** 2
    if (far > most) [most, ink] = [far, i]
  }
  if (most < 2500) return false
  // How much ink there is at each pixel: letters may be drawn finer than pixels, with coloured edges, so it's told by all the
  // colours together. One the ink has as the paper does tells nothing.
  const way = [0, 1, 2].map((c) => data[ink + c]! - from[c]!), tells = [0, 1, 2].filter((c) => Math.abs(way[c]!) > 0.3 * Math.max(...way.map(Math.abs)))
  const count = data.length / 4, parts = (i: number) => tells.map((c) => Math.max(0, Math.min(1, (data[i * 4 + c]! - from[c]!) / way[c]!)))
  // And what that doesn't explain, the edges evened out: a picture's other colours
  const sums = [0, 0, 0]
  let off = 0, inked = 0
  for (let i = 1; i < count - 1; i++) {
    if (i % wide === 0 || i % wide === wide - 1) continue
    const seen = [0, 1, 2].map((c) => (data[i * 4 - 4 + c]! + data[i * 4 + c]! + data[i * 4 + 4 + c]!) / 3 - from[c]!)
    const a = Math.max(0, Math.min(1, seen.reduce((sum, d, c) => sum + d * way[c]!, 0) / most))
    seen.forEach((d, c) => { sums[c]! -= d })
    if (a > 0.1) inked++
    if (Math.hypot(...seen.map((d, c) => d - a * way[c]!)) > 70) off++
  }
  if (off > inked * 0.5 || inked > count * 0.75) return false
  // (writing in a colour, with a black comma after it: it's as much ink as that, though it has some of the paper's)
  const mixed = tells.length === 3 && Math.min(...sums) < 0.8 * Math.max(...sums)
  for (let i = 0; i < count; i++) {
    const each = parts(i), much = mixed ? Math.max(...each) : each.reduce((sum, a) => sum + a, 0) / each.length
    for (let c = 0; c < 3; c++) data[i * 4 + c] = from[c]! + (INK[c]! - from[c]!) * much
  }
  return true
}
