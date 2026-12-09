// A TrueType font without what only programs that write with it need, and without the letters that aren't used (they're empty, so that the others keep their numbers)
const KEPT = ['head', 'hhea', 'hmtx', 'maxp', 'loca', 'glyf', 'cvt ', 'fpgm', 'prep', 'cmap', 'post', 'OS/2', 'name']

/** `used`: the numbers of its letters that are; not known: all stay. `plain`: it's written by those numbers, so that nothing else tells which letter is which */
export function smallerTrueType(data: Uint8Array, used: ReadonlySet<number> | null, plain: boolean): Uint8Array | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.length < 12 || ![0x00010000, 0x74727565].includes(view.getUint32(0))) return null
  const tables = new Map<string, Uint8Array>(), count = view.getUint16(4)
  for (let i = 0; i < count; i++) {
    const at = 12 + 16 * i
    if (at + 16 > data.length) return null
    const tag = String.fromCharCode(...data.subarray(at, at + 4)), from = view.getUint32(at + 8), length = view.getUint32(at + 12)
    if (from + length > data.length) { if (KEPT.includes(tag)) return null; continue }
    tables.set(tag, data.subarray(from, from + length))
  }
  for (const tag of [...tables.keys()]) if (!KEPT.includes(tag) || (plain && ['cmap', 'post', 'OS/2', 'name'].includes(tag))) tables.delete(tag)
  const head = tables.get('head'), loca = tables.get('loca'), glyf = tables.get('glyf'), maxp = tables.get('maxp')
  if (!head || !loca || !glyf || !maxp) return null
  if (used) {
    const of = (t: Uint8Array) => new DataView(t.buffer, t.byteOffset, t.byteLength), long = of(head).getInt16(50) === 1, places = of(loca), letters = of(maxp).getUint16(4), all = of(glyf)
    if (loca.length < (letters + 1) * (long ? 4 : 2)) return null
    const place = (i: number) => (long ? places.getUint32(i * 4) : places.getUint16(i * 2) * 2), keep = new Set<number>()
    const add = (i: number) => {
      if (keep.has(i) || i >= letters) return
      keep.add(i)
      let at = place(i)
      if (place(i + 1) - at < 12 || all.getInt16(at) >= 0) return
      // (made of others)
      at += 10
      for (let flags = 32; flags & 32;) { flags = all.getUint16(at); add(all.getUint16(at + 2)); at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0) }
    }
    add(0)
    used.forEach(add)
    const parts: Uint8Array[] = [], now = new Uint8Array((letters + 1) * 4), told = new DataView(now.buffer)
    let length = 0
    for (let i = 0; i < letters; i++) {
      told.setUint32(i * 4, length)
      if (!keep.has(i)) continue
      const one = glyf.subarray(place(i), place(i + 1))
      parts.push(one)
      length += one.length
      if (length % 4) { parts.push(new Uint8Array(4 - (length % 4))); length += 4 - (length % 4) }
    }
    told.setUint32(letters * 4, length)
    const joined = new Uint8Array(length)
    parts.reduce((at, p) => { joined.set(p, at); return at + p.length }, 0)
    const start = head.slice()
    of(start).setInt16(50, 1)
    tables.set('glyf', joined).set('loca', now).set('head', start)
  }
  const tags = [...tables.keys()].sort(), log = Math.floor(Math.log2(tags.length)), out = new Uint8Array(12 + 16 * tags.length + tags.reduce((n, tag) => n + ((tables.get(tag)!.length + 3) & ~3), 0)), o = new DataView(out.buffer)
  o.setUint32(0, 0x00010000)
  ;[tags.length, 16 << log, log, tags.length * 16 - (16 << log)].forEach((v, i) => o.setUint16(4 + 2 * i, v))
  let at = 12 + 16 * tags.length
  tags.forEach((tag, i) => {
    const t = tables.get(tag)!
    out.set(t, at)
    let sum = 0
    for (let j = 0; j < t.length; j += 4) sum = (sum + o.getUint32(at + j)) >>> 0
    for (let j = 0; j < 4; j++) out[12 + 16 * i + j] = tag.charCodeAt(j)
    ;[sum, at, t.length].forEach((v, j) => o.setUint32(16 + 16 * i + 4 * j, v))
    at += (t.length + 3) & ~3
  })
  return out
}
