// Pages as a Word document: its writing runs on as Word's own does (headings, lists, columns), set as it was; tables are tables,
// figures and formulas pictures of what's there; line numbers, running titles and page numbers are Word's.
import type { Page } from '../documents'
import { encode } from './encode'
import { alignOf, blocksOf, evened, gutterOf, linesOf, rowsOf, runningOf, standIn, type Align, type Block, type Column, type Line, type Look, type Run } from './layout'
import { drawnOn, fontFor, inks, seenOf, widthIn } from './look'
import { OFFICE, pack, relations, types, xml } from './ooxml'
import { lineNumbers, pieceBox, regionsOf, underlinedOf, underscored, waysIn, type Bracketed, type Cell, type Edge, type Region } from './regions'
import { shapesOf, type Shape } from './shapes'
import { drawPage, getPage, getSource, pageLinks, pageText, type TextPiece } from './source'

const FINE = 220 / 72 // (px for a point, in pictures)
const W = `xmlns:w="${OFFICE}/wordprocessingml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships" xmlns:wp="${OFFICE}/drawingml/2006/wordprocessingDrawing" xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:pic="${OFFICE}/drawingml/2006/picture" xmlns:m="${OFFICE}/officeDocument/2006/math" xmlns:mc="${OFFICE}/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"`
const twips = (pt: number) => Math.round(pt * 20)
const SMALL = '<w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>' // (a paragraph's end is as high as its letters would be: hardly there, it adds nothing to what's drawn)

type Read = { pieces: (TextPiece & { look?: Look })[]; regions: Region[]; lines: Line[]; width: number; height: number; numbers: ReturnType<typeof lineNumbers>; /** there's a rule under its running title */ ruled: boolean }

/** `tables`: they're tables, not pictures of them. Throws what `none` gives if there's nothing on the pages at all. */
export async function toDocx(pages: Page[], tables: boolean, progress: (done: number) => void, signal: AbortSignal, none: () => Error): Promise<Blob> {
  const files: Record<string, string | Blob> = {}, links: string[] = [], pictures = new Map<Region, string>()
  const read: Read[] = []
  for (const [n, page] of pages.entries()) {
    signal.throwIfAborted()
    const source = getSource(page.sourceId)!, own = source.sizes[page.index]!, over = page.over && getSource(page.over.sourceId)
    const size = page.rotation % 180 ? { width: own.height, height: own.width } : own
    const text = await pageText(source, page.index, page.rotation), { long: shapes, images, others } = await shapesOf(await getPage(source, page.index), page.rotation)
    const scale = Math.min(FINE, 4096 / Math.max(own.width, own.height)), draw = (without?: 'text') => drawPage(source, page.index, own.width * scale, signal, page.rotation, without)
    const [whole, bare] = [(await draw())!, (await draw('text'))!]
    // A scan that was read: its text, and not the picture of it (which is all there is besides)
    const unseen = (p: TextPiece) => /glyphless/i.test(p.font), added = over ? await pageText(over, page.over!.index, page.rotation) : []
    const scan = (b: typeof images[number]) => (b.x1 - b.x0) * (b.y1 - b.y0) > size.width * size.height * 0.7
    const found = [...underscored(text, shapes), ...added], all = [...found.filter((p) => !unseen(p)), ...evened(found.filter(unseen), (words) => widthIn('Arial', 1, words))], numbers = lineNumbers(all, size)
    const ink = inks(whole, bare, scale), under = underlinedOf(all, shapes), urls = page.rotation % 360 ? [] : (await pageLinks(source, page.index)).flatMap((l) => (l.url ? l.parts.map((p) => ({ ...p, url: l.url! })) : []))
    const pieces = all.filter((p) => !numbers?.numbers.has(p)).map((p) => {
      const font = fontFor(p.font, p.text), round = Math.round(p.size * 2) / 2, color = p.text.trim() ? (ink({ x: p.x, y: p.y - p.size * 0.8, w: p.width, h: p.size }) ?? '000000') : '', x = (p.x + p.width / 2) / size.width, y = (p.y - p.size * 0.3) / size.height
      const link = urls.find((u) => x > u.left && x < u.left + u.width && y > u.top && y < u.top + u.height)?.url
      const look: Look = { font, size: round, color, underline: under.has(p), link, key: '' }
      return { ...p, look }
    })
    // (a space looks like what's before it)
    let before: Look | undefined
    for (const p of pieces) {
      if (!p.look.color) p.look = before && before.size === p.look.size ? { ...before } : { ...p.look, color: '000000' }
      before = p.look
      p.look.key = Object.values({ ...p.look, key: '' }).join('|')
    }
    // (what's drawn within a scan is only seen in it)
    const scans = pieces.some((p) => p.text.trim()) ? images.filter(scan) : [], within = scans.length ? drawnOn(bare, scale, pieces.filter((p) => p.text.trim()).map(pieceBox)) : { rules: [], art: [], bits: [] }
    const line = (box: typeof images[number]): Shape => ({ steps: [], box, fill: null, fillAlpha: 1, stroke: '#000000', strokeAlpha: 1, lineWidth: 1, dashed: false })
    const seen = seenOf(bare, scale), kept = (list: typeof images) => list.flatMap((b) => (b.x1 - b.x0 > 30 || b.y1 - b.y0 > 30 ? (seen(b) ?? []) : b))
    const { regions: there, rest } = regionsOf(pieces, [...shapes, ...within.rules.map(line)], kept(images.filter((b) => !scans.includes(b))), size, [...kept(others), ...within.art], within.bits)
    const regions = there.map((r): Region => (r.kind === 'table' && !r.plain && !tables ? { kind: 'picture', box: { x0: r.box.x0 - 1, y0: r.box.y0 - 1, x1: r.box.x1 + 1, y1: r.box.y1 + 1 } } : r))
    for (const region of regions) if (region.kind === 'picture') {
      const { box } = region, canvas = document.createElement('canvas'), x = Math.round(box.x0 * scale), y = Math.round(box.y0 * scale)
      canvas.width = Math.max(1, Math.round((box.x1 - box.x0) * scale))
      canvas.height = Math.max(1, Math.round((box.y1 - box.y0) * scale))
      const pen = canvas.getContext('2d')!
      pen.drawImage(whole, -x, -y)
      // (writing right up against it isn't in it)
      for (const p of rest) {
        const b = pieceBox(p), [left, top, right, bottom] = [Math.max(box.x0, b.x0), Math.max(box.y0, b.y0), Math.min(box.x1, b.x1), Math.min(box.y1, b.y1)].map((v) => Math.round(v * scale)) as [number, number, number, number]
        if (p.text.trim() && right > left && bottom > top) pen.drawImage(bare, left, top, right - left, bottom - top, left - x, top - y, right - left, bottom - top)
      }
      const name = `media/image${pictures.size + 1}.png`
      files[`word/${name}`] = await encode(canvas, 'image/png')
      pictures.set(region, name)
    }
    read.push({ pieces: rest, regions, lines: [...linesOf(rest), ...regions.map(standIn)], ...size, numbers, ruled: shapes.some(({ box: b }) => b.y1 - b.y0 < 2.5 && b.x1 - b.x0 > size.width * 0.4 && b.y0 < size.height * 0.08) })
    progress((n + 1) / pages.length)
  }
  if (!read.some((p) => p.lines.length)) throw none()

  // ---- the paper: the first page's, with margins as wide as what's on most pages leaves
  const ruled = read.filter((p) => p.ruled).length > read.length / 2
  const { width, height } = read[0]!, running = runningOf(read), quarter = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 4)] ?? 72
  const blocks = blocksOf(read), bodyOf = (list: Block[]) => list.flatMap((b) => b.lines)
  const full = blocks.map(bodyOf).filter((l) => l.length), clamp = (v: number) => Math.max(28, Math.min(130, v))
  const margin = {
    left: clamp(quarter(full.map((l) => Math.min(...l.map((x) => x.x))))), right: clamp(quarter(full.map((l) => width - Math.max(...l.map((x) => x.right))))),
    top: clamp(quarter(full.map((l) => Math.min(...l.map((x) => (x.region ? x.region.box.y0 : x.y - x.size)))))), bottom: clamp(quarter(full.map((l) => height - Math.max(...l.map((x) => x.y))))),
  }
  const inner = width - margin.left - margin.right

  // ---- writing
  const rels: [string, string, boolean?][] = [['styles', 'styles.xml'], ['numbering', 'numbering.xml'], ['settings', 'settings.xml']]
  const relation = (kind: string, target: string, outside = false) => {
    const at = rels.findIndex((r) => r[0] === kind && r[1] === target)
    return `rId${at < 0 ? rels.push([kind, target, outside]) : at + 1}`
  }
  const runXml = ({ text, bold, italic, shift, look }: Run, heading = false, closer = 0) => {
    const korean = /[가-힣]/.test(text)
    const props = `${look ? `<w:rFonts w:ascii="${look.font}" w:hAnsi="${look.font}" w:eastAsia="${korean ? look.font : '맑은 고딕'}" w:cs="${look.font}"/>` : ''}${bold ? '<w:b/>' : heading ? '<w:b w:val="0"/>' : ''}${italic ? '<w:i/>' : ''}${look && look.color !== '000000' ? `<w:color w:val="${look.color}"/>` : ''}${closer ? `<w:spacing w:val="${closer}"/>` : ''}`
      + `${look ? `<w:sz w:val="${Math.max(2, Math.round(look.size * 2))}"/><w:szCs w:val="${Math.max(2, Math.round(look.size * 2))}"/>` : ''}${look?.underline ? '<w:u w:val="single"/>' : ''}${shift ? `<w:vertAlign w:val="${shift > 0 ? 'superscript' : 'subscript'}"/>` : ''}`
    const run = `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
    if (!look?.link || !text.trim()) return run
    links.push(look.link)
    return `<w:hyperlink r:id="${relation('hyperlink', look.link, true)}">${run}</w:hyperlink>`
  }
  // (one set high or low has the size of what it's by)
  const sized = (runs: Run[]) => {
    const main = [...runs].sort((a, b) => b.text.length - a.text.length).find((r) => !r.shift)?.look?.size
    return runs.map((r) => (r.shift && r.look && main ? { ...r, look: { ...r.look, size: main } } : r))
  }
  const JC: Record<Align, string> = { left: 'left', center: 'center', right: 'right', justify: 'both' }
  /** How much closer letters have to be (twips) for text to have no more lines than it had: the fonts in Word are others, and words aren't divided (`whole`: nor may one be wider than there's room). `wider`: as if they were that much wider, to be sure of it where they're drawn a little differently */
  const closerIn = (runs: Run[], size: number, count: number, room: number, first = 0, whole = false, wider = 1) => {
    const words: { wide: number; letters: number; space: number }[] = [{ wide: 0, letters: 0, space: 0 }]
    for (const r of runs) for (const part of r.text.split(/( )/)) {
      const wide = widthIn(r.look?.font ?? 'Calibri', (r.look?.size ?? size) * (r.shift ? 0.66 : 1), part, r) * wider, word = words.at(-1)!
      if (part === ' ') words.push({ wide: 0, letters: 0, space: wide })
      else Object.assign(word, { wide: word.wide + wide, letters: word.letters + part.length })
    }
    const fits = (by: number) => {
      let lines = 1, x = first
      for (const w of words) {
        const wide = w.wide + w.letters * by, space = w.space + by
        if (whole && wide > room) return false
        if (x > 0 && x + space + wide > room) [lines, x] = [lines + 1, wide]
        else x += (x ? space : 0) + wide
      }
      return lines <= count
    }
    return [0, -1, -2, -3, -4, -6, -8].find((twentieths) => fits(twentieths / 20)) ?? -10
  }
  const closerFor = (block: Block, most: number, column: Column) => {
    if (block.kind === 'region') return 0
    const { lines } = block, rest = lines.length > 1 ? Math.min(...lines.slice(1).map((l) => l.x)) : lines[0]!.x, jc = alignOf(lines, column), set = jc === 'left' || jc === 'justify'
    return closerIn(sized(block.runs), lines[0]!.size, lines.length, most - (set ? Math.min(most * 0.6, Math.max(0, rest - column.x)) : 0) - 3, set ? Math.max(0, lines[0]!.x - rest) : 0, false, 1.02)
  }
  let images = 0
  const picture = (region: Region, most: number, fit: number) => {
    const wide = region.box.x1 - region.box.x0, shrink = Math.min(1, most / wide) * fit, cx = Math.round(wide * shrink * 12700), cy = Math.round((region.box.y1 - region.box.y0) * shrink * 12700), id = ++images
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${id}"/><a:graphic><a:graphicData uri="${OFFICE}/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="${relation('image', pictures.get(region)!)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  /** Lines in big brackets, and what's beside them: one of Word's formulas */
  const formula = (parts: Bracketed[]) => {
    const text = (l: Line) => sized(l.runs).map((r) => {
      const { look } = r, size = Math.max(2, Math.round((look?.size ?? l.size) * 2))
      return `<m:r><m:rPr><m:nor/></m:rPr><w:rPr><w:rFonts w:ascii="${look?.font ?? 'Calibri'}" w:hAnsi="${look?.font ?? 'Calibri'}"/>${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}${look && look.color !== '000000' ? `<w:color w:val="${look.color}"/>` : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><m:t xml:space="preserve">${xml(r.text)}</m:t></m:r>`
    }).join('')
    const big = (l: Line) => `<m:ctrlPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:sz w:val="${Math.max(2, Math.round(l.size * 2))}"/></w:rPr></m:ctrlPr>`
    return `<m:oMath>${parts.map((p) => ('line' in p ? text(p.line) : `<m:d><m:dPr><m:begChr m:val="${p.open}"/><m:endChr m:val="${p.close}"/>${big(p.lines[0]!)}</m:dPr><m:e><m:m><m:mPr><m:rSpRule m:val="3"/><m:rSp m:val="${twips(p.lines.length > 1 ? (p.lines.at(-1)!.y - p.lines[0]!.y) / (p.lines.length - 1) : p.lines[0]!.size * 1.2)}"/><m:mcs><m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs>${big(p.lines[0]!)}</m:mPr>${p.lines.map((l) => `<m:mr><m:e>${text(l)}</m:e></m:mr>`).join('')}</m:m></m:e></m:d>`)).join('')}</m:oMath>`
  }
  const table = (region: Extract<Region, { kind: 'table' }>, most: number, align: Align) => {
    const wide = region.widths.reduce((a, b) => a + b, 0), shrink = Math.min(1, most / wide), widths = region.widths.map((w) => twips(w * shrink))
    const letters = region.rows.flatMap((row) => row.cells.flatMap((c) => c.lines.map((l) => l.size))).sort((a, b) => a - b), pad = Math.min(2, (letters[Math.floor(letters.length / 2)] ?? 10) * 0.15) // (pt beside what's in a cell)
    // (in eighths of a point: the widths Word has)
    const thick = (width: number) => [2, 4, 6, 8, 12, 18, 24, 36, 48].reduce((a, b) => (Math.abs(b - width * 8) < Math.abs(a - width * 8) ? b : a))
    const line = (edge: Edge | undefined, side: string) => (edge ? `<w:${side} w:val="${edge.double ? 'double' : 'single'}" w:sz="${thick(edge.width)}" w:space="0" w:color="${edge.color.slice(1)}"/>` : `<w:${side} w:val="nil"/>`)
    const setAs = waysIn(region)
    const cell = (c: Cell, at: number, x: number) => {
      const across = widths.slice(at, at + c.span).reduce((a, b) => a + b, 0), { way: jc, left, right: after } = setAs(c, at, x)
      // (set in from the line, or further than the others of its column)
      const inset = Math.max(0, Math.min(jc === 'left' ? left : jc === 'right' ? after : 0, across / 20 - Math.max(0, ...c.lines.map((l) => l.right - l.x)) - 2 * pad - 1.5) * shrink - pad), indent = inset > 1 ? `<w:ind w:${jc}="${twips(inset)}"/>` : ''
      // (in the middle, each of its lines is one; else it runs on)
      const rows = rowsOf(c.lines), join = (some: Line[]) => sized(some.flatMap((l, i) => (i ? [{ ...l.runs[0]!, text: ' ' }, ...l.runs] : l.runs)))
      let texts = jc === 'center' ? rows.map(join) : c.lines.length ? [join(c.lines)] : []
      const count = jc === 'center' ? 1 : rows.length, tight = Math.max(0, ...c.lines.map((l) => l.right - l.x)) * shrink > across / 20 - 2 * pad - 1.5, room = across / 20 - (tight ? 0.8 : 2 * pad + 1.5) - (indent ? inset : 0), size = c.lines[0]?.size ?? 10
      const closest = (big = size) => Math.min(0, ...texts.map((runs) => closerIn(runs, big, count, room, 0, true)))
      let closer = closest()
      // (one line that still wouldn't fit is set a little smaller: a second would make the whole table longer)
      if (count === 1 && closer < -size * 0.8) {
        const wide = Math.max(...texts.map((runs) => runs.reduce((n, r) => n + widthIn(r.look?.font ?? 'Calibri', (r.look?.size ?? size) * (r.shift ? 0.66 : 1), r.text, r), 0))), by = Math.max(0.6, Math.min(1, room / wide))
        texts = texts.map((runs) => runs.map((r) => (r.look ? { ...r, look: { ...r.look, size: Math.floor(r.look.size * by * 2) / 2 } } : r)))
        closer = closest(size * by)
      }
      const held = `<w:tcPr><w:tcW w:w="${across}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}${c.merged ? '<w:vMerge/>' : c.down > 1 ? '<w:vMerge w:val="restart"/>' : ''}<w:tcBorders>${line(c.top, 'top')}${line(c.left, 'left')}${line(c.bottom, 'bottom')}${line(c.right, 'right')}</w:tcBorders>${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill.slice(1)}"/>` : ''}${tight ? '<w:tcMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar>' : ''}<w:vAlign w:val="center"/></w:tcPr>`
      // (a formula is as high as it needs to be)
      const leading = c.math ? '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>' : `<w:spacing w:before="0" w:after="0" w:line="${twips(Math.max(6, ...c.lines.map((l) => l.size * 1.12)))}" w:lineRule="exact"/>`
      return `<w:tc>${held}<w:p><w:pPr><w:suppressLineNumbers/>${leading}${indent}<w:jc w:val="${jc}"/>${c.math ? SMALL : ''}</w:pPr>${c.math ? formula(c.math) : texts.map((runs) => runs.map((r) => runXml(r, false, closer)).join('')).join('<w:r><w:br/></w:r>')}</w:p></w:tc>`
    }
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableNormal"/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="${align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'}"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${twips(pad)}" w:type="dxa"/><w:right w:w="${twips(pad)}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + region.rows.map(({ cells, height: high }) => {
        let at = 0, x = region.box.x0
        return `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${twips(high * shrink * 0.97)}" w:hRule="atLeast"/></w:trPr>${cells.map((c) => {
          const made = cell(c, at, x)
          for (let i = 0; i < c.span; i++) x += region.widths[at++]!
          return made
        }).join('')}</w:tr>`
      }).join('') + '</w:tbl><w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>' // (two tables one after another would be one)
  }

  const numberings: number[] = [] // (each list that's numbered starts where it does)
  // Each page starts on a page of its own, and each column where it did: whatever Word makes a little taller or shorter than it was
  // stays within that, rather than pushing a figure that no longer fits on to the next page, and all after it along.
  type Placed = { block: Block; column: Column; columns: 1 | 2; before: number; breaks: 'page' | 'column' | null; /** the page whose first it is */ starts?: number; /** how much smaller its picture is, to fit */ fit: number; /** letters closer together (twips) */ closer: number }
  const placed: Placed[] = []
  const mostOf = (columns: 1 | 2) => (columns === 2 ? (inner - 18) / 2 : inner)
  // Room to spare below, for four lines or so: what comes out longer in Word goes on there. (With one line too many in a column the rest of the page would go
  // on to the next.) It isn't counted on here, and reaches down past the page number, which stays where it is.
  const bottom = Math.min(22, margin.bottom), spare = Math.max(bottom, running.bottom.title || running.bottom.number ? Math.min(36, margin.bottom / 2) + 16 : 0, margin.bottom - 8)
  for (const [n, list] of blocks.entries()) {
    const lines = bodyOf(list), gutter = gutterOf(lines), left = Math.min(...lines.map((l) => l.x)), right = Math.max(...lines.map((l) => l.right))
    const sides = gutter === null ? [] : [lines.filter((l) => l.right <= gutter + 3), lines.filter((l) => l.x >= gutter - 3)].map((s) => ({ x: Math.min(...s.map((l) => l.x)), right: Math.max(...s.map((l) => l.right)) }))
    const topOf = (b: Block) => (b.kind === 'region' ? b.region.box.y0 : b.lines[0]!.y - b.lines[0]!.size), endOf = (b: Block) => (b.kind === 'region' ? b.region.box.y1 : b.lines.at(-1)!.y)
    const sideOf = (b: Block) => (gutter === null || b.lines.some((l) => l.x < gutter - 3 && l.right > gutter + 3) ? 0 : b.lines[0]!.x >= gutter - 3 ? 2 : 1)
    // What stands side by side, band after band: each is one column (all across), or two
    const bands: { columns: 1 | 2; blocks: Block[][] }[] = []
    for (const block of list) {
      const side = sideOf(block), columns = side ? 2 : 1, band = bands.at(-1)
      const into = band?.columns === columns ? band : (bands.push({ columns, blocks: columns === 2 ? [[], []] : [[]] }), bands.at(-1)!)
      into.blocks[side === 2 ? 1 : 0]!.push(block)
    }
    const from = placed.length
    let at = margin.top // (where Word has come to, about)
    for (const [b, band] of bands.entries()) {
      const most = mostOf(band.columns), top = Math.min(...band.blocks.flat().map(topOf)), wanted = Math.max(0, top - at), next = bands.slice(b + 1).flatMap((o) => o.blocks.flat())
      // (as far down as it may go: where what's below it starts, or the page's end)
      const end = next.length ? Math.min(height - spare, Math.min(...next.map(topOf))) : height - spare
      let reached = at
      band.blocks.forEach((blocks, side) => {
        const some = blocks.map((block, i) => {
          const before = i ? Math.max(0, topOf(block) - endOf(blocks[i - 1]!)) : wanted + topOf(block) - top
          const { lines } = block, wide = block.kind === 'region' ? Math.min(1, most / (block.region.box.x1 - block.region.box.x0)) : 1
          const high = block.kind === 'region' ? (block.region.box.y1 - block.region.box.y0) * wide + (block.region.kind === 'table' ? 10 : 6) : endOf(block) - topOf(block) + lines[0]!.size * 0.25
          return { block, before, high }
        })
        // Too high for its place: less room between, then smaller pictures
        const room = Math.max(40, end - at - 2 * Number(!!next.length)), gaps = some.reduce((sum, x) => sum + x.before, 0), solid = some.reduce((sum, x) => sum + x.high, 0)
        const tight = gaps + solid > room ? Math.max(0.25, Math.min(1, (room - solid) / (gaps || 1))) : 1
        const drawn = some.filter((x) => x.block.kind === 'region' && x.block.region.kind === 'picture').reduce((sum, x) => sum + x.high, 0), over = gaps * tight + solid - room
        const fit = over > 0 && drawn ? Math.max(0.6, 1 - over / drawn) : 1
        some.forEach(({ block, before }, i) => placed.push({
          block, column: band.columns === 1 ? { x: left, right } : sides[side]!, columns: band.columns, before: before * tight, fit, closer: closerFor(block, most, band.columns === 1 ? { x: left, right } : sides[side]!),
          breaks: !i && side === 1 ? 'column' : !i && !b && !side && n > 0 && blocks.length ? 'page' : null,
        }))
        reached = Math.max(reached, at + Math.min(room, gaps * tight + solid))
      })
      // (nothing on the left: the page starts with what's on the right)
      if (!b && n > 0 && !band.blocks[0]!.length) placed[placed.length - band.blocks.flat().length]!.breaks = 'page'
      at = reached
    }
    if (placed[from]) placed[from].starts = n
  }

  const paragraph = (placing: Placed, previous: Placed | undefined): string => {
    const { block, column, before, breaks, columns, fit, closer } = placing, most = mostOf(columns), pageBreak = breaks === 'page' && previous?.columns === columns ? '<w:pageBreakBefore/>' : '' // (with other columns, its section starts the page)
    // (in a paragraph of its own, hardly there: in the next one's, Word would want room for a line of that at the end of the full column, and go on to another page without it)
    if (breaks === 'column') return `<w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:br w:type="column"/></w:r></w:p>${paragraph({ ...placing, breaks: null }, previous)}`
    if (block.kind === 'region') {
      const { region } = block, align = alignOf([{ ...block.lines[0]!, size: 10 }], column)
      if (region.kind === 'table') return (breaks || before > 1 ? `<w:p><w:pPr>${pageBreak}<w:suppressLineNumbers/><w:spacing w:before="${twips(before)}" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>` : '') + table(region, most, align)
      if (region.kind === 'rule') return `<w:p><w:pPr>${pageBreak}<w:suppressLineNumbers/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:pBdr><w:spacing w:before="${twips(Math.max(0, before - 3))}" w:after="0" w:line="60" w:lineRule="exact"/><w:ind w:right="${twips(Math.max(0, most - (region.box.x1 - region.box.x0)))}"/></w:pPr></w:p>`
      return `<w:p><w:pPr>${pageBreak}<w:spacing w:before="${twips(Math.max(0, before - 1))}" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="${align === 'left' && region.box.x0 - column.x > 12 ? 'center' : JC[align]}"/>${SMALL}</w:pPr>${picture(region, most, fit)}</w:p>`
    }
    const { lines } = block, first = lines[0]!, jc = alignOf(lines, column), size = first.size
    const leading = lines.length > 1 ? Math.max(size, (lines.at(-1)!.y - first.y) / (lines.length - 1)) : size * 1.2
    const rest = lines.length > 1 ? Math.min(...lines.slice(1).map((l) => l.x)) : first.x, set = (v: number) => (v > 3 ? twips(Math.min(v, most * 0.6)) : 0)
    let style = '', indent = '', runs = sized(block.runs)
    // (in the middle or at the right, where its lines end is part of how it's set)
    const broken = lines.length > 1 && (jc === 'center' || jc === 'right' || block.kind === 'heading')
    if (block.kind === 'heading') style = `<w:pStyle w:val="Heading${block.level}"/><w:keepNext/>`
    if (block.kind === 'item') {
      const number = /^(\d+)\.$/.exec(block.mark), hang = Math.max(10, Math.min(36, (lines.length > 1 ? rest : first.x + size * 1.4) - first.x)), at = set(first.x - column.x)
      indent = `<w:ind w:left="${at + twips(hang)}" w:hanging="${twips(hang)}"/>`
      if (!block.ordered) style = '<w:pStyle w:val="ListParagraph"/>NUM1'
      else if (number) {
        const before = previous?.block
        if (!(before?.kind === 'item' && before.ordered && /^\d+\.$/.test(before.mark) && Number(before.mark.slice(0, -1)) === Number(number[1]) - 1)) numberings.push(Number(number[1]))
        style = `<w:pStyle w:val="ListParagraph"/>NUM${numberings.length + 1}`
      } else runs = [{ ...runs[0]!, text: `${block.mark}\t` }, ...runs] // (a), 1) and the like stay as written
    } else if (jc === 'left' || jc === 'justify') {
      const left = set(rest - column.x), shift = twips(first.x - rest)
      indent = left || Math.abs(shift) > 60 ? `<w:ind w:left="${Math.max(left, shift < -60 ? -shift : 0)}"${shift > 60 ? ` w:firstLine="${shift}"` : shift < -60 ? ` w:hanging="${-shift}"` : ''}/>` : ''
    }
    // (in the order Word wants them: where its number is comes after where it breaks)
    const [, styled = style, num] = /^(.*?)NUM(\d+)$/.exec(style) ?? []
    return `<w:p><w:pPr>${styled}${pageBreak}${num ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>` : ''}<w:spacing w:before="${twips(Math.max(0, before - (leading - size)))}" w:after="0" w:line="${twips(leading)}" w:lineRule="exact"/>${indent}<w:jc w:val="${JC[jc]}"/></w:pPr>${broken ? lines.map((l) => sized(l.runs).map((r) => runXml(r, block.kind === 'heading', closer)).join('')).join('<w:r><w:br/></w:r>') : runs.map((r) => runXml(r, block.kind === 'heading', closer)).join('')}</w:p>`
  }

  // ---- sections: as many columns as there are, changing within a page
  const parts: [string, string][] = [['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering'], ['/word/settings.xml', 'wordprocessingml.settings']]
  const runner = (kind: 'header' | 'footer', { title, number }: ReturnType<typeof runningOf>['top']) => {
    if (!title && !number) return ''
    const field = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
    const line = (l: Line, content: string) => `<w:p><w:pPr>${kind === 'header' && ruled ? '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="auto"/></w:pBdr>' : ''}<w:spacing w:before="0" w:after="0"/><w:jc w:val="${JC[alignOf([l], { x: margin.left, right: width - margin.right })]}"/></w:pPr>${content}</w:p>`
    files[`word/${kind}1.xml`] = `<w:${kind === 'header' ? 'hdr' : 'ftr'} ${W}>${title ? line(title, title.runs.map((r) => runXml({ ...r, look: r.look && { ...r.look, link: undefined } })).join('')) : ''}${number ? line(number, field) : ''}</w:${kind === 'header' ? 'hdr' : 'ftr'}>`
    parts.push([`/word/${kind}1.xml`, `wordprocessingml.${kind}`])
    return `<w:${kind}Reference w:type="default" r:id="${relation(kind, `${kind}1.xml`)}"/>`
  }
  const runners = runner('header', running.top) + runner('footer', running.bottom)
  const numbered = read.filter((p) => p.numbers), again = numbered.length > 1 && numbered.filter((p) => p.numbers!.first <= 1).length > numbered.length / 2
  // Beside columns, the numbers are the paper's: Word's own would be beside each column, over the end of what's in the one before. They're put where they were, page by page.
  const beside = numbered.length > read.length / 2 && placed.filter((p) => p.columns === 2).length > placed.length * 0.3
  const ruler = (page: Read): string => {
    const all = [...(page.numbers?.numbers ?? [])]
    return [all.filter((p) => p.x < page.width / 2), all.filter((p) => p.x > page.width / 2)].map((some) => {
      const down = some.sort((a, b) => a.y - b.y), [first, last] = [down[0], down.at(-1)]
      if (!first || !last || down.length < 2) return ''
      // (one that couldn't be read leaves its line empty)
      const pitches = down.slice(1).map((p, i) => p.y - down[i]!.y).sort((a, b) => a - b), usual = pitches[Math.floor(pitches.length / 2)]!, count = Math.round((last.y - first.y) / usual) + 1, pitch = (last.y - first.y) / (count - 1), texts = Array.from({ length: count }, () => '')
      for (const p of down) texts[Math.round((p.y - first.y) / pitch)] = p.text.trim()
      const id = ++images, emu = (pt: number) => Math.round(pt * 12700), size = Math.round(first.size * 2), wide = Math.max(...down.map((p) => p.width)) + 2, left = Math.min(...down.map((p) => p.x)) - 1, top = first.y - pitch * 0.8, box = `cx="${emu(wide)}" cy="${emu(count * pitch + 2)}"`
      const props = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:color w:val="808080"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`
      return `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(left)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(top)}</wp:posOffset></wp:positionV><wp:extent ${box}/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Line numbers ${id}"/><wp:cNvGraphicFramePr/>`
        + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${box}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="${twips(pitch)}" w:lineRule="exact"/><w:jc w:val="right"/></w:pPr>`
        + `${texts.map((text, i) => `<w:r>${props}${i ? '<w:br/>' : ''}<w:t>${xml(text)}</w:t></w:r>`).join('')}</w:p></w:txbxContent></wps:txbx><wps:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>`
    }).join('')
  }
  const numbers = !beside && numbered.length > read.length / 2 ? `<w:lnNumType w:countBy="${numbered[0]!.numbers!.step}" w:start="${Math.max(0, numbered[0]!.numbers!.first - 1)}" w:restart="${again ? 'newPage' : 'continuous'}"/>` : ''
  const first = read.find((_, i) => blocks[i]!.length), firstNumber = Number(first && running.bottom.number?.text.replace(/\D/g, '')) || 1
  // (a margin below zero is that wide whatever the running title or the page number needs)
  const section = (columns: 1 | 2, start: boolean, onPage: boolean) => `<w:sectPr>${start ? runners : ''}<w:type w:val="${onPage ? 'nextPage' : 'continuous'}"/><w:pgSz w:w="${twips(width)}" w:h="${twips(height)}"${width > height ? ' w:orient="landscape"' : ''}/>`
    + `<w:pgMar w:top="${twips(running.top.title || running.top.number ? -margin.top : margin.top)}" w:right="${twips(margin.right)}" w:bottom="${twips(running.bottom.title || running.bottom.number ? -bottom : bottom)}" w:left="${twips(margin.left)}" w:header="${twips(Math.min(36, margin.top / 2))}" w:footer="${twips(Math.min(36, margin.bottom / 2))}" w:gutter="0"/>${numbers}${start && firstNumber > 1 ? `<w:pgNumType w:start="${firstNumber}"/>` : ''}<w:cols w:num="${columns}" w:space="360"/></w:sectPr>`
  let body = '', start = true, onPage = false // (whether the section being written starts a page)
  placed.forEach((p, i) => {
    const before = placed[i - 1]
    if (before && before.columns !== p.columns) {
      body += `<w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${section(before.columns, start, onPage)}</w:pPr></w:p>`
      start = false
      onPage = p.breaks === 'page'
    }
    const made = paragraph(p, before), numbered = beside && p.starts !== undefined ? ruler(read[p.starts]!) : ''
    // (a table can't have them: a line before it has, hardly there)
    body += !numbered ? made : made.startsWith('<w:tbl>') ? `<w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${numbered}</w:p>${made}` : made.replace('</w:pPr>', () => `</w:pPr>${numbered}`)
  })
  body += section(placed.at(-1)?.columns ?? 1, start, onPage)

  const heading = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`
  const list = (id: number, format: string, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`
  Object.assign(files, {
    '[Content_Types].xml': types(parts, { png: 'image/png' }),
    '_rels/.rels': relations([['officeDocument', 'word/document.xml']]),
    'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': relations(rels),
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="맑은 고딕" w:cs="Calibri"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3, 4, 5, 6].map(heading).join('')}<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style></w:styles>`,
    // (columns stay as they're filled, instead of being made as long as each other; and laid out as by Word today, not as by an old one)
    'word/settings.xml': `<w:settings ${W}><w:compat><w:noColumnBalance/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
    'word/numbering.xml': `<w:numbering ${W}>${list(0, 'bullet', '•')}${list(1, 'decimal', '%1.')}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${numberings.map((from, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${from}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`,
  })
  return pack(files, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
}
