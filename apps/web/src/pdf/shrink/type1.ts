// A Type 1 font, as LaTeX puts into files, written as CFF, which says the same in a third to a half of the room. Without its hints, which were for
// screens with few pixels. Null for one that has something in it that isn't known here: it stays as it is, then.

const decrypt = (data: Uint8Array, key: number, skip: number) => {
  const out = new Uint8Array(Math.max(0, data.length - skip))
  for (let i = 0, r = key; i < data.length; i++) {
    const c = data[i]!
    if (i >= skip) out[i - skip] = c ^ (r >> 8)
    r = ((c + r) * 52845 + 22719) & 65535
  }
  return out
}
const latin = (data: Uint8Array) => { let s = ''; for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192)); return s }

type Font = { glyphs: Map<string, Uint8Array>; subrs: Uint8Array[]; encoding: Map<number, string> | 'standard'; matrix: number[]; box: number[] }
function read(data: Uint8Array): Font | null {
  // (in parts with their lengths, as files of fonts are)
  if (data[0] === 0x80) {
    const parts: Uint8Array[] = []
    for (let i = 0; data[i] === 0x80 && data[i + 1] !== 3;) { const n = data[i + 2]! | (data[i + 3]! << 8) | (data[i + 4]! << 16) | (data[i + 5]! << 24); parts.push(data.subarray(i + 6, i + 6 + n)); i += 6 + n }
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    parts.reduce((at, p) => { all.set(p, at); return at + p.length }, 0)
    data = all
  }
  const text = latin(data), mark = text.indexOf('eexec')
  if (mark < 0) return null
  const head = text.slice(0, mark)
  let from = mark + 5
  while (/[ \t\r\n]/.test(text[from] ?? '')) from++
  let secret = data.subarray(from)
  if (/^[0-9a-fA-F\s]{8}/.test(text.slice(from, from + 8))) secret = Uint8Array.from((text.slice(from).replace(/[^0-9a-fA-F]/g, '').match(/../g) ?? []).map((h) => parseInt(h, 16)))
  const inner = decrypt(secret, 55665, 4), body = latin(inner), lenIV = Number(/\/lenIV\s+(-?\d+)/.exec(body)?.[1] ?? 4)
  if (/\/(WeightVector|BlendDesignPositions)\b/.test(head)) return null
  const code = (at: number, n: number) => (lenIV < 0 ? inner.slice(at, at + n) : decrypt(inner.subarray(at, at + n), 4330, lenIV))
  const subrs: Uint8Array[] = [], glyphs = new Map<string, Uint8Array>(), chars = body.indexOf('/CharStrings')
  if (chars < 0) return null
  const sub = /dup\s+(\d+)\s+(\d+)\s+(?:RD|-\||\S+) /g
  sub.lastIndex = Math.max(0, body.indexOf('/Subrs'))
  for (let m; sub.lastIndex < chars && (m = sub.exec(body)) && m.index < chars;) { const at = sub.lastIndex, n = Number(m[2]); subrs[Number(m[1])] = code(at, n); sub.lastIndex = at + n }
  const glyph = /\/([^\s/{}[\]()<>%]+)\s+(\d+)\s+(?:RD|-\||[^\s\d/]\S*) /g
  glyph.lastIndex = chars + 12
  for (let m; (m = glyph.exec(body));) { const at = glyph.lastIndex, n = Number(m[2]); if (at + n > inner.length) return null; glyphs.set(m[1]!, code(at, n)); glyph.lastIndex = at + n }
  if (!glyphs.has('.notdef') || glyphs.size < 2) return null
  const numbers = (key: string) => new RegExp(`/${key}\\s*[[{]([^\\]}]*)`).exec(head)?.[1]?.trim().split(/\s+/).map(Number)
  const encoding = new Map<number, string>()
  for (const m of head.matchAll(/dup\s+(\d+)\s*\/(\S+)\s+put/g)) encoding.set(Number(m[1]), m[2]!)
  return { glyphs, subrs, encoding: /\/Encoding\s+StandardEncoding/.test(head) ? 'standard' : encoding, matrix: numbers('FontMatrix') ?? [0.001, 0, 0, 0.001, 0, 0], box: numbers('FontBBox') ?? [0, 0, 0, 0] }
}

const int = (v: number): number[] => (v >= -107 && v <= 107 ? [v + 139] : v >= 108 && v <= 1131 ? [((v - 108) >> 8) + 247, (v - 108) & 255] : v >= -1131 && v <= -108 ? [((-v - 108) >> 8) + 251, (-v - 108) & 255] : [28, (v >> 8) & 255, v & 255])
const number = (v: number): number[] => { const whole = Math.round(v); return Math.abs(v - whole) < 1e-4 ? int(whole) : [255, ...[24, 16, 8, 0].map((s) => (Math.round(v * 65536) >> s) & 255)] }

/** One letter's steps, as Type 2 has them */
function convert(code: Uint8Array, { subrs }: Font): number[] | null {
  const out: number[] = [], stack: number[] = [], handed: number[] = []
  let width = 0, dx = 0, dy = 0, flex: [number, number][] | null = null, first = true, ended = false, steps = 0
  const put = (op: number[], args: number[]) => {
    if (first) { out.push(...number(width)); first = false } // (how wide it is comes before the first step)
    for (const a of args) out.push(...number(a))
    out.push(...op)
  }
  const move = (x: number, y: number) => {
    if (flex) return void flex.push([x, y])
    dx += x
    dy += y
    if (!dy) put([22], [dx])
    else if (!dx) put([4], [dy])
    else put([21], [dx, dy])
    dx = dy = 0
  }
  const run = (data: Uint8Array, deep: number): boolean => {
    if (deep > 12) return false
    for (let i = 0; i < data.length && !ended;) {
      if (++steps > 60_000) return false
      const b = data[i++]!
      if (b >= 32) {
        if (b <= 246) stack.push(b - 139)
        else if (b <= 250) stack.push((b - 247) * 256 + data[i++]! + 108)
        else if (b <= 254) stack.push(-(b - 251) * 256 - data[i++]! - 108)
        else { stack.push((data[i]! << 24) | (data[i + 1]! << 16) | (data[i + 2]! << 8) | data[i + 3]!); i += 4 }
        continue
      }
      const op = b === 12 ? 1200 + data[i++]! : b, s = stack
      if (op === 10) {
        const which = subrs[s.pop() ?? -1]
        if (!which || !run(which, deep + 1)) return false
        continue
      }
      if (op === 11) return true
      if (op === 1212) { const d = s.pop()!, n = s.pop()!; s.push(n / d); continue }
      if (op === 1216) {
        const which = s.pop()!, n = s.pop()!, args = s.splice(s.length - n)
        if (which === 1) flex = []
        else if (which === 0 && flex) {
          // (two curves that are nearly a line, told by seven places)
          const p = flex
          flex = null
          if (p.length !== 7) return false
          const six = [[p[0]![0] + p[1]![0], p[0]![1] + p[1]![1]], ...p.slice(2)]
          put([8], six.flat())
          handed.push(args[2]!, args[1]!)
        } else if (which === 3) handed.push(3)
        else if (which !== 2) handed.push(...args.reverse())
        continue
      }
      if (op === 1217) { s.push(handed.pop() ?? 0); continue }
      switch (op) {
        case 13: dx = s[0]!; width = s[1]!; break
        case 1207: dx = s[0]!; dy = s[1]!; width = s[2]!; break
        case 1: case 3: case 9: case 1200: case 1201: case 1202: break // (hints; a path is closed by the next one's start)
        case 4: move(0, s[0]!); break
        case 21: move(s[0]!, s[1]!); break
        case 22: move(s[0]!, 0); break
        case 5: put([5], s.slice(0, 2)); break
        case 6: put([6], s.slice(0, 1)); break
        case 7: put([7], s.slice(0, 1)); break
        case 8: put([8], s.slice(0, 6)); break
        case 30: put([30], s.slice(0, 4)); break
        case 31: put([31], s.slice(0, 4)); break
        case 1233: break // (right after a flex: where it ends, which is where it is)
        case 1206: { const [asb, adx, ady, base, accent] = s as [number, number, number, number, number]; put([14], [adx - asb + dx, ady, base, accent]); ended = true; break }
        case 14: put([14], []); ended = true; break
        default: return false
      }
      s.length = 0
    }
    return true
  }
  return run(code, 0) && ended && out.every((v) => Number.isFinite(v)) ? out : null
}

const index = (items: ArrayLike<number>[]): number[] => {
  if (!items.length) return [0, 0]
  const total = items.reduce((n, i) => n + i.length, 1), size = total < 256 ? 1 : total < 65536 ? 2 : 3, out = [items.length >> 8, items.length & 255, size]
  const offset = (v: number) => { for (let s = size - 1; s >= 0; s--) out.push((v >> (8 * s)) & 255) }
  let at = 1
  offset(at)
  for (const i of items) offset((at += i.length))
  for (const i of items) for (let j = 0; j < i.length; j++) out.push(i[j]!)
  return out
}
const real = (v: number): number[] => {
  const nibbles = [...String(v).replace('e-', 'n').replace('e+', 'e')].map((c) => (c === '.' ? 10 : c === 'e' ? 11 : c === 'n' ? 12 : c === '-' ? 14 : Number(c)))
  nibbles.push(15)
  if (nibbles.length % 2) nibbles.push(15)
  return [30, ...Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[2 * i]! << 4) | nibbles[2 * i + 1]!)]
}
const five = (v: number) => [29, (v >> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]

/** `names`: the letters used, if that's known (others are left out) */
export function type1ToCff(data: Uint8Array, name: string, names?: ReadonlySet<string>): Uint8Array | null {
  const font = read(data)
  if (!font) return null
  // (an accented letter may be made of two others, told by their places in the standard encoding: such a font keeps all it has)
  const composed = [...font.glyphs.values()].some((g) => { for (let i = 0; i + 1 < g.length; i++) if (g[i] === 12 && g[i + 1] === 6) return true; return false })
  const own = font.encoding === 'standard' ? new Map<number, string>() : font.encoding, codes = new Map<string, number>()
  for (const [code, glyph] of own) if (font.glyphs.has(glyph) && !codes.has(glyph)) codes.set(glyph, code)
  const kept = [...font.glyphs.keys()].filter((g) => g !== '.notdef' && (composed || !names || names.has(g))).sort((a, b) => Number(codes.has(b)) - Number(codes.has(a)))
  const all = ['.notdef', ...kept], steps = all.map((g) => convert(font.glyphs.get(g)!, font))
  if (steps.some((s) => !s) || all.length > 4000) return null
  const encode = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255), encoded = kept.filter((g) => codes.has(g))
  if (encoded.length > 255) return null
  // (a letter with several places has the others told after)
  const more = [...own].filter(([code, glyph]) => codes.has(glyph) && codes.get(glyph) !== code && kept.includes(glyph))
  const first = 391, strings = index(kept.map(encode)), charset = [0, ...kept.flatMap((_, i) => [((first + i) >> 8) & 255, (first + i) & 255])]
  const encoding = font.encoding === 'standard' ? [] : [more.length ? 128 : 0, encoded.length, ...encoded.map((g) => codes.get(g)!), ...(more.length ? [more.length, ...more.flatMap(([code, glyph]) => { const sid = first + kept.indexOf(glyph); return [code, (sid >> 8) & 255, sid & 255] })] : [])]
  if (more.length > 255) return null
  const letters = index(steps as number[][]), start = [1, 0, 4, 2, ...index([encode(name.slice(0, 120) || 'F')])], secret = [...int(0), 20, ...int(0), 21]
  const top = (at: { charset: number; encoding: number; letters: number; secret: number }) => [
    ...font.box.slice(0, 4).flatMap((v) => five(Math.round(v || 0))), 5, ...(font.matrix.every((v, i) => Math.abs(v - [0.001, 0, 0, 0.001, 0, 0][i]!) < 1e-7) ? [] : [...font.matrix.flatMap(real), 12, 7]),
    ...five(at.charset), 15, ...(encoding.length ? [...five(at.encoding), 16] : []), ...five(at.letters), 17, ...five(secret.length), ...five(at.secret), 18,
  ]
  const length = start.length + index([top({ charset: 0, encoding: 0, letters: 0, secret: 0 })]).length + strings.length + 2, at = { charset: length, encoding: length + charset.length, letters: length + charset.length + encoding.length, secret: length + charset.length + encoding.length + letters.length }
  return Uint8Array.from([...start, ...index([top(at)]), ...strings, 0, 0, ...charset, ...encoding, ...letters, ...secret])
}
