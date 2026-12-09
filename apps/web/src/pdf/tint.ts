// Links' text in the app's own red, whatever colour it has in the file: where it's read only, never in what's saved or exported.
import { seenLinks } from './named'
import type { Source } from './source'

const INK = [211, 21, 16] as const // (the theme's red on paper, which is light in a dark window too)

/** On a drawing of the page. A link's box is looked at pixel by pixel: writing in one colour, with black beside it maybe, is tinted; a picture is left as it is. */
export async function tintLinks(canvas: HTMLCanvasElement, source: Source, index: number) {
  const links = await seenLinks(source, index), { height } = source.sizes[index]!
  if (!links.length) return
  const context = canvas.getContext('2d')!
  for (const { left, top, width: w, height: h } of links.flatMap((l) => l.ink)) {
    if (h * height > 60) continue // (a picture, or a whole area)
    const x = Math.max(0, Math.floor(left * canvas.width)), y = Math.max(0, Math.floor(top * canvas.height))
    const wide = Math.min(canvas.width - x, Math.ceil(w * canvas.width)), high = Math.min(canvas.height - y, Math.ceil(h * canvas.height))
    if (wide < 1 || high < 1) continue
    const image = context.getImageData(x, y, wide, high)
    if (recolor(image.data, image.width)) context.putImageData(image, x, y)
  }
}

type Colour = [number, number, number]
const dot = (a: Colour, b: Colour) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function recolor(data: Uint8ClampedArray, wide: number): boolean {
  // The paper is the lightest there is
  let paper = 0, light = -1
  for (let i = 0; i < data.length; i += 4) {
    const sum = data[i]! + data[i + 1]! + data[i + 2]!
    if (sum > light) [light, paper] = [sum, i]
  }
  if (light < 600) return false
  const from: Colour = [data[paper]!, data[paper + 1]!, data[paper + 2]!], count = data.length / 4
  /** How far a pixel is from the paper, evened out with those beside it (letters may be drawn finer than pixels, with coloured edges) */
  const away = (i: number): Colour => {
    const at = i % wide, l = at ? i - 1 : i, r = at < wide - 1 ? i + 1 : i
    return [0, 1, 2].map((c) => from[c]! - (data[l * 4 + c]! + data[i * 4 + c]! + data[r * 4 + c]!) / 3) as Colour
  }
  const seen = Array.from({ length: count }, (_, i) => away(i))
  // The ink: if all of it together has a colour (the coloured edges of black letters even out), what has most of that; else what's darkest. (A bracket, or the
  // line below, may be in the box too, in black.)
  const all: Colour = [0, 0, 0]
  let dark: Colour = [0, 0, 0], inked = 0
  for (const v of seen) {
    for (let c = 0; c < 3; c++) all[c]! += v[c]!
    if (dot(v, v) > 900) inked++
    if (dot(v, v) > dot(dark, dark)) dark = v
  }
  const mean = (all[0] + all[1] + all[2]) / 3, inColour = Math.max(...all) - Math.min(...all) > 0.1 * Math.max(...all), hue = all.map((v) => v - mean) as Colour
  const way = inColour ? seen.reduce((best, v) => (dot(v, hue) > dot(best, hue) ? v : best)) : dark
  if (dot(way, way) < 2500 || inked > count * 0.8) return false
  const length = Math.sqrt(dot(way, way)), one = way.map((v) => v / length) as Colour, grey = 1 / Math.sqrt(3)
  /** How far off one is from any strength of the ink, and from black, or grey */
  const off = (v: Colour, to: Colour) => { const along = Math.max(0, dot(v, to)); return Math.hypot(v[0] - along * to[0], v[1] - along * to[1], v[2] - along * to[2]) }
  let strange = 0
  for (const v of seen) if (dot(v, v) > 900 && Math.min(off(v, one), off(v, [grey, grey, grey])) > 60) strange++
  if (strange > inked * 0.35) return false
  // The full strength of the ink, in what it's told by: a thin letter evened out hasn't it anywhere
  const full = [0, 1, 2].map((c) => { let most = 0; for (let i = 0; i < count; i++) if (!inColour || off(seen[i]!, one) <= off(seen[i]!, [grey, grey, grey])) most = Math.max(most, from[c]! - data[i * 4 + c]!); return most }) as Colour
  const tells = [0, 1, 2].filter((c) => full[c]! > 0.3 * Math.max(...full))
  const parts = seen.map((v, i) => {
    // (what's black beside writing in a colour stays black)
    if (inColour && dot(v, v) > 400 && off(v, one) > off(v, [grey, grey, grey]) * 1.1) return -1
    return tells.reduce((sum, c) => sum + Math.max(0, Math.min(1, (from[c]! - data[i * 4 + c]!) / full[c]!)), 0) / tells.length
  })
  parts.forEach((much, i) => { if (much >= 0) for (let c = 0; c < 3; c++) data[i * 4 + c] = from[c]! + (INK[c]! - from[c]!) * much })
  return true
}
