// Pages an answer of askcat's names ("p. 7", "pages 3–5", "7쪽", "3~5페이지"), to be gone to with a click: corecat's Markdown draws
// the spans found as buttons (the command window's `refs`, Command.tsx), in plain text only, never in code or maths.
export type Named = { start: number; end: number; page: number }

const EN = /\b(?:pp?\.|pages?|Pages?|P\.)\s*(\d{1,4})(?:\s*[–—-]\s*(\d{1,4}))?/g
const KO = /(\d{1,4})(?:\s*[–—~-]\s*(\d{1,4}))?\s*(?:쪽|페이지)/g

/** Where pages are named in a text, and the first page of each (only those there are: 1 to `most`) */
export function pagesNamed(text: string, most: number): Named[] {
  const found: Named[] = []
  for (const re of [EN, KO]) {
    re.lastIndex = 0
    for (let m; (m = re.exec(text)); ) {
      const page = Number(m[1])
      if (page >= 1 && page <= most && !found.some((f) => m!.index < f.end && m!.index + m![0].length > f.start)) found.push({ start: m.index, end: m.index + m[0].length, page })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}
