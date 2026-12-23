// What askcat is asked for a part of a page (a scan's, or any), as a picture: its table, as a Markdown table (and so CSV), or its text,
// as Markdown, read by a model that sees pictures. Where pdfcat's own text reader (ocr/) does poorly: handwriting, maths, scripts mixed,
// a table's rows and columns. What a model reads has no places for its words, so it isn't laid into the PDF as its unseen text: the
// own reader is still what makes a scan searchable (it knows where each word is, and each can be corrected where it is).

/** What's asked for a table: that one, as a Markdown table, and nothing else */
export function tablePrompt(words: boolean) {
  return [
    'The picture is a part of a page of a PDF (it may be a scan or a photo) with a table in it.',
    'Write that table out as one Markdown table (GitHub style: a header row, a |---| row, then one line for each row), and nothing else: no words before or after it, no code fence.',
    "Keep each cell's text exactly as it's written, in its own language and script: don't translate, correct, sum or fill in anything. Leave an empty cell empty. A cell spanning several: its text in the first of them.",
    ...(words ? ["The page's own text in that part is given too: take the spelling from it, the rows and columns from the picture."] : []),
    "If there's no table in the picture, say so in one short sentence instead.",
  ].join(' ')
}

/** What's asked for the text: all of it, as it's written, as Markdown */
export const TEXT_PROMPT = [
  'The picture is a part of a page of a PDF (it may be a scan, a photo or handwriting).',
  'Write out all the text in it as Markdown, in reading order: headings as headings, lists as lists, tables as Markdown tables, maths as LaTeX ($…$ within a line, $$…$$ on a line of its own).',
  "Keep the words exactly as they're written, in their own language and script: don't translate, correct or summarize. A word that can't be read: [?].",
  'Nothing else: no words of your own before or after it, no code fence.',
].join(' ')

/** An answer without the code fence a model may put it in all the same */
export function unfenced(text: string) {
  const m = /^\s*```[\w-]*[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(text)
  return m ? m[1]! : text
}

const RULE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/

/** A cell's text as it's meant: no marks of Markdown's, a <br> as a new line */
const plain = (cell: string) => cell.replace(/<br\s*\/?>/gi, '\n').replace(/\\\|/g, '|').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`]*)`/g, '$1').trim()

function cellsOf(line: string) {
  const s = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  return s.split(/(?<!\\)\|/).map(plain)
}

/** The first Markdown table in an answer, row by row (the header first), every row as wide as the widest; null: none */
export function tableOf(markdown: string): string[][] | null {
  const lines = unfenced(markdown).split('\n').map((l) => l.trim())
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i]!.includes('|') || !RULE.test(lines[i + 1]!)) continue
    const rows = [cellsOf(lines[i]!)]
    for (let k = i + 2; k < lines.length && lines[k]!.includes('|'); k++) rows.push(cellsOf(lines[k]!))
    const width = Math.max(...rows.map((r) => r.length))
    return rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')])
  }
  return null
}

// (a cell a spreadsheet would take as a formula, "=…", "+…", "@…": written as text. "-5" stays a number)
const FORMULA = /^[=+@\t\r]|^-(?![\d.,\s]|$)/

/** Rows as CSV (RFC 4180: "…" where a cell needs it, CRLF between rows) */
export function csvOf(rows: string[][]) {
  const cell = (c: string) => {
    const s = FORMULA.test(c) ? `'${c}` : c
    return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
