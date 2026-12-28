// Where each letter of a page is, and what it looks like: to be drawn in a PDF as a letter, not as a picture of one
import { isPlain, type Dressed, type Face } from './dress'

export type Rect = { x: number; y: number; w: number; h: number }
/** Letters after one another, in one font and colour */
export type Run = {
  face: number
  /** each with how far along it is (in parts of the font's size) */
  glyphs: { glyph: number; text: string; at: number; /** how far up from the line, in parts of the size */ rise?: number }[]
  /** where the last one ends */
  end: number
  /** what it says, for one laid out by HarfBuzz (its letters aren't its characters one by one): told as such, for copying and finding */
  actual?: string
  /** from parts of the size, upwards and along, to px, downwards: a, b, c, d, and where it starts */
  matrix: [number, number, number, number, number, number]
  color: [number, number, number]
  alpha: number
  clip?: Rect
  /** a space comes after it; 'open': unless what's next is right there */
  space: boolean | 'open'
}

const SLANT = Math.tan((14 * Math.PI) / 180) // (as browsers have letters lean)
const WIDE = /[ᄀ-ᇿ⺀-鿿가-힣豈-﫿！-｠]/
/** (in lines downwards, these are put elsewhere or turned) */
const TURNED = /[、。，．（）「」『』【】〈〉《》〔〕［］｛｝ー～…—]/

type Around = { plain: boolean; opacity: number; clip: { left: number; top: number; right: number; bottom: number } | null; linear: [number, number, number, number]; flat: boolean }

export function typesetter(page: Document, element: Element, box: DOMRect, dressed: Dressed) {
  const view = page.defaultView!, range = page.createRange(), arounds = new Map<Element, Around>()
  const pen = page.createElement('canvas').getContext('2d', { willReadFrequently: true })!, kerns = new Map<string, number>(), inks = new Map<string, [number, number, number, number]>()
  pen.canvas.width = pen.canvas.height = 1

  const around = (e: Element): Around => {
    const known = arounds.get(e)
    if (known) return known
    const up: Around = e !== element && e.parentElement ? around(e.parentElement) : { plain: true, opacity: 1, clip: null, linear: [1, 0, 0, 1], flat: true }
    const look = view.getComputedStyle(e), mine = { ...up }
    if (look.mixBlendMode !== 'normal' || look.clipPath !== 'none' || (look.maskImage && look.maskImage !== 'none') || look.webkitBackgroundClip === 'text' || !/^(none|(drop-shadow\((?:[^()]|\([^()]*\))*\)\s*)+)$/.test(look.filter)) mine.plain = false
    mine.opacity *= Number(look.opacity)
    if (e !== element && (look.transform !== 'none' || (look.rotate && look.rotate !== 'none') || (look.scale && look.scale !== 'none'))) {
      let m = new DOMMatrix()
      if (look.rotate && look.rotate !== 'none') m = m.rotate(parseFloat(look.rotate) || 0)
      if (look.scale && look.scale !== 'none') m = m.scale(...(look.scale.split(' ').map(Number) as [number]))
      if (look.transform !== 'none') m = m.multiply(new DOMMatrix(look.transform))
      if (!m.is2D) mine.flat = false
      const [a, b, c, d] = up.linear
      mine.linear = [a * m.a + c * m.b, b * m.a + d * m.b, a * m.c + c * m.d, b * m.c + d * m.d]
    }
    if (e !== element && `${look.overflowX}${look.overflowY}` !== 'visiblevisible') {
      const r = e.getBoundingClientRect(), [top, right, bottom, left] = [look.borderTopWidth, look.borderRightWidth, look.borderBottomWidth, look.borderLeftWidth].map((w) => parseFloat(w) || 0) as [number, number, number, number]
      mine.clip = {
        left: Math.max(up.clip?.left ?? -Infinity, look.overflowX === 'visible' ? -Infinity : r.left + left), right: Math.min(up.clip?.right ?? Infinity, look.overflowX === 'visible' ? Infinity : r.right - right),
        top: Math.max(up.clip?.top ?? -Infinity, look.overflowY === 'visible' ? -Infinity : r.top + top), bottom: Math.min(up.clip?.bottom ?? Infinity, look.overflowY === 'visible' ? Infinity : r.bottom - bottom),
      }
    }
    arounds.set(e, mine)
    return mine
  }
  /** A colour as it comes out: red, green, blue, and how much of it (0 to 1) */
  const ink = (css: string) => {
    let known = inks.get(css)
    if (!known) {
      pen.clearRect(0, 0, 1, 1)
      pen.fillStyle = css
      const alpha = Number(/^rgba?\(.*[,/]\s*([\d.]+)%?\s*\)$/.exec(/^rgba|\//.test(css) ? css : '')?.[1] ?? 1)
      pen.fillRect(0, 0, 1, 1)
      const [r, g, b] = pen.getImageData(0, 0, 1, 1).data
      inks.set(css, (known = [r! / 255, g! / 255, b! / 255, alpha]))
    }
    return known
  }
  /** How much closer two letters are than they're wide */
  const kern = (face: Face, a: string, b: string) => {
    const key = `${face.id} ${a}${b}`
    let known = kerns.get(key)
    if (known === undefined) {
      pen.font = `1000px ${face.css}`
      pen.fontKerning = 'normal'
      kerns.set(key, (known = (pen.measureText(a + b).width - pen.measureText(a).width - pen.measureText(b).width) / 1000))
    }
    return known
  }

  /** The letters from one place to another in a text, which are in one line; null: they can't be drawn as such */
  return (node: Text, from: number, to: number, line: DOMRect): Run[] | null => {
    const holder = node.parentElement!, how = dressed.of(holder), drawn = holder.namespaceURI === 'http://www.w3.org/2000/svg'
    if (!how) return null
    const whole = how.text(node.nodeValue!)
    if (whole.length !== node.nodeValue!.length) return null
    const raw = whole.slice(from, to), look = view.getComputedStyle(holder), { plain, opacity, clip, linear, flat } = around(holder)
    if (!isPlain(raw) || !plain || !flat || look.textShadow !== 'none' || look.visibility !== 'visible' || (!drawn && parseFloat(look.webkitTextStrokeWidth) > 0) || (drawn && look.stroke !== 'none')) return null
    const [r, g, b, a] = ink(drawn ? look.fill : look.webkitTextFillColor), alpha = a * opacity * (drawn ? Number(look.fillOpacity) : 1)
    if (alpha < 0.01 || look.fill.startsWith('url') && drawn) return null
    const size = parseFloat(look.fontSize), spacing = parseFloat(look.letterSpacing) || 0, first = how.faces[0]!
    const parts: { face: Face; from: number; to: number; size: number; letters: { text: string; glyph: number }[] }[] = []
    let i = from
    for (const c of raw) {
      const code = c.codePointAt(0)!, face = code === 0xad || code === 0x200b ? null : how.faces.find((f) => f.letters.glyphs.has(code)), last = parts.at(-1), high = how.caps && !look.textTransform.startsWith('upper') && node.nodeValue!.slice(i, i + c.length) !== c ? size * 0.7 : size
      if (face === undefined) return null
      if (face) {
        const letter = { text: c, glyph: face.letters.glyphs.get(code)! }
        if (last?.face === face && last.size === high) {
          last.letters.push(letter)
          last.to = i + c.length
        } else parts.push({ face, from: i, to: i + c.length, size: high, letters: [letter] })
      }
      i += c.length
    }
    if (!parts.length) return null
    const base = { color: [r, g, b] as Run['color'], alpha, space: false }
    const lean = (face: Face, [a, b, c, d]: Around['linear']): Around['linear'] => (face.slants ? [a, b, c - a * SLANT, d - b * SLANT] : [a, b, c, d])
    const set = ({ face, letters, size }: (typeof parts)[number], extra = 0) => {
      let at = 0
      const glyphs = letters.map(({ text, glyph }, n) => {
        if (n && how.kerned) at += kern(face, letters[n - 1]!.text, text)
        const here = at
        at += face.letters.widths[glyph]! + (spacing + extra) / size
        return { glyph, text, at: here }
      })
      return { glyphs, end: at }
    }
    /** (a matrix for letters upwards, from one for px downwards) */
    const run = ({ face, size }: (typeof parts)[number], set: { glyphs: Run['glyphs']; end: number }, m: Around['linear'], x: number, y: number): Run => {
      const [a, b, c, d] = lean(face, m)
      return { ...base, face: face.id, ...set, matrix: [a * size, b * size, -c * size, -d * size, x - box.left, y - box.top] }
    }

    let runs: Run[]
    if (drawn) {
      const text = holder as unknown as SVGTextContentElement, start = node.nodeValue!.search(/\S/), m = text.getScreenCTM()
      if (holder.childNodes.length > 1 || !m || /\s\s/.test(node.nodeValue!.trim()) || text.getNumberOfChars() < to - start || parts.some((p) => p.face.slants)) return null
      runs = parts.map((p) => {
        const { x, y } = text.getStartPositionOfChar(p.from - start), turn = (text.getRotationOfChar(p.from - start) * Math.PI) / 180, [cos, sin] = [Math.cos(turn), Math.sin(turn)]
        return run(p, set(p), [m.a * cos + m.c * sin, m.b * cos + m.d * sin, m.c * cos - m.a * sin, m.d * cos - m.b * sin], m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f)
      })
    } else {
      const down = look.writingMode.startsWith('vertical'), [la, lb, lc, ld] = linear
      const rectOf = (from: number, to: number) => {
        range.setStart(node, from)
        range.setEnd(node, to)
        return range.getBoundingClientRect()
      }
      if (down && TURNED.test(raw)) return null
      if (down && /^(upright|mixed)$/.test(look.textOrientation) && (look.textOrientation === 'upright' || WIDE.test(raw))) {
        // Letters one below another: each in the middle of the line, standing in its square
        const middle = ({ letters }: Face) => letters.ascent - letters.descent // (another font's letters are put by where its own middle is)
        runs = []
        for (const p of parts) {
          let at = p.from
          for (const letter of p.letters) {
            if (look.textOrientation === 'mixed' && !WIDE.test(letter.text)) return null
            const r = rectOf(at, at + letter.text.length), wide = p.face.letters.widths[letter.glyph]! * size, x = -wide / 2 + ((middle(p.face) - middle(first)) * size) / 2, y = (p.face.letters.stand - 0.5) * size - spacing / 2
            at += letter.text.length
            runs.push(run(p, { glyphs: [{ ...letter, at: 0 }], end: p.face.letters.widths[letter.glyph]! }, linear, r.left + r.width / 2 + la * x + lc * y, r.top + r.height / 2 + lb * x + ld * y))
          }
        }
      } else {
        const m: Around['linear'] = down ? [lc, ld, -la, -lb] : linear, up = Math.round(first.letters.ascent * size), high = up + Math.round(first.letters.descent * size)
        const straight = Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 ? 'across' : Math.abs(m[0]) < 1e-6 && Math.abs(m[3]) < 1e-6 ? 'down' : null
        runs = []
        for (const p of parts) {
          const r = parts.length === 1 ? line : rectOf(p.from, p.to)
          let letters = set(p), wide = letters.end * p.size
          if (straight) {
            // (what's between it and the room it has is shared out: lines made as wide as their column)
            const real = straight === 'across' ? r.width / Math.abs(m[0]) : r.height / Math.abs(m[1]), off = real - wide
            if (Math.abs(off) > Math.max(1, wide * (look.textAlign.includes('justify') ? 0.5 : 0.03))) return null
            if (Math.abs(off) > 0.02) letters = set(p, off / p.letters.length)
            wide = real
          }
          const x = -wide / 2, y = up - high / 2
          runs.push(run(p, letters, m, r.left + r.width / 2 + m[0] * x + m[2] * y, r.top + r.height / 2 + m[1] * x + m[3] * y))
        }
      }
    }
    if (clip && (line.left < clip.left - 0.5 || line.right > clip.right + 0.5 || line.top < clip.top - 0.5 || line.bottom > clip.bottom + 0.5)) {
      const left = Math.max(clip.left, line.left - size), right = Math.min(clip.right, line.right + size), top = Math.max(clip.top, line.top - size), bottom = Math.min(clip.bottom, line.bottom + size)
      if (right > left && bottom > top) for (const each of runs) each.clip = { x: left - box.left, y: top - box.top, w: right - left, h: bottom - top }
    }
    return runs
  }
}
