/** Page numbers in order, runs joined: 1-3, 5, 7-10 */
export function formatRanges(numbers: number[]): string {
  const runs: [number, number][] = []
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const run = runs.at(-1)
    if (run && n <= run[1] + 1) run[1] = n
    else runs.push([n, n])
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

/** "1-3, 5, 7-" as groups of page numbers, one for each part between commas; null if it isn't that */
export function parseRanges(text: string, count: number): number[][] | null {
  const groups = text.split(',').map((part) => {
    const found = /^\s*(\d+)\s*(?:([-~–])\s*(\d*)\s*)?$/.exec(part)
    if (!found) return null
    const from = Number(found[1]), to = found[2] ? (found[3] ? Number(found[3]) : count) : from
    return from >= 1 && to >= from && to <= count ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : null
  })
  return groups.every((g) => g !== null) ? groups : null
}
