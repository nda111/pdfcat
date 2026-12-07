// A ZIP file written as it goes, one file after another (stored as they are: images don't get smaller)
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
function crc32(bytes: Uint8Array) {
  let crc = ~0
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return ~crc >>> 0
}

/** Numbers as a ZIP has them: [bytes, value] each, the lowest byte first */
function fields(...parts: [2 | 4, number][]) {
  const view = new DataView(new ArrayBuffer(parts.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, value] of parts) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return new Uint8Array(view.buffer)
}

/** `put` is given the file's parts in order. Call `add` for each file in it, then `end`. */
export function zip(put: (part: Blob) => void | Promise<void>) {
  const list: Uint8Array<ArrayBuffer>[] = []
  let offset = 0, count = 0
  const now = new Date()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  return {
    async add(name: string, blob: Blob) {
      const path = new TextEncoder().encode(name), crc = crc32(new Uint8Array(await blob.arrayBuffer()))
      // version, flags (the name is in UTF-8), no compression, when, checksum, size twice, the name's length, nothing extra
      const about: [2 | 4, number][] = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size], [2, path.length], [2, 0]]
      const head = fields([4, 0x04034b50], ...about)
      if (offset + head.length + path.length + blob.size > 0xffffffff || count === 0xffff) throw new Error('too big for a ZIP file')
      await put(new Blob([head, path, blob]))
      list.push(fields([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path)
      offset += head.length + path.length + blob.size
      count++
    },
    async end() {
      const size = list.reduce((n, part) => n + part.length, 0)
      await put(new Blob([...list, fields([4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, offset], [2, 0])]))
    },
  }
}
