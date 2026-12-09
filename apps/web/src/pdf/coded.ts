// Where in a picture there may be a QR code or a barcode, told without reading any
type Part = { left: number; top: number; width: number; height: number }

/** Where something on it is as much black as white, changing again and again, as codes are and letters aren't (in parts of it). It's looked at in squares of 9 pt. */
export function codedAreas({ data, width, height }: ImageData, points: number): Part[] {
  const tile = Math.max(8, Math.round((9 * width) / points)), across = Math.floor(width / tile), down = Math.floor(height / tile), busy = new Uint8Array(across * down), rows = 7
  for (let ty = 0; ty < down; ty++) for (let tx = 0; tx < across; tx++) {
    let dark = 0, light = 0, turns = 0, full = 0
    for (let r = 0; r < rows; r++) {
      const y = ty * tile + Math.floor(((r + 0.5) * tile) / rows)
      let last = -1, here = 0
      for (let x = 0; x < tile; x++) {
        const i = (y * width + tx * tile + x) * 4, v = (data[i]! + 2 * data[i + 1]! + data[i + 2]!) / 4, is = v < 110 ? 1 : v > 160 ? 0 : -1
        if (is === 1) dark++
        else if (is === 0) light++
        if (is >= 0) { if (last >= 0 && is !== last) { turns++; here = 1 } last = is }
      }
      full += here
    }
    // (there's as much in each of its rows, or columns: between lines of text there's nothing. Bars on their side change only downwards.)
    const all = rows * tile
    if (dark > all * 0.28 && light > all * 0.2 && ((full >= rows - 2 && turns >= rows) || downwards(tx * tile, ty * tile))) busy[ty * across + tx] = 1
  }
  function downwards(x0: number, y0: number) {
    let turns = 0, full = 0
    for (let c = 0; c < rows; c++) {
      const x = x0 + Math.floor(((c + 0.5) * tile) / rows)
      let last = -1, here = 0
      for (let y = 0; y < tile; y++) { const i = ((y0 + y) * width + x) * 4, v = (data[i]! + 2 * data[i + 1]! + data[i + 2]!) / 4, is = v < 110 ? 1 : v > 160 ? 0 : -1; if (is < 0) continue; if (last >= 0 && is !== last) { turns++; here = 1 } last = is }
      full += here
    }
    return full === rows && turns >= rows * 2
  }
  // (a code is some of these beside each other, and under those some more)
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < across && y < down ? busy[y * across + x]! : 0), starts = new Uint8Array(across * down)
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    let three = 0, long = 0, tall = 0
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) three += at(x + dx, y + dy)
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 6; dx++) { long += at(x + dx, y + dy); tall += at(x + dy, y + dx) }
    if (three >= 8 || long >= 10 || tall >= 10) starts[y * across + x] = 1
  }
  // All that goes on from there, over a gap of one
  const areas: Part[] = [], seen = new Uint8Array(across * down)
  for (let i = 0; i < starts.length; i++) {
    if (!starts[i] || seen[i]) continue
    let [x0, y0, x1, y1] = [across, down, 0, 0]
    const ahead = [i]
    seen[i] = 1
    while (ahead.length) {
      const k = ahead.pop()!, x = k % across, y = (k - x) / across
      if (busy[k]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const n = (y + dy) * across + x + dx; if (at(x + dx, y + dy) && !seen[n]) { seen[n] = 1; ahead.push(n) } }
    }
    // (with the white there has to be beside it)
    if (x1 >= x0) areas.push({ left: Math.max(0, (x0 - 2) * tile) / width, top: Math.max(0, (y0 - 2) * tile) / height, width: ((x1 - x0 + 5) * tile) / width, height: ((y1 - y0 + 5) * tile) / height })
  }
  return areas
}

/** Whether there's one that's plainly black on white: what it says is lost if it has fewer pixels */
export function hasBars(image: ImageData, points: number) {
  const { data, width, height } = image
  return codedAreas(image, points).some((a) => {
    const x0 = Math.round(a.left * width), x1 = Math.min(width, Math.round((a.left + a.width) * width)), y0 = Math.round(a.top * height), y1 = Math.min(height, Math.round((a.top + a.height) * height))
    let plain = 0, gray = 0, many = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * width + x) * 4, [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]; many++; if (Math.max(r, g, b) - Math.min(r, g, b) < 24) gray++; if (g < 70 || g > 185) plain++ }
    return gray > many * 0.95 && plain > many * 0.65
  })
}
