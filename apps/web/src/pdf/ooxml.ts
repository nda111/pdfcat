// What Office's files have in common, and Excel's: a page's text in cells. (Word's: docx.ts, PowerPoint's: pptx.ts)
import { zip } from '../zip'
import { columnsOf, linesOf, rowsOf, spanOf, type Column, type Line } from './layout'
import type { TextPiece } from './source'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
export const xml = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const OFFICE = 'http://schemas.openxmlformats.org'

export async function pack(files: Record<string, string | Blob>, type: string): Promise<Blob> {
  const parts: Blob[] = [], archive = zip((part) => void parts.push(part))
  for (const [name, content] of Object.entries(files)) await archive.add(name, typeof content === 'string' ? new Blob([HEAD + content]) : content)
  await archive.end()
  return new Blob(parts, { type })
}
export const types = (list: [string, string][], more: Record<string, string> = {}) => `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(more).map(([ending, type]) => `<Default Extension="${ending}" ContentType="${type}"/>`).join('')}${list.map(([name, type]) => `<Override PartName="${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`
export const relations = (list: [string, string, boolean?][]) => `<Relationships xmlns="${OFFICE}/package/2006/relationships">${list.map(([kind, target, outside], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/officeDocument/2006/relationships/${kind}" Target="${xml(target)}"${outside ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`

/** Text in rows and columns, as it stands on the page: pieces on one line are a row, and those one under another a column */
export function cellsOf(pieces: TextPiece[]): string[][] {
  const lines = linesOf(pieces, 0.75) // (a table's columns may be closer than a page's)
  if (!lines.length) return []
  const rows = rowsOf(lines)
  // Rows with several, one after another, are a table (not those with one that's half as wide as all of it: that's writing, its
  // words spread a little).
  const whole = Math.max(...lines.map((l) => l.right)) - Math.min(...lines.map((l) => l.x))
  const inTable = (row: Line[] | undefined) => !!row && row.length > 1 && row.every((l) => l.right - l.x < whole * 0.5)
  const tables: Line[][][] = []
  rows.forEach((row, i) => {
    if (!inTable(row)) return
    if (inTable(rows[i - 1])) tables.at(-1)!.push(row)
    else tables.push([row])
  })
  const within = new Map<Line[], Column[]>()
  for (const table of tables) {
    const columns = columnsOf(table)
    for (const row of table) within.set(row, columns)
  }
  return rows.map((row) => {
    const columns = within.get(row)
    if (!columns) return [row.map((l) => l.text.trim()).join(' ')]
    const cells: string[] = []
    for (const l of row) {
      const { at } = spanOf(l, columns)
      while (cells.length < at) cells.push('')
      cells[at] = [cells[at], l.text.trim()].filter(Boolean).join(' ')
    }
    return Array.from(cells, (c) => c ?? '')
  })
}

/** An Excel workbook: a sheet for each page; what's a number is one */
export async function toXlsx(pages: TextPiece[][]): Promise<Blob> {
  const S = `xmlns="${OFFICE}/spreadsheetml/2006/main"`
  const column = (n: number): string => (n < 26 ? '' : column(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26))
  const sheets = pages.map((pieces) => {
    const rows = cellsOf(pieces), widths: number[] = []
    for (const row of rows) if (row.length > 1) row.forEach((c, i) => { widths[i] = Math.min(60, Math.max(widths[i] ?? 8, [...c].reduce((n, ch) => n + (ch > 'ᄀ' ? 2 : 1), 2))) })
    const cell = (text: string, r: number, c: number) => {
      if (!text) return ''
      const at = `${column(c)}${r + 1}`
      return /^[-+−]?(\d{1,3}(,\d{3})+|\d{1,15})(\.\d+)?$/.test(text) && !/^0\d/.test(text) ? `<c r="${at}"><v>${Number(text.replace(/,/g, '').replace('−', '-'))}</v></c>` : `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`
    }
    return `<worksheet ${S}>${widths.length ? `<cols>${Array.from(widths, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w ?? 8}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((c, i) => cell(c, r, i)).join('')}</row>`).join('')}</sheetData></worksheet>`
  })
  return pack({
    '[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ...sheets.map((_, i): [string, string] => [`/xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet'])]),
    '_rels/.rels': relations([['officeDocument', 'xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': relations(sheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`])),
    'xl/workbook.xml': `<workbook ${S} xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheets>${sheets.map((_, i) => `<sheet name="${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ...Object.fromEntries(sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet])),
  }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
