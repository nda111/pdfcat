// Word and Excel files: what a page's text was worked out to be (layout.ts), written as these have it
import { zip } from '../zip'
import { linesOf, type Block, type Line } from './layout'
import type { TextPiece } from './source'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const xml = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const OFFICE = 'http://schemas.openxmlformats.org'

async function pack(files: Record<string, string>, type: string): Promise<Blob> {
  const parts: Blob[] = [], archive = zip((part) => void parts.push(part))
  for (const [name, text] of Object.entries(files)) await archive.add(name, new Blob([HEAD + text]))
  await archive.end()
  return new Blob(parts, { type })
}
const types = (list: [string, string][]) => `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([name, type]) => `<Override PartName="${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`
const relations = (list: [string, string][]) => `<Relationships xmlns="${OFFICE}/package/2006/relationships">${list.map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/officeDocument/2006/relationships/${kind}" Target="${target}"/>`).join('')}</Relationships>`

/** A Word document: headings as headings (so there's an outline), paragraphs, lists; a page of the PDF starts a page only if asked to */
export async function toDocx(pages: Block[][], { width, height }: { width: number; height: number }): Promise<Blob> {
  const W = `xmlns:w="${OFFICE}/wordprocessingml/2006/main"`
  const paragraph = (block: Block) => {
    const style = block.kind === 'heading' ? `<w:pStyle w:val="Heading${block.level}"/>` : block.kind === 'item' ? `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${block.ordered ? 2 : 1}"/></w:numPr>` : ''
    const runs = block.runs.map(({ text, bold, italic, shift }) => {
      const look = (bold && block.kind !== 'heading' ? '<w:b/>' : '') + (italic ? '<w:i/>' : '') + (shift ? `<w:vertAlign w:val="${shift > 0 ? 'superscript' : 'subscript'}"/>` : '')
      return `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
    })
    return `<w:p>${style && `<w:pPr>${style}</w:pPr>`}${runs.join('')}</w:p>`
  }
  const twips = (pt: number) => Math.round(pt * 20)
  const heading = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${360 - n * 30}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`
  const list = (id: number, format: string, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`
  return pack({
    '[Content_Types].xml': types([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering']]),
    '_rels/.rels': relations([['officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': relations([['styles', 'styles.xml'], ['numbering', 'numbering.xml']]),
    'word/document.xml': `<w:document ${W}><w:body>${pages.flat().map(paragraph).join('')}<w:sectPr><w:pgSz w:w="${twips(width)}" w:h="${twips(height)}"${width > height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="맑은 고딕" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3, 4, 5, 6].map(heading).join('')}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${W}>${list(0, 'bullet', '•')}${list(1, 'decimal', '%1.')}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  }, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
}

/** Text in rows and columns, as it stands on the page: pieces on one line are a row, and those one under another a column */
export function cellsOf(pieces: TextPiece[]): string[][] {
  const lines = linesOf(pieces, 0.75) // (a table's columns may be closer than a page's)
  const rows: Line[][] = []
  for (const l of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0]!.y - l.y) < 0.5 * Math.max(l.size, row[0]!.size)) row.push(l)
    else rows.push([l])
  }
  // Rows with several, one after another, are a table (not those with one that's half as wide as all of it: that's writing, its
  // words spread a little). Its columns: where their pieces lie, those that overlap being one.
  const whole = Math.max(...lines.map((l) => l.right)) - Math.min(...lines.map((l) => l.x))
  const inTable = (row: Line[] | undefined) => !!row && row.length > 1 && row.every((l) => l.right - l.x < whole * 0.5)
  const tables: Line[][][] = []
  rows.forEach((row, i) => {
    if (!inTable(row)) return
    if (inTable(rows[i - 1])) tables.at(-1)!.push(row)
    else tables.push([row])
  })
  const columnsOf = new Map<Line[], { x: number; right: number }[]>()
  for (const table of tables) {
    const columns: { x: number; right: number }[] = []
    for (const { x, right } of table.flat().sort((a, b) => a.x - b.x)) {
      const last = columns.at(-1)
      if (last && x < last.right - 1) last.right = Math.max(last.right, right)
      else columns.push({ x, right })
    }
    for (const row of table) columnsOf.set(row, columns)
  }
  return rows.map((row) => {
    const columns = columnsOf.get(row)
    if (!columns) return [row.sort((a, b) => a.x - b.x).map((l) => l.text.trim()).join(' ')]
    const cells: string[] = []
    for (const l of row.sort((a, b) => a.x - b.x)) {
      const at = Math.max(0, columns.findIndex((c) => l.x < c.right && l.right > c.x))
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
