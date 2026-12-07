// Pages as a Word document: its writing runs on as Word's own does (headings, lists, columns), set as it was; tables are tables,
// figures and formulas pictures of what's there; line numbers, running titles and page numbers are Word's.
import type { Page } from '../documents'
import { alignOf, blocksOf, evened, gutterOf, linesOf, runningOf, standIn, type Align, type Block, type Column, type Line, type Look, type Run } from './layout'
import { drawnOn, fontFor, inks, seenOf, widthIn } from './look'
import { OFFICE, pack, relations, types, xml } from './ooxml'
import { lineNumbers, pieceBox, regionsOf, underlinedOf, type Cell, type Region } from './regions'
import { shapesOf, type Shape } from './shapes'
import { drawPage, getPage, getSource, pageLinks, pageText, type TextPiece } from './source'

const FINE = 220 / 72 // (px for a point, in pictures)
const W = `xmlns:w="${OFFICE}/wordprocessingml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships" xmlns:wp="${OFFICE}/drawingml/2006/wordprocessingDrawing" xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:pic="${OFFICE}/drawingml/2006/picture"`
const twips = (pt: number) => Math.round(pt * 20)

type Read = { pieces: (TextPiece & { look?: Look })[]; regions: Region[]; lines: Line[]; width: number; height: number; numbers: ReturnType<typeof lineNumbers>; /** there's a rule under its running title */ ruled: boolean }

/** Throws what `none` gives if there's nothing on them at all */
export async function toDocx(pages: Page[], progress: (done: number) => void, signal: AbortSignal, none: () => Error): Promise<Blob> {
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
    const found = [...text, ...added], all = [...found.filter((p) => !unseen(p)), ...evened(found.filter(unseen), (words) => widthIn('Arial', 1, words))], numbers = lineNumbers(all, size)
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
    const { regions, rest } = regionsOf(pieces, [...shapes, ...within.rules.map(line)], kept(images.filter((b) => !scans.includes(b))), size, [...kept(others), ...within.art], within.bits)
    for (const region of regions) if (region.kind === 'picture') {
      const { box } = region, canvas = document.createElement('canvas'), x = Math.round(box.x0 * scale), y = Math.round(box.y0 * scale)
      canvas.width = Math.max(1, Math.round((box.x1 - box.x0) * scale))
      canvas.height = Math.max(1, Math.round((box.y1 - box.y0) * scale))
      canvas.getContext('2d')!.drawImage(whole, -x, -y)
      const name = `media/image${pictures.size + 1}.png`
      files[`word/${name}`] = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'))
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
  const rels: [string, string, boolean?][] = [['styles', 'styles.xml'], ['numbering', 'numbering.xml']]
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
  /** How much closer letters have to be (twips) for text to have no more lines than it had: the fonts in Word are others, and words aren't divided */
  const closerIn = (runs: Run[], size: number, count: number, room: number, first = 0) => {
    const words: { wide: number; letters: number; space: number }[] = [{ wide: 0, letters: 0, space: 0 }]
    for (const r of runs) for (const part of r.text.split(/( )/)) {
      const wide = widthIn(r.look?.font ?? 'Calibri', (r.look?.size ?? size) * (r.shift ? 0.66 : 1), part, r), word = words.at(-1)!
      if (part === ' ') words.push({ wide: 0, letters: 0, space: wide })
      else Object.assign(word, { wide: word.wide + wide, letters: word.letters + part.length })
    }
    const fits = (by: number) => {
      let lines = 1, x = first
      for (const w of words) {
        const wide = w.wide + w.letters * by, space = w.space + by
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
    return closerIn(sized(block.runs), lines[0]!.size, lines.length, most - (set ? Math.min(most * 0.6, Math.max(0, rest - column.x)) : 0) - 3, set ? Math.max(0, lines[0]!.x - rest) : 0)
  }
  let images = 0
  const picture = (region: Region, most: number, fit: number) => {
    const wide = region.box.x1 - region.box.x0, shrink = Math.min(1, most / wide) * fit, cx = Math.round(wide * shrink * 12700), cy = Math.round((region.box.y1 - region.box.y0) * shrink * 12700), id = ++images
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${id}"/><a:graphic><a:graphicData uri="${OFFICE}/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="${relation('image', pictures.get(region)!)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  const table = (region: Extract<Region, { kind: 'table' }>, most: number, align: Align) => {
    const wide = region.widths.reduce((a, b) => a + b, 0), shrink = Math.min(1, most / wide), widths = region.widths.map((w) => twips(w * shrink))
    const line = (on: boolean, side: string) => `<w:${side} w:val="${on ? 'single' : 'nil'}"${on ? ' w:sz="4" w:space="0" w:color="auto"' : ''}/>`
    // (a column is set as its cells are, taken together)
    const starts = region.widths.map((_, i) => region.box.x0 + region.widths.slice(0, i).reduce((a, b) => a + b, 0))
    const ways = region.widths.map((wide, i) => {
      const cells = region.rows.flatMap(({ cells }) => { let n = 0; return cells.filter((c) => { const mine = n === i && c.span === 1 && c.lines.length > 0; n += c.span; return mine }) }).slice(region.rows.length > 2 ? 1 : 0)
      // (how many of them agree on each)
      const agree = (of: (l: Line) => number) => { const all = cells.map((c) => of(c.lines[0]!)); return Math.max(0, ...all.map((v) => all.filter((o) => Math.abs(o - v) < 0.8).length)) }
      const left = agree((l) => l.x), right = agree((l) => l.right), middle = agree((l) => (l.x + l.right) / 2)
      if (cells.length < 2 || (left === cells.length && right === left)) {
        const l = cells[0]?.lines[0]
        return l && Math.abs(l.x - starts[i]! - (starts[i]! + wide - l.right)) > 4 && l.x - starts[i]! < 8 ? 'left' : 'center'
      }
      return left >= middle && left >= right ? 'left' : right > middle ? 'right' : 'center'
    })
    const cell = (c: Cell, at: number, x: number) => {
      const across = widths.slice(at, at + c.span).reduce((a, b) => a + b, 0), right = x + region.widths.slice(at, at + c.span).reduce((a, b) => a + b, 0)
      // (each line of it a paragraph, unless it runs on)
      const left = c.lines.length ? Math.min(...c.lines.map((l) => l.x)) - x : 0, after = c.lines.length ? right - Math.max(...c.lines.map((l) => l.right)) : 0
      const jc = c.span === 1 ? ways[at]! : Math.abs(left - after) < 12 ? 'center' : left > after ? 'right' : 'left'
      const runs = sized(c.lines.flatMap((l, i) => (i ? [{ ...l.runs[0]!, text: ' ' }, ...l.runs] : l.runs)))
      const closer = c.lines.length ? closerIn(runs, c.lines[0]!.size, new Set(c.lines.map((l) => Math.round(l.y / 3))).size, across / 20 - 5) : 0
      return `<w:tc><w:tcPr><w:tcW w:w="${across}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}<w:tcBorders>${line(c.top, 'top')}${line(c.left, 'left')}${line(c.bottom, 'bottom')}${line(c.right, 'right')}</w:tcBorders>${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill.slice(1)}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`
        + `<w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="${twips(Math.max(6, ...c.lines.map((l) => l.size * 1.12)))}" w:lineRule="exact"/><w:jc w:val="${jc}"/></w:pPr>${runs.map((r) => runXml(r, false, closer)).join('')}</w:p></w:tc>`
    }
    return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="${align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'}"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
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
  type Placed = { block: Block; column: Column; columns: 1 | 2; before: number; breaks: 'page' | 'column' | null; /** how much smaller its picture is, to fit */ fit: number; /** letters closer together (twips) */ closer: number }
  const placed: Placed[] = []
  const mostOf = (columns: 1 | 2) => (columns === 2 ? (inner - 18) / 2 : inner)
  const bottom = Math.max(22, running.bottom.title || running.bottom.number ? Math.min(36, margin.bottom / 2) + 16 : 0, margin.bottom - 44) // (room to spare below)
  const spare = Math.max(bottom, margin.bottom - 8) // (which isn't counted on: what's taller than thought goes there)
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
  }

  const paragraph = ({ block, column, before, breaks, columns, fit, closer }: Placed, previous: Placed | undefined) => {
    const most = mostOf(columns), pageBreak = breaks === 'page' ? '<w:pageBreakBefore/>' : '', next = breaks === 'column' ? '<w:r><w:br w:type="column"/></w:r>' : ''
    if (block.kind === 'region') {
      const { region } = block, align = alignOf([{ ...block.lines[0]!, size: 10 }], column)
      if (region.kind === 'table') return (breaks || before > 1 ? `<w:p><w:pPr>${pageBreak}<w:suppressLineNumbers/><w:spacing w:before="${twips(before)}" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${next}</w:p>` : '') + table(region, most, align)
      if (region.kind === 'rule') return `<w:p><w:pPr>${pageBreak}<w:suppressLineNumbers/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:pBdr><w:spacing w:before="${twips(Math.max(0, before - 3))}" w:after="0" w:line="60" w:lineRule="exact"/><w:ind w:right="${twips(Math.max(0, most - (region.box.x1 - region.box.x0)))}"/></w:pPr>${next}</w:p>`
      return `<w:p><w:pPr>${pageBreak}<w:spacing w:before="${twips(Math.max(0, before - 1))}" w:after="20" w:line="240" w:lineRule="auto"/><w:jc w:val="${align === 'left' && region.box.x0 - column.x > 12 ? 'center' : JC[align]}"/></w:pPr>${next}${picture(region, most, fit)}</w:p>`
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
    return `<w:p><w:pPr>${styled}${pageBreak}${num ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>` : ''}<w:spacing w:before="${twips(Math.max(0, before - (leading - size)))}" w:after="0" w:line="${twips(leading)}" w:lineRule="exact"/>${indent}<w:jc w:val="${JC[jc]}"/></w:pPr>${next}${broken ? lines.map((l) => sized(l.runs).map((r) => runXml(r, block.kind === 'heading', closer)).join('')).join('<w:r><w:br/></w:r>') : runs.map((r) => runXml(r, block.kind === 'heading', closer)).join('')}</w:p>`
  }

  // ---- sections: as many columns as there are, changing within a page
  const parts: [string, string][] = [['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering']]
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
  const numbers = numbered.length > read.length / 2 ? `<w:lnNumType w:countBy="${numbered[0]!.numbers!.step}" w:start="${Math.max(0, numbered[0]!.numbers!.first - 1)}" w:restart="${again ? 'newPage' : 'continuous'}"/>` : ''
  const first = read.find((_, i) => blocks[i]!.length), firstNumber = Number(first && running.bottom.number?.text.replace(/\D/g, '')) || 1
  const section = (columns: 1 | 2, start: boolean) => `<w:sectPr>${start ? runners : ''}<w:type w:val="continuous"/><w:pgSz w:w="${twips(width)}" w:h="${twips(height)}"${width > height ? ' w:orient="landscape"' : ''}/>`
    + `<w:pgMar w:top="${twips(margin.top)}" w:right="${twips(margin.right)}" w:bottom="${twips(bottom)}" w:left="${twips(margin.left)}" w:header="${twips(Math.min(36, margin.top / 2))}" w:footer="${twips(Math.min(36, margin.bottom / 2))}" w:gutter="0"/>${numbers}${start && firstNumber > 1 ? `<w:pgNumType w:start="${firstNumber}"/>` : ''}<w:cols w:num="${columns}" w:space="360"/></w:sectPr>`
  let body = '', start = true
  placed.forEach((p, i) => {
    const before = placed[i - 1]
    if (before && before.columns !== p.columns) {
      body += `<w:p><w:pPr><w:suppressLineNumbers/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${section(before.columns, start)}</w:pPr></w:p>`
      start = false
    }
    body += paragraph(p, before)
  })
  body += section(placed.at(-1)?.columns ?? 1, start)

  const heading = (n: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`
  const list = (id: number, format: string, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`
  Object.assign(files, {
    '[Content_Types].xml': types(parts, { png: 'image/png' }),
    '_rels/.rels': relations([['officeDocument', 'word/document.xml']]),
    'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': relations(rels),
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="맑은 고딕" w:cs="Calibri"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3, 4, 5, 6].map(heading).join('')}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${W}>${list(0, 'bullet', '•')}${list(1, 'decimal', '%1.')}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${numberings.map((from, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${from}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`,
  })
  return pack(files, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
}
