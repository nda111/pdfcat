// Excel workbooks laid out as they'd be printed, to be made into a PDF (see sheets.ts): each sheet on paper of its own, all its
// columns side by side. Values are shown as their formats say; charts are drawn anew (see charts.ts).
import JSZip from 'jszip'
import { format, formatColor } from 'numfmt'
import { drawChart, readChart, written as asWritten, type Cell, type Chart } from './charts'
import { A4, type Leaf, type Wear } from './sheets'

const all = (from: Document | Element | null | undefined, name: string) => [...(from?.getElementsByTagNameNS('*', name) ?? [])]
const one = (from: Document | Element | null | undefined, name: string) => from?.getElementsByTagNameNS('*', name)[0]
const num = (e: Element | null | undefined, name: string) => { const v = e?.getAttribute(name); return v === null || v === undefined || v === '' ? undefined : Number(v) }
const yes = (e: Element | undefined) => !!e && !/^(0|false|none)$/.test(e.getAttribute('val') ?? '1')
const flag = (e: Element | null | undefined, name: string) => /^(1|true)$/.test(e?.getAttribute(name) ?? '')
const columnOf = (ref: string) => [.../^[A-Z]+/.exec(ref)![0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
const cellAt = (ref: string) => ({ c: columnOf(ref), r: Number(/\d+$/.exec(ref)![0]) - 1 })
const rangeAt = (ref: string) => { const [a, b = a] = ref.replace(/\$/g, '').split(':') as [string, string?]; return { from: cellAt(a), to: cellAt(b!) } }

const PAPERS: Record<number, [number, number]> = { 1: [816, 1056], 5: [816, 1344], 8: [1123, 1587], 9: [A4.width, A4.height], 11: [559, 794] } // (px, upright)
const MOST = { rows: 5000, columns: 200 }
// (the numbers Excel gives its own formats)
const FORMATS: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM',
  20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
}
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333']
const LINES: Record<string, string> = { thin: '1px solid', medium: '2px solid', thick: '3px solid', double: '3px double', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', mediumDashed: '2px dashed', dashDot: '1px dashed', mediumDashDot: '2px dashed', dashDotDot: '1px dashed', mediumDashDotDot: '2px dashed', slantDashDot: '2px dashed' }

export async function drawXlsx(file: File, page: Document, wear: Wear): Promise<Leaf[]> {
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const read = async (path: string) => {
    const text = await archive.file(path)?.async('text')
    return text === undefined ? null : new DOMParser().parseFromString(text, 'application/xml')
  }
  /** What a part refers to, by the names it has for them */
  const relations = async (path: string) => {
    const at = path.lastIndexOf('/'), base = path.slice(0, at + 1)
    return new Map(all(await read(`${base}_rels/${path.slice(at + 1)}.rels`), 'Relationship').map((r) => {
      const target = r.getAttribute('Target')!
      return [r.getAttribute('Id')!, target.startsWith('/') ? target.slice(1) : new URL(target, `x://x/${base}`).pathname.slice(1)]
    }))
  }
  const main = 'xl/workbook.xml', workbook = await read(main)
  if (!workbook) throw new Error('not a workbook')
  const parts = await relations(main), find = (name: string) => [...parts.values()].find((p) => p.endsWith(name)) ?? `xl/${name}`
  const [styles, strings, theme] = [await read(find('styles.xml')), await read(find('sharedStrings.xml')), await read([...parts.values()].find((p) => p.includes('theme/')) ?? 'xl/theme/theme1.xml')]
  const since1904 = flag(one(workbook, 'workbookPr'), 'date1904')

  // ---- colours and styles
  const scheme = [...(one(theme, 'clrScheme')?.children ?? [])].map((c) => c.firstElementChild?.getAttribute('lastClr') ?? c.firstElementChild?.getAttribute('val') ?? '000000')
  const themed = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => scheme[i]) // (light and dark change places)
  const colorOf = (e: Element | undefined): string | undefined => {
    if (!e || flag(e, 'auto')) return undefined
    const index = num(e, 'indexed'), hex = e.getAttribute('rgb')?.slice(-6) ?? themed[num(e, 'theme') ?? -1] ?? (index === undefined || index > 63 ? undefined : INDEXED[index < 8 ? index : index - 8])
    const tint = num(e, 'tint') ?? 0
    if (!hex) return undefined
    return `#${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((v) => Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint).toString(16).padStart(2, '0')).join('')}`
  }
  const fontOf = (f: Element | undefined) => {
    const name = one(f, 'name')?.getAttribute('val') ?? one(f, 'rFont')?.getAttribute('val'), size = num(one(f, 'sz'), 'val'), color = colorOf(one(f, 'color')), up = one(f, 'vertAlign')?.getAttribute('val')
    const under = yes(one(f, 'u')), through = yes(one(f, 'strike'))
    return [name && `font-family:"${name.replace(/["\;]/g, '')}",Calibri,"Malgun Gothic",sans-serif`, size && `font-size:${size}pt`, color && `color:${color}`, yes(one(f, 'b')) && 'font-weight:bold', yes(one(f, 'i')) && 'font-style:italic',
      (under || through) && `text-decoration:${under ? 'underline ' : ''}${through ? 'line-through' : ''}`, up && /^su[bp]/.test(up) && `vertical-align:${up.slice(0, up === 'superscript' ? 5 : 3)};font-size:.7em`].filter(Boolean).join(';')
  }
  const bodyFont = one(one(one(theme, 'fontScheme'), 'minorFont'), 'latin')?.getAttribute('typeface')?.replace(/["\\;]/g, '')
  const list = (name: string) => [...(one(styles, name)?.children ?? [])]
  const fonts = list('fonts').map(fontOf)
  const fills = list('fills').map((f) => { const p = one(f, 'patternFill'), kind = p?.getAttribute('patternType'); return kind && kind !== 'none' ? colorOf(one(p, kind === 'solid' ? 'fgColor' : 'bgColor')) ?? colorOf(one(p, 'fgColor')) : colorOf(one(one(f, 'gradientFill'), 'color')) })
  const borders = list('borders').map((b) => ['top', 'right', 'bottom', 'left'].flatMap((side) => {
    const e = one(b, side) ?? (side === 'left' ? one(b, 'start') : side === 'right' ? one(b, 'end') : undefined), line = LINES[e?.getAttribute('style') ?? '']
    return line ? [`border-${side}:${line} ${colorOf(one(e, 'color')) ?? '#000'}`] : []
  }).join(';'))
  const formats = new Map(Object.entries(FORMATS).map(([id, code]) => [Number(id), code]))
  for (const f of all(one(styles, 'numFmts'), 'numFmt')) formats.set(num(f, 'numFmtId')!, f.getAttribute('formatCode')!)
  const looks = list('cellXfs').map((x) => {
    const a = one(x, 'alignment'), fill = fills[num(x, 'fillId') ?? 0], border = borders[num(x, 'borderId') ?? 0], across = a?.getAttribute('horizontal'), down = a?.getAttribute('vertical')
    return {
      format: formats.get(num(x, 'numFmtId') ?? 0) ?? 'General', seen: !!fill || !!border, across, wrap: flag(a, 'wrapText'),
      css: [fonts[num(x, 'fontId') ?? 0], fill && `background:${fill}`, border, across && /^(left|center|right|justify)$/.test(across) && `text-align:${across}`, across === 'centerContinuous' && 'text-align:center',
        `vertical-align:${down === 'top' ? 'top' : down === 'center' ? 'middle' : 'bottom'}`, num(a, 'indent') && `padding-${across === 'right' ? 'right' : 'left'}:${num(a, 'indent')! * 9 + 2}px`].filter(Boolean).join(';'),
    }
  })

  const element = (name: string, css = '', text = '') => {
    const e = page.createElement(name)
    if (css) e.style.cssText = css
    if (text) e.textContent = text
    return e
  }
  /** A cell's text, whose parts may be set in different ways */
  const rich = (si: Element | undefined): Node[] => {
    const runs = [...(si?.children ?? [])].filter((c) => c.localName === 'r')
    return runs.length ? runs.map((r) => element('span', fontOf(one(r, 'rPr')), one(r, 't')?.textContent ?? '')) : [page.createTextNode([...(si?.children ?? [])].filter((c) => c.localName === 't').map((t) => t.textContent).join(''))]
  }
  const shared = [...(strings?.documentElement.children ?? [])]

  const entries = all(one(workbook, 'sheets'), 'sheet').map((entry) => ({ entry, name: entry.getAttribute('name') ?? '', path: parts.get(entry.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? entry.getAttribute('r:id') ?? '') }))
  /** A sheet's rows and cells, by their places */
  const opened = new Map<string, Promise<{ sheet: Document; cells: Map<string, Element>; rows: Map<number, Element> } | null>>()
  const openSheet = (path: string) => {
    if (!opened.has(path)) opened.set(path, (async () => {
      const sheet = await read(path), cells = new Map<string, Element>(), rows = new Map<number, Element>()
      if (!sheet) return null
      let nextRow = 0
      for (const row of all(one(sheet, 'sheetData'), 'row')) {
        const r = (num(row, 'r') ?? nextRow + 1) - 1
        nextRow = r + 1
        if (r >= MOST.rows) break
        rows.set(r, row)
        let nextColumn = 0
        for (const cell of all(row, 'c')) {
          const ref = cell.getAttribute('r'), c = ref ? columnOf(ref) : nextColumn
          nextColumn = c + 1
          if (c < MOST.columns) cells.set(`${r} ${c}`, cell)
        }
      }
      return { sheet, cells, rows }
    })())
    return opened.get(path)!
  }
  /** The cells a chart's formula names (`'My sheet'!$B$2:$B$9`, or several of those in brackets) */
  const cellsOf = async (formula: string): Promise<Cell[]> => {
    const found: Cell[] = []
    for (const [, quoted, plain, ref] of formula.matchAll(/(?:'((?:[^']|'')+)'|([^'!(),\s]+))!(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)/g)) {
      const path = entries.find((e) => e.name === (quoted?.replace(/''/g, "'") ?? plain))?.path, there = path ? await openSheet(path) : null, { from, to } = rangeAt(ref!)
      for (let r = from.r; r <= Math.min(to.r, MOST.rows); r++) for (let c = from.c; c <= Math.min(to.c, MOST.columns); c++) {
        const cell = there?.cells.get(`${r} ${c}`), kind = cell?.getAttribute('t') ?? 'n', value = one(cell, 'v')?.textContent ?? '', code = looks[num(cell, 's') ?? 0]?.format ?? 'General'
        const n = kind === 'n' && value !== '' ? Number(value) : null
        found.push({ value: n, format: code, text: n !== null ? asWritten(n, code) : kind === 's' ? rich(shared[Number(value)]).map((t) => t.textContent).join('') : kind === 'inlineStr' ? (one(cell, 'is')?.textContent ?? '') : value })
      }
    }
    return found
  }

  page.head.append(Object.assign(page.createElement('style'), { textContent: `body { margin: 0; background: #fff; color: #000 } .sheet { position: relative; width: max-content } .sheet > table { border-collapse: collapse; table-layout: fixed; ${fonts[0] ?? ''} }
    .sheet td { padding: 0 2px; overflow: hidden; white-space: pre; line-height: 1.25 } .sheet td.wrap { white-space: pre-wrap; overflow-wrap: anywhere } .sheet td.over { overflow: visible } .sheet.grid td { border: 1px solid #ccc } .sheet img { position: absolute }` }))

  const leaves: Leaf[] = []
  const measured: (() => void)[] = [] // (what's done once the page is written in its fonts)
  const specimens = page.body.appendChild(element('div', 'position:absolute;visibility:hidden'))
  let write: (text: SVGTextElement, font: Chart['texts'][number]['font']) => void, wideIn: (text: string, font: Chart['texts'][number]['font']) => number
  const fontKey = (f: Chart['texts'][number]['font']) => `${f.family ?? ''} ${f.bold} ${f.italic}`, written = new Map<string, HTMLElement>()
  const chartAt = async (path: string | undefined): Promise<Chart | null> => {
    const file = path ? await read(path) : null
    if (!file) return null
    const chart = await readChart(file, { scheme, cells: cellsOf })
    for (const { font, text } of chart.texts) {
      if (!written.has(fontKey(font))) written.set(fontKey(font), specimens.appendChild(element('span', `${font.family ? `font-family:"${font.family.replace(/["\\;]/g, '')}",` : `font-family:${bodyFont ? `"${bodyFont}",` : ''}`}Calibri,"Malgun Gothic",sans-serif;font-weight:${font.bold ? 'bold' : 'normal'};font-style:${font.italic ? 'italic' : 'normal'}`)))
      written.get(fontKey(font))!.append(`${text} `)
    }
    return chart
  }
  for (const { entry, path } of entries) {
    if (/hidden/i.test(entry.getAttribute('state') ?? '')) continue
    const there = path ? await openSheet(path) : null
    if (!path || !there) continue
    const { sheet, cells, rows } = there, alone = sheet.documentElement.localName === 'chartsheet'
    if (!alone && sheet.documentElement.localName !== 'worksheet') continue
    let last = { r: -1, c: -1 }
    for (const [key, cell] of cells) if (one(cell, 'v') || one(cell, 'is') || looks[num(cell, 's') ?? 0]?.seen) {
      const [r, c] = key.split(' ').map(Number) as [number, number]
      last = { r: Math.max(last.r, r), c: Math.max(last.c, c) }
    }
    // ---- pictures and charts, held by the cells they're over
    const links = await relations(path), drawingPath = [...links.values()].find((p) => /drawings\/drawing/.test(p)), drawing = drawingPath ? await read(drawingPath) : null
    const pictures: { from: [number, number, number, number]; to?: [number, number, number, number]; size?: [number, number]; src?: string; chart?: Chart }[] = []
    if (drawing && drawingPath) {
      const images = await relations(drawingPath), px = (emu: string | null | undefined) => Number(emu ?? 0) / 9525
      const mark = (e: Element | undefined): [number, number, number, number] | undefined => e && [Number(one(e, 'row')?.textContent), Number(one(e, 'col')?.textContent), px(one(e, 'rowOff')?.textContent), px(one(e, 'colOff')?.textContent)]
      for (const anchor of [...all(drawing, 'twoCellAnchor'), ...all(drawing, 'oneCellAnchor'), ...all(drawing, 'absoluteAnchor')]) {
        const frame = one(one(anchor, 'graphicFrame'), 'chart'), chart = await chartAt(frame && images.get(frame.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? ''))
        if (chart) {
          const pos = one(anchor, 'pos'), from = mark(one(anchor, 'from')) ?? [0, 0, px(pos?.getAttribute('y')), px(pos?.getAttribute('x'))], to = mark(one(anchor, 'to')), ext = [...anchor.children].find((c) => c.localName === 'ext')
          if (!to && !ext) continue
          pictures.push({ from, to, size: ext && [px(ext.getAttribute('cx')), px(ext.getAttribute('cy'))], chart })
          if (!alone) last = { r: Math.max(last.r, to?.[0] ?? from[0]), c: Math.max(last.c, to?.[1] ?? from[1]) }
          continue
        }
        const blip = one(one(anchor, 'pic'), 'blip'), target = blip && images.get(blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? ''), data = target && (await archive.file(target)?.async('base64'))
        const from = mark(one(anchor, 'from')), to = mark(one(anchor, 'to')), ext = one(anchor, 'ext')
        if (!data || !from) continue
        const kind = target.split('.').at(-1)!.toLowerCase()
        if (!/^(png|jpe?g|gif|bmp|webp|svg)$/.test(kind)) continue
        pictures.push({ from, to, size: ext && [px(ext.getAttribute('cx')), px(ext.getAttribute('cy'))], src: `data:image/${kind === 'jpg' ? 'jpeg' : kind === 'svg' ? 'svg+xml' : kind};base64,${data}` })
        last = { r: Math.max(last.r, to?.[0] ?? from[0]), c: Math.max(last.c, to?.[1] ?? from[1]) }
      }
    }
    if (alone) {
      // (a chart by itself, as big as its sheet)
      const edge = 48, [width, height] = [A4.height, A4.width], holder = page.body.appendChild(element('div', `width:${width - 2 * edge}px;height:${height - 2 * edge}px`)), chart = pictures.find((p) => p.chart)?.chart
      if (!chart) continue
      measured.push(() => {
        holder.append(drawChart(chart, page, width - 2 * edge, height - 2 * edge, write, wideIn))
        leaves.push({ element: holder, width, height, margins: [edge, edge, edge, edge] })
      })
      continue
    }
    if (last.r < 0) continue

    // ---- the table
    const usual = one(sheet, 'sheetFormatPr'), wide = (w: number) => Math.round(w * 7 + (w % 1 ? 0 : 5)), usualWidth = num(usual, 'defaultColWidth') ? wide(num(usual, 'defaultColWidth')!) : 64, usualHeight = num(usual, 'defaultRowHeight') ?? 15
    const widths = Array.from({ length: last.c + 1 }, () => usualWidth)
    for (const col of all(one(sheet, 'cols'), 'col')) for (let c = num(col, 'min')! - 1; c < Math.min(num(col, 'max')!, widths.length); c++) widths[c] = flag(col, 'hidden') ? 0 : num(col, 'width') === undefined ? usualWidth : wide(num(col, 'width')!)
    const merged = new Map<string, { rows: number; columns: number } | null>() // (null: covered by another)
    for (const m of all(one(sheet, 'mergeCells'), 'mergeCell')) {
      const { from, to } = rangeAt(m.getAttribute('ref')!)
      if (from.r > last.r || from.c > last.c) continue
      for (let r = from.r; r <= Math.min(to.r, last.r); r++) for (let c = from.c; c <= Math.min(to.c, last.c); c++) merged.set(`${r} ${c}`, null)
      merged.set(`${from.r} ${from.c}`, { rows: Math.min(to.r, last.r) - from.r + 1, columns: Math.min(to.c, last.c) - from.c + 1 })
    }
    const holder = element('div'), table = element('table', `width:${widths.reduce((a, b) => a + b, 0)}px`), group = element('colgroup'), body = element('tbody')
    holder.className = flag(one(sheet, 'printOptions'), 'gridLines') ? 'sheet grid' : 'sheet'
    for (const w of widths) group.append(element('col', `width:${w}px`))
    const at = new Map<string, HTMLElement>()
    for (let r = 0; r <= last.r; r++) {
      const row = rows.get(r), tr = element('tr', `height:${flag(row, 'hidden') ? 0 : (num(row, 'ht') ?? usualHeight)}pt${flag(row, 'hidden') ? ';display:none' : ''}`)
      for (let c = 0; c <= last.c; c++) {
        const key = `${r} ${c}`, span = merged.get(key)
        if (span === null) continue
        const cell = cells.get(key), look = looks[num(cell, 's') ?? 0], td = element('td', look?.css) as HTMLTableCellElement
        if (span) {
          td.rowSpan = span.rows
          td.colSpan = span.columns
        }
        const kind = cell?.getAttribute('t') ?? 'n', value = one(cell, 'v')?.textContent ?? ''
        let written = false // (text, which runs on over empty cells beside it)
        if (kind === 's') {
          td.append(...rich(shared[Number(value)]))
          written = true
        } else if (kind === 'inlineStr') {
          td.append(...rich(one(cell, 'is')))
          written = true
        } else if (kind === 'str' || kind === 'e') {
          td.textContent = value
          written = kind === 'str'
        } else if (kind === 'b') td.textContent = value === '1' ? 'TRUE' : 'FALSE'
        else if (value) {
          const code = look?.format ?? 'General', n = Number(value) + (since1904 && /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, '')) ? 1462 : 0)
          try {
            td.textContent = format(code, n, { nbsp: false })
            const color = formatColor(code, n, { indexColors: false })
            if (typeof color === 'string') td.style.color = color
          } catch {
            td.textContent = value
          }
        }
        if (!written && !td.style.textAlign) td.style.textAlign = kind === 'b' || kind === 'e' ? 'center' : 'right'
        const beside = cells.get(`${r} ${c + 1}`)
        if (look?.wrap || td.textContent.includes('\n')) td.className = 'wrap'
        else if (written && !(beside && one(beside, 'v')) && !span) td.className = 'over'
        at.set(key, td)
        tr.append(td)
      }
      body.append(tr)
    }
    table.append(group, body)
    holder.append(table)
    page.body.append(holder)
    measured.push(() => {
      // (a number that doesn't fit has its column widened: Excel would show ####)
      const columns = group.children
      for (const [key, td] of at) {
        const c = Number(key.split(' ')[1])
        if (td.className || (td as HTMLTableCellElement).colSpan > 1 || !widths[c] || td.scrollWidth <= td.clientWidth) continue
        if (cells.get(key)?.getAttribute('t') === 's') continue
        widths[c] = Math.min(400, widths[c]! + td.scrollWidth - td.clientWidth + 3)
        ;(columns[c] as HTMLElement).style.width = `${widths[c]}px`
        table.style.width = `${widths.reduce((a, b) => a + b, 0)}px`
      }
      const origin = holder.getBoundingClientRect(), reach = { x: origin.width, y: origin.height }
      const place = ([r, c, down, over]: [number, number, number, number]) => {
        const row = body.children[r]?.getBoundingClientRect(), x = widths.slice(0, c).reduce((a, b) => a + b, 0)
        return { x: x + over, y: (row?.top ?? origin.bottom) - origin.top + down }
      }
      for (const { from, to, size, src, chart } of pictures) {
        const a = place(from), b = to ? place(to) : { x: a.x + size![0], y: a.y + size![1] }
        const wide = Math.max(1, b.x - a.x), high = Math.max(1, b.y - a.y)
        if (chart) {
          const svg = drawChart(chart, page, wide, high, write, wideIn)
          svg.style.cssText = `position:absolute;left:${a.x}px;top:${a.y}px`
          Object.assign(reach, { x: Math.max(reach.x, b.x), y: Math.max(reach.y, b.y) })
          holder.append(svg)
          continue
        }
        const image = element('img', `left:${a.x}px;top:${a.y}px;width:${wide}px;height:${high}px`) as HTMLImageElement
        image.src = src!
        Object.assign(reach, { x: Math.max(reach.x, b.x), y: Math.max(reach.y, b.y) })
        holder.append(image)
      }

      holder.style.minWidth = `${Math.ceil(reach.x)}px`
      holder.style.minHeight = `${Math.ceil(reach.y)}px`

      // ---- the paper: as it's set up, or on its side if that suits it; all its columns on it
      const setup = one(sheet, 'pageSetup'), edges = one(sheet, 'pageMargins'), edge = (name: string, usually: number) => Math.round((num(edges, name) ?? usually) * 96)
      const margins: [number, number, number, number] = [edge('top', 0.75), edge('right', 0.5), edge('bottom', 0.75), edge('left', 0.5)]
      const [short, long] = PAPERS[num(setup, 'paperSize') ?? 9] ?? PAPERS[9]!, way = setup?.getAttribute('orientation'), width = holder.offsetWidth
      const onSide = way === 'landscape' || (way !== 'portrait' && width > short - margins[1] - margins[3])
      leaves.push({ element: holder, width: onSide ? long : short, height: onSide ? short : long, margins })
    })
  }
  const dressed = await wear(), pen = page.createElement('canvas').getContext('2d')!
  write = (text, font) => dressed.as(written.get(fontKey(font))!, text)
  wideIn = (text, font) => {
    const like = written.get(fontKey(font))
    pen.font = `${font.italic ? 'italic ' : ''}${font.bold ? 'bold ' : ''}${font.size}px ${like?.style.fontFamily || 'sans-serif'}`
    return pen.measureText(text).width
  }
  for (const act of measured) act()
  specimens.remove()
  return leaves
}
