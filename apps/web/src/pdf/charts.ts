// Charts in Excel workbooks, drawn as they're described there (see xlsx.ts): bars, lines, areas, pies, points and nets. What's drawn
// in three dimensions is drawn flat; of other kinds (maps, funnels, surfaces) there's the frame, the title and the legend.
import { format } from 'numfmt'
import { t } from '../i18n'

const all = (from: Document | Element | null | undefined, name: string) => [...(from?.getElementsByTagNameNS('*', name) ?? [])]
const one = (from: Document | Element | null | undefined, name: string) => from?.getElementsByTagNameNS('*', name)[0]
/** (right under it, not further down) */
const child = (from: Element | null | undefined, name: string) => [...(from?.children ?? [])].find((c) => c.localName === name)
const val = (from: Element | null | undefined, name: string) => child(from, name)?.getAttribute('val') ?? undefined
const number = (from: Element | null | undefined, name: string) => { const v = val(from, name); return v === undefined || v === '' ? undefined : Number(v) }
const isOn = (from: Element | null | undefined, name: string, missing = false) => { const e = child(from, name); return e ? !/^(0|false)$/.test(e.getAttribute('val') ?? '1') : missing }

/** A cell's value: the number, if it's one, and how it's written */
export type Cell = { text: string; value: number | null; format: string }
export type Around = {
  /** the theme's colours, as they're in it: dark, light, dark, light, then six for series */
  scheme: string[]
  /** the cells a formula names */
  cells: (formula: string) => Promise<Cell[]>
}

type Font = { size: number; bold: boolean; italic: boolean; color: string; family?: string }
type Line = { color: string; width: number; dash?: string } | null
type Labels = { value: boolean; percent: boolean; category: boolean; series: boolean; format?: string; place?: string; font: Font } | null
type Series = { name: string; categories: Cell[]; values: Cell[]; xs: Cell[]; sizes: Cell[]; fill: string | null; line: Line; points: Map<number, { fill: string | null; line: Line; out: number }>; marker: { symbol: string; size: number; fill: string | null; line: Line } | null; smooth: boolean; labels: Labels; index: number }
type Axis = { id: string; kind: string; gone: boolean; at: string; min?: number; max?: number; unit?: number; log?: number; backwards: boolean; grid: Line; line: Line; title: Title; format?: string; linked: boolean; labels: boolean; skip?: number; turn?: number; font: Font; crosses: string }
type Title = { text: string; font: Font } | null
type Group = { kind: 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'radar' | 'other'; level: boolean; stacked: boolean; percent: boolean; gap: number; overlap: number; hole: number; start: number; filled: boolean; series: Series[]; axes: string[] }
export type Chart = { title: Title; fill: string | null; frame: Line; plot: { fill: string | null; line: Line; place?: [number, number, number, number] }; legend: { at: string; font: Font; without: Set<number>; over: boolean } | null; groups: Group[]; axes: Axis[]; blanks: string; texts: { font: Font; text: string }[] }

const PX = 96 / 72
const SIDE = 8

export async function readChart(file: Document, { scheme, cells }: Around): Promise<Chart> {
  const space = file.documentElement, chart = one(space, 'chart'), area = one(chart, 'plotArea')
  const NAMES = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'], SAME: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
  const themed = (name: string) => scheme[NAMES.indexOf(SAME[name] ?? name)]

  /** The colour in a fill; null: it has none, undefined: it isn't said */
  const colorIn = (fill: Element | null | undefined): string | null | undefined => {
    if (child(fill, 'noFill')) return null
    const holder = child(fill, 'solidFill') ?? one(child(fill, 'gradFill'), 'gs') ?? child(child(fill, 'pattFill'), 'fgClr'), c = holder?.firstElementChild
    if (!c) return undefined
    const base = c.localName === 'schemeClr' ? themed(c.getAttribute('val')!) : c.localName === 'sysClr' ? c.getAttribute('lastClr') : c.localName === 'prstClr' ? PRESET[c.getAttribute('val')!] : c.getAttribute('val')
    return base ? changed(base, c) : undefined
  }
  const lineIn = (shape: Element | undefined, usual: Line): Line => {
    const ln = child(shape, 'ln')
    if (!ln) return usual
    const color = colorIn(ln), width = ln.getAttribute('w')
    if (color === null) return null
    if (color === undefined && !usual) return width ? { color: '#000', width: Number(width) / 9525 } : null
    return { color: color ?? usual!.color, width: width ? Math.max(0.5, Number(width) / 9525) : (usual?.width ?? 1), dash: { sysDot: '1 2', sysDash: '3 2', dash: '4 3', dot: '1 3', lgDash: '8 3', dashDot: '4 3 1 3', lgDashDot: '8 3 1 3', lgDashDotDot: '8 3 1 3 1 3', sysDashDot: '3 2 1 2' }[val(ln, 'prstDash') ?? ''] }
  }
  const fontIn = (holder: Element | null | undefined, usual: Font): Font => {
    let font = usual
    for (const look of [one(holder, 'defRPr'), one(holder, 'rPr')]) {
      if (!look) continue
      const color = colorIn(look), size = look.getAttribute('sz'), b = look.getAttribute('b'), i = look.getAttribute('i'), face = child(look, 'latin')?.getAttribute('typeface')
      font = { size: size ? (Number(size) / 100) * PX : font.size, bold: b ? b === '1' || b === 'true' : font.bold, italic: i ? i === '1' || i === 'true' : font.italic, color: color ?? font.color, family: face && !face.startsWith('+') ? face : font.family }
    }
    return font
  }
  const usual = fontIn(child(space, 'txPr'), { size: 10 * PX, bold: false, italic: false, color: '#404040' })
  const said = (text: Element | undefined) => all(text, 'p').map((p) => all(p, 't').map((t) => t.textContent).join('')).join('\n')

  /** The numbers or names something refers to: from the note the file has of them, or else the cells themselves */
  const dataOf = async (holder: Element | undefined): Promise<Cell[]> => {
    const ref = holder?.firstElementChild
    if (!ref) return []
    const kept = /Lit$/.test(ref.localName) ? ref : child(ref, 'strCache') ?? child(ref, 'numCache') ?? child(child(ref, 'multiLvlStrCache'), 'lvl'), formula = child(ref, 'f')?.textContent
    const points = all(kept, 'pt')
    if (!points.length) return formula ? cells(formula) : []
    const numbers = /^num/.test(kept!.localName), usually = child(kept, 'formatCode')?.textContent ?? 'General', count = Number(val(kept, 'ptCount') ?? val(child(ref, 'multiLvlStrCache'), 'ptCount') ?? points.length)
    const list: Cell[] = Array.from({ length: Math.min(count, 10000) }, () => ({ text: '', value: null, format: usually }))
    for (const p of points) {
      const i = Number(p.getAttribute('idx')), text = child(p, 'v')?.textContent ?? '', code = p.getAttribute('formatCode') ?? usually, value = numbers && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : null
      if (list[i]) list[i] = { text: value === null ? text : written(value, code), value, format: code }
    }
    // (the note often leaves out how they're written: dates would be numbers)
    if (numbers && formula && list.every((c) => c.format === 'General')) (await cells(formula)).forEach((cell, i) => { if (list[i]?.value === cell.value && cell.value !== null) list[i] = cell })
    return list
  }
  const titleOf = async (e: Element | undefined, font: Font, instead = ''): Promise<Title> => {
    if (!e) return null
    const tx = child(e, 'tx'), rich = child(tx, 'rich'), text = rich ? said(rich) : child(tx, 'strRef') ? (await dataOf(tx))[0]?.text : instead
    return text?.trim() ? { text, font: fontIn(rich ?? child(e, 'txPr'), font) } : null
  }

  const groups: Group[] = []
  const palette = (i: number) => {
    const base = scheme[4 + (i % 6)] ?? '4472C4', round = Math.floor(i / 6) % 4
    return round ? changed(base, null, [[0.6, 0], [0.8, 0.2], [0.8, 0]][round - 1] as [number, number]) : `#${base}`
  }
  for (const g of area?.children ?? []) {
    const kind = g.localName.replace(/3?D?Chart$/, '')
    if (!/Chart$/.test(g.localName)) continue
    const is: Group['kind'] = { bar: 'bar', line: 'line', stock: 'line', area: 'area', pie: 'pie', ofPie: 'pie', doughnut: 'pie', scatter: 'scatter', bubble: 'scatter', radar: 'radar' }[kind] as Group['kind'] ?? 'other'
    const grouping = val(g, 'grouping'), one_ = all(g, 'ser').length === 1, vary = isOn(g, 'varyColors', is === 'pie') && (is === 'pie' || (one_ && is === 'bar')), style = val(g, is === 'radar' ? 'radarStyle' : 'scatterStyle')
    const group: Group = {
      kind: is, level: val(g, 'barDir') === 'bar', stacked: grouping === 'stacked' || grouping === 'percentStacked', percent: grouping === 'percentStacked', gap: number(g, 'gapWidth') ?? 150,
      overlap: number(g, 'overlap') ?? (/tacked/.test(grouping ?? '') ? 100 : 0), hole: kind === 'doughnut' ? (number(g, 'holeSize') ?? 50) / 100 : 0, start: number(g, 'firstSliceAng') ?? 0, filled: style === 'filled', series: [], axes: [...g.children].filter((c) => c.localName === 'axId').map((c) => c.getAttribute('val')!),
    }
    const labelsIn = (e: Element | undefined): Labels => {
      const l = child(e, 'dLbls')
      if (!l || isOn(l, 'delete')) return null
      const on = { value: isOn(l, 'showVal'), percent: isOn(l, 'showPercent'), category: isOn(l, 'showCatName'), series: isOn(l, 'showSerName') }, code = child(l, 'numFmt')
      return Object.values(on).some(Boolean) ? { ...on, place: val(l, 'dLblPos'), format: code && !/^(1|true)$/.test(code.getAttribute('sourceLinked') ?? '') ? (code.getAttribute('formatCode') ?? undefined) : undefined, font: fontIn(child(l, 'txPr'), { ...usual, size: Math.min(usual.size, 9 * PX) }) } : null
    }
    for (const s of [...g.children].filter((c) => c.localName === 'ser')) {
      const index = number(s, 'idx') ?? group.series.length, shape = child(s, 'spPr'), own = palette(index), drawn = colorIn(shape), tx = child(s, 'tx'), lines = is === 'line' || is === 'scatter' || (is === 'radar' && !group.filled)
      const color = (lines ? lineIn(shape, null)?.color : drawn) ?? own, marks = child(s, 'marker'), symbol = val(marks, 'symbol')
      const points = new Map<number, { fill: string | null; line: Line; out: number }>(), values = await dataOf(child(s, 'val') ?? child(s, 'yVal'))
      if (vary) values.forEach((_, i) => points.set(i, { fill: palette(i), line: lineIn(shape, is === 'pie' ? { color: '#fff', width: 1 } : null), out: number(s, 'explosion') ?? 0 }))
      for (const p of [...s.children].filter((c) => c.localName === 'dPt')) {
        const i = number(p, 'idx')!, look = child(p, 'spPr'), before = points.get(i)
        points.set(i, { fill: colorIn(look) === undefined ? (before?.fill ?? color) : colorIn(look)!, line: lineIn(look, before?.line ?? null), out: number(p, 'explosion') ?? before?.out ?? 0 })
      }
      const shown = symbol ? symbol !== 'none' : is === 'scatter' ? !/^(line|smooth)$/.test(style ?? '') : is === 'line' ? isOn(g, 'marker') && kind !== 'stock' : is === 'radar' && style === 'marker'
      group.series.push({
        name: (tx && (child(tx, 'strRef') ? (await dataOf(tx))[0]?.text : child(tx, 'v')?.textContent)) || `Series${index + 1}`, categories: await dataOf(child(s, 'cat')), values, xs: await dataOf(child(s, 'xVal')), sizes: await dataOf(child(s, 'bubbleSize')),
        fill: drawn === undefined ? own : drawn, line: lines ? (kind === 'bubble' || style === 'marker' && is === 'scatter' ? null : lineIn(shape, kind === 'stock' ? null : { color: own, width: 2.5 })) : lineIn(shape, null), points, index,
        marker: shown ? { symbol: !symbol || symbol === 'auto' ? ['circle', 'square', 'diamond', 'triangle'][index % 4]! : symbol, size: (number(marks, 'size') ?? 5) * PX, fill: colorIn(child(marks, 'spPr')) === undefined ? color : colorIn(child(marks, 'spPr'))!, line: lineIn(child(marks, 'spPr'), null) } : null,
        smooth: isOn(s, 'smooth', false) || /^smooth/.test(style ?? ''), labels: child(s, 'dLbls') ? labelsIn(s) : labelsIn(g),
      })
    }
    groups.push(group)
  }

  const axes: Axis[] = []
  for (const a of area?.children ?? []) {
    if (!/Ax$/.test(a.localName) || a.localName === 'serAx') continue
    const scaling = child(a, 'scaling'), code = child(a, 'numFmt'), grid = child(a, 'majorGridlines'), turn = one(child(a, 'txPr'), 'bodyPr')?.getAttribute('rot')
    axes.push({
      id: val(a, 'axId')!, kind: a.localName, gone: isOn(a, 'delete'), at: val(a, 'axPos') ?? 'l', min: number(scaling, 'min'), max: number(scaling, 'max'), log: number(scaling, 'logBase'), unit: number(a, 'majorUnit'), backwards: val(scaling, 'orientation') === 'maxMin',
      grid: grid ? lineIn(child(grid, 'spPr'), { color: '#d9d9d9', width: 1 }) : null, line: lineIn(child(a, 'spPr'), { color: '#bfbfbf', width: 1 }), title: await titleOf(child(a, 'title'), { ...usual, bold: false }), format: code?.getAttribute('formatCode') ?? undefined, linked: !code || /^(1|true)$/.test(code.getAttribute('sourceLinked') ?? ''),
      labels: val(a, 'tickLblPos') !== 'none', skip: number(a, 'tickLblSkip'), turn: turn && Math.abs(Number(turn)) <= 5400000 ? Number(turn) / 60000 : undefined, font: fontIn(child(a, 'txPr'), { ...usual, size: Math.min(usual.size, 10 * PX) }), crosses: val(a, 'crosses') ?? 'autoZero',
    })
  }

  const legend = child(chart, 'legend'), series = groups.flatMap((g) => g.series), shape = child(space, 'spPr'), plot = child(area, 'spPr'), layout = one(child(area, 'layout'), 'manualLayout')
  const title = isOn(chart, 'autoTitleDeleted') && !child(chart, 'title') ? null : await titleOf(child(chart, 'title') ?? (series.length === 1 ? chart?.ownerDocument.createElement('title') : undefined), { ...usual, size: 14 * PX }, series.length === 1 ? series[0]!.name : '')
  const placed = layout && ['x', 'y', 'w', 'h'].map((n) => number(layout, n))
  const found: Chart = {
    title, groups, axes, fill: colorIn(shape) === undefined ? '#fff' : colorIn(shape)!, frame: lineIn(shape, { color: '#d9d9d9', width: 1 }), blanks: val(chart, 'dispBlanksAs') ?? 'gap',
    plot: { fill: colorIn(plot) ?? null, line: lineIn(plot, null), place: placed && val(layout, 'layoutTarget') === 'inner' && placed.every((v) => v !== undefined) ? (placed as [number, number, number, number]) : undefined },
    legend: legend ? { at: val(legend, 'legendPos') ?? 'r', font: fontIn(child(legend, 'txPr'), { ...usual, size: Math.min(usual.size, 10 * PX) }), over: isOn(legend, 'overlay'), without: new Set([...legend.children].filter((c) => c.localName === 'legendEntry' && isOn(c, 'delete')).map((c) => number(c, 'idx')!)) } : null, texts: [],
  }
  // Everything that may be written in it, for its letters to be there (numbers are only worked out once it's drawn)
  const add = (font: Font, ...texts: string[]) => found.texts.push({ font, text: texts.join(' ') })
  const digits = '0123456789.,-−+%()/:$₩€£¥ E'
  if (title) add(title.font, title.text)
  if (found.legend) add(found.legend.font, ...series.flatMap((s) => [s.name, ...s.categories.map((c) => c.text)]), digits)
  for (const a of axes) {
    if (a.title) add(a.title.font, a.title.text)
    add(a.font, digits, ...series.flatMap((s) => [...s.categories, ...s.values.slice(0, 50), ...s.xs.slice(0, 50)].map((c) => c.text)), written(1234.5, a.format ?? 'General'), ...Array.from({ length: 12 }, (_, i) => written(45292 + 31 * i, a.format ?? 'General')))
  }
  for (const s of series) if (s.labels) add(s.labels.font, digits, s.name, ...[...s.categories, ...s.values].map((c) => c.text), ...s.values.map((v) => (v.value === null ? '' : written(v.value, s.labels!.format ?? v.format))))
  add(usual, t('chartUnknown'), digits, ...series.map((s) => s.name), ...series.flatMap((s) => s.categories.map((c) => c.text)))
  return found
}

const PRESET: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', orange: 'FFA500', purple: '800080', gray: '808080', grey: '808080', ltGray: 'D3D3D3', dkGray: 'A9A9A9', cyan: '00FFFF', magenta: 'FF00FF', brown: 'A52A2A', navy: '000080', teal: '008080', pink: 'FFC0CB' }

/** A colour made lighter, darker or thinner, as an element (or two numbers: how much of its light stays, and how much is added) says */
function changed(hex: string, by: Element | null, light?: [number, number]): string {
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number], alpha = 1
  const part = (name: string) => { const v = val(by, name); return v === undefined ? undefined : Number(v) / 100000 }
  const mod = light?.[0] ?? part('lumMod') ?? 1, off = light?.[1] ?? part('lumOff') ?? 0
  if (mod !== 1 || off) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4, l2 = Math.max(0, Math.min(1, l * mod + off)), c = (1 - Math.abs(2 * l2 - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = l2 - c / 2
    ;[r, g, b] = ([[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.min(5, Math.floor(h))]!.map((v) => v + m)) as [number, number, number]
  }
  const tint = part('tint'), shade = part('shade')
  if (tint !== undefined) [r, g, b] = [r, g, b].map((v) => v * tint + 1 - tint) as [number, number, number]
  if (shade !== undefined) [r, g, b] = [r, g, b].map((v) => v * shade) as [number, number, number]
  alpha = part('alpha') ?? 1
  const bytes = [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255))
  return alpha < 1 ? `rgba(${bytes.join(', ')}, ${alpha})` : `#${bytes.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

export function written(value: number, code: string): string {
  try {
    return String(format(code, code === 'General' ? Number(value.toPrecision(10)) : value, { nbsp: false })).trim()
  } catch {
    return String(value)
  }
}

/** A scale's ends and steps, as round as Excel has them */
function scaleOf(values: number[], axis: Axis, room: number, percent: boolean) {
  if (axis.log) {
    const seen = values.filter((v) => v > 0), base = axis.log, low = axis.min ?? base ** Math.floor(Math.log(Math.min(...seen, 1)) / Math.log(base)), high = axis.max ?? base ** Math.ceil(Math.log(Math.max(...seen, base)) / Math.log(base) - 1e-9), steps: number[] = []
    for (let v = low; v <= high * 1.0001 && steps.length < 50; v *= base) steps.push(v)
    return { low, high, steps, part: (v: number) => Math.log(Math.max(v, low) / low) / Math.log(high / low) }
  }
  let min = values.length ? Math.min(...values) : 0, max = values.length ? Math.max(...values) : 1
  if (min === max) [min, max] = [Math.min(min, 0), Math.max(max, 0) || 1]
  const near = min > 0 && (max - min) / max < 1 / 6, far = max < 0 && (max - min) / -min < 1 / 6
  let low = percent ? (min < 0 ? -1 : 0) : axis.min ?? (min >= 0 ? (near ? min - (max - min) / 2 : 0) : min - (max - min) * 0.05), high = percent ? (max > 0 ? 1 : 0) : axis.max ?? (max <= 0 ? (far ? max + (max - min) / 2 : 0) : max + (max - Math.min(min, low)) * 0.05)
  if (high <= low) high = low + 1
  const rough = (high - low) / Math.max(1, Math.min(10, Math.floor(room / 26))), ten = 10 ** Math.floor(Math.log10(rough)), unit = axis.unit && (high - low) / axis.unit < 200 ? axis.unit : [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= rough * 0.999)!
  if (!percent && axis.min === undefined) low = Math.floor(low / unit + 1e-9) * unit
  if (!percent && axis.max === undefined) high = Math.ceil(high / unit - 1e-9) * unit
  const steps: number[] = []
  for (let i = 0; low + i * unit <= high + unit * 1e-6; i++) steps.push(Number((low + i * unit).toPrecision(12)))
  return { low, high, steps, part: (v: number) => (v - low) / (high - low) }
}
type Scale = ReturnType<typeof scaleOf>

type Box = { left: number; top: number; right: number; bottom: number }
/** Draws it, `width` by `height` px; `dress` has a text written in fonts that can go into a PDF, and says how wide it is */
export function drawChart(chart: Chart, page: Document, width: number, height: number, dress: (text: SVGTextElement, font: Font) => void, wide: (text: string, font: Font) => number): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg', svg = page.createElementNS(NS, 'svg')
  const put = (name: string, how: Record<string, string | number | undefined | null>, into: Element = svg) => {
    const e = page.createElementNS(NS, name)
    for (const [k, v] of Object.entries(how)) if (v !== undefined && v !== null) e.setAttribute(k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : v)
    into.append(e)
    return e
  }
  const stroke = (line: Line) => ({ stroke: line?.color ?? 'none', 'stroke-width': line?.width, 'stroke-dasharray': line?.dash })
  const write = (text: string, x: number, y: number, font: Font, anchor: 'start' | 'middle' | 'end' = 'start', turn = 0) => {
    text.split('\n').forEach((line, i, lines) => {
      if (!line.trim()) return
      const e = put('text', { x, y: y + (i - (lines.length - 1) / 2) * font.size * 1.2 + font.size * 0.35, 'text-anchor': anchor, fill: font.color, 'font-size': font.size, 'font-weight': font.bold ? 'bold' : undefined, 'font-style': font.italic ? 'italic' : undefined, transform: turn ? `rotate(${turn} ${x} ${y})` : undefined }) as SVGTextElement
      e.textContent = line.trim().replace(/\s+/g, ' ')
      dress(e, font)
    })
  }
  /** Cut short where there's no room for it */
  const short = (text: string, font: Font, room: number) => {
    if (wide(text, font) <= room) return text
    let cut = text
    while (cut.length > 1 && wide(`${cut}...`, font) > room) cut = cut.slice(0, -1)
    return `${cut.trimEnd()}...`
  }
  svg.style.display = 'block'
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const edge = (chart.frame?.width ?? 0) / 2
  put('rect', { x: edge, y: edge, width: Math.max(0, width - 2 * edge), height: Math.max(0, height - 2 * edge), fill: chart.fill ?? 'none', ...stroke(chart.frame) })
  const room: Box = { left: SIDE + 2, top: SIDE, right: width - SIDE - 2, bottom: height - SIDE }

  if (chart.title) {
    const { text, font } = chart.title, lines = text.split('\n').flatMap((line) => wrapped(line, (t) => wide(t, font) <= width - 4 * SIDE)), high = lines.length * font.size * 1.2
    write(lines.join('\n'), width / 2, room.top + high / 2, font, 'middle')
    room.top += high + SIDE
  }

  const { groups } = chart, series = groups.flatMap((g) => g.series), round = groups.length > 0 && groups.every((g) => g.kind === 'pie')
  if (chart.legend && series.length) {
    const { at, font, without, over } = chart.legend, swatch = font.size * 0.6
    const kindOf = (s: Series) => groups.find((g) => g.series.includes(s))!.kind
    const byPoint = round || (series.length === 1 && groups[0]!.kind === 'bar' && series[0]!.points.size === series[0]!.values.length && series[0]!.points.size > 1)
    const entries = (byPoint ? series[0]!.values.map((_, i) => ({ text: series[0]!.categories[i]?.text || String(i + 1), fill: series[0]!.points.get(i)?.fill ?? series[0]!.fill, line: null as Line, marker: null as Series['marker'] }))
      : series.map((s) => ({ text: s.name, fill: /^(line|scatter)$/.test(kindOf(s)) || (kindOf(s) === 'radar' && s.line) ? null : s.fill, line: s.line, marker: s.marker }))).filter((_, i) => !without.has(i))
    const long = (e: (typeof entries)[number]) => (e.fill ? swatch : 2.2 * font.size) + 5
    const entry = (e: (typeof entries)[number], x: number, y: number, most: number) => {
      if (e.fill) put('rect', { x, y: y - swatch / 2, width: swatch, height: swatch, fill: e.fill })
      else {
        if (e.line) put('line', { x1: x, y1: y, x2: x + 2.2 * font.size, y2: y, ...stroke(e.line) })
        if (e.marker) mark(e.marker, x + 1.1 * font.size, y)
      }
      write(short(e.text, font, most), x + long(e), y, font)
    }
    if (at === 'b' || at === 't') {
      const rows: { e: (typeof entries)[number]; w: number }[][] = [[]], most = room.right - room.left
      for (const e of entries) {
        const w = Math.min(most, long(e) + wide(e.text, font) + 14)
        if (rows.at(-1)!.length && rows.at(-1)!.reduce((n, r) => n + r.w, w) > most + 14) rows.push([])
        rows.at(-1)!.push({ e, w })
      }
      const step = font.size * 1.45, kept = rows.slice(0, Math.max(1, Math.floor((height * 0.35) / step))), high = kept.length * step
      kept.forEach((row, i) => {
        let x = width / 2 - (row.reduce((n, r) => n + r.w, 0) - 14) / 2
        const y = (at === 'b' ? room.bottom - high : room.top) + (i + 0.5) * step
        for (const { e, w } of row) {
          entry(e, x, y, w)
          x += w
        }
      })
      if (!over) room[at === 'b' ? 'bottom' : 'top'] += (at === 'b' ? -1 : 1) * (high + 4)
    } else {
      const w = Math.min(width * 0.4, Math.max(0, ...entries.map((e) => long(e) + wide(e.text, font)))), step = Math.max(font.size * 1.15, Math.min(font.size * 1.6, (room.bottom - room.top) / entries.length)), kept = entries.slice(0, Math.max(1, Math.floor((room.bottom - room.top) / step)))
      const x = at === 'l' ? room.left : room.right - w, top = at === 'tr' ? room.top : (room.top + room.bottom - kept.length * step) / 2
      kept.forEach((e, i) => entry(e, x, top + (i + 0.5) * step, w - long(e)))
      if (!over) room[at === 'l' ? 'left' : 'right'] += (at === 'l' ? 1 : -1) * (w + SIDE)
    }
  }

  function mark({ symbol, size, fill, line }: NonNullable<Series['marker']>, x: number, y: number) {
    const r = size / 2, look = { fill: fill ?? 'none', ...stroke(line) }
    if (symbol === 'square') put('rect', { x: x - r, y: y - r, width: size, height: size, ...look })
    else if (symbol === 'diamond') put('path', { d: `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`, ...look })
    else if (symbol === 'triangle') put('path', { d: `M${x} ${y - r}L${x + r} ${y + r}L${x - r} ${y + r}Z`, ...look })
    else if (symbol === 'x' || symbol === 'star' || symbol === 'plus') put('path', { d: symbol === 'plus' ? `M${x - r} ${y}h${size}M${x} ${y - r}v${size}` : `M${x - r} ${y - r}l${size} ${size}M${x + r} ${y - r}l${-size} ${size}${symbol === 'star' ? `M${x} ${y - r}v${size}` : ''}`, fill: 'none', stroke: line?.color ?? fill ?? '#000', 'stroke-width': line?.width ?? 1 })
    else if (symbol === 'dash' || symbol === 'dot') put('rect', { x: x - r, y: y - r / 4, width: symbol === 'dash' ? size : r, height: r / 2, ...look })
    else put('circle', { cx: x, cy: y, r, ...look })
  }
  const labelOf = (s: Series, i: number, sum?: number) => {
    const l = s.labels!, v = s.values[i]!
    return [l.series && s.name, l.category && s.categories[i]?.text, l.value && v.value !== null && written(v.value, l.format ?? v.format), l.percent && sum && v.value !== null && written(v.value / sum, l.format && /%/.test(l.format) ? l.format : '0%')].filter(Boolean).join(l.category && !l.value ? '\n' : ', ')
  }
  const later: (() => void)[] = [] // (what's written over it all)
  const middle = { x: (room.left + room.right) / 2, y: (room.top + room.bottom) / 2 }

  if (!groups.length || groups.some((g) => g.kind === 'other')) {
    write(t('chartUnknown'), middle.x, middle.y, chart.texts.at(-1)!.font, 'middle')
    return svg
  }

  if (round) {
    const group = groups[0]!, outside = group.series.some((s) => s.labels && s.labels.place === 'outEnd'), big = Math.max(...group.series.flatMap((s) => [...s.points.values()].map((p) => p.out)), 0) / 100
    const radius = Math.max(4, (Math.min(room.right - room.left, room.bottom - room.top) / 2 - (outside ? 22 : 2)) / (1 + big)), rings = group.hole ? group.series : group.series.slice(0, 1), thick = (radius * (1 - group.hole)) / rings.length
    rings.forEach((s, k) => {
      const outer = group.hole ? radius * group.hole + thick * (k + 1) : radius, inner = group.hole ? outer - thick : 0, sum = s.values.reduce((n, v) => n + Math.abs(v.value ?? 0), 0)
      let from = (group.start * Math.PI) / 180
      s.values.forEach((v, i) => {
        const part = Math.abs(v.value ?? 0) / (sum || 1), to = from + part * 2 * Math.PI, half = (from + to) / 2, p = s.points.get(i), away = ((p?.out ?? 0) / 100) * radius
        if (!part) return
        const cx = middle.x + Math.sin(half) * away, cy = middle.y - Math.cos(half) * away, at = (angle: number, r: number) => `${(cx + Math.sin(angle) * r).toFixed(2)} ${(cy - Math.cos(angle) * r).toFixed(2)}`, large = part > 0.5 ? 1 : 0
        const full = part > 0.9999, mid = from + Math.PI
        const d = full ? `M${at(from, outer)}A${outer} ${outer} 0 0 1 ${at(mid, outer)}A${outer} ${outer} 0 0 1 ${at(from, outer)}Z${inner ? `M${at(from, inner)}A${inner} ${inner} 0 0 0 ${at(mid, inner)}A${inner} ${inner} 0 0 0 ${at(from, inner)}Z` : ''}`
          : inner ? `M${at(from, outer)}A${outer} ${outer} 0 ${large} 1 ${at(to, outer)}L${at(to, inner)}A${inner} ${inner} 0 ${large} 0 ${at(from, inner)}Z` : `M${cx} ${cy}L${at(from, outer)}A${outer} ${outer} 0 ${large} 1 ${at(to, outer)}Z`
        put('path', { d, fill: p ? (p.fill ?? 'none') : (s.fill ?? 'none'), 'stroke-linejoin': 'round', ...stroke(p?.line ?? (p ? null : { color: '#fff', width: 1 })) })
        if (s.labels) {
          const text = labelOf(s, i, sum), out = s.labels.place === 'outEnd', r = out ? outer + 5 : inner ? (inner + outer) / 2 : outer * (s.labels.place === 'inEnd' ? 0.82 : s.labels.place === 'ctr' ? 0.5 : 0.68), x = cx + Math.sin(half) * r, y = cy - Math.cos(half) * r
          later.push(() => write(text, x, y + (out ? -Math.cos(half) * s.labels!.font.size * 0.6 * text.split('\n').length : 0), s.labels!.font, out && Math.abs(Math.sin(half)) > 0.2 ? (Math.sin(half) > 0 ? 'start' : 'end') : 'middle'))
        }
        from = to
      })
    })
    later.forEach((act) => act())
    return svg
  }

  // ---- everything else has axes
  const axisOf = (g: Group, which: 'category' | 'value'): Axis | undefined => {
    const mine = g.axes.flatMap((id) => chart.axes.find((a) => a.id === id) ?? [])
    return g.kind === 'scatter' ? mine[which === 'category' ? 0 : 1] : mine.find((a) => (a.kind === 'valAx') === (which === 'value'))
  }
  const none: Axis = { id: '', kind: 'valAx', gone: true, at: 'l', backwards: false, grid: null, line: null, title: null, linked: true, labels: false, font: { size: 12, bold: false, italic: false, color: '#404040' }, crosses: 'autoZero' }
  const categories = (g: Group) => {
    const count = Math.max(0, ...g.series.map((s) => Math.max(s.values.length, s.categories.length))), named = g.series.find((s) => s.categories.length)?.categories
    const axis = axisOf(g, 'category'), code = axis && !axis.linked && axis.format !== 'General' ? axis.format : undefined
    return Array.from({ length: count }, (_, i) => (named?.[i] ? (code && named[i].value !== null ? written(named[i].value, code) : named[i].text) : String(i + 1)))
  }
  /** What's under each bar or line (those before it), and the whole of each stack */
  const stacks = new Map<Series, { from: number; to: number }[]>()
  for (const g of groups) {
    const up: number[] = [], down: number[] = [], whole = g.percent ? categories(g).map((_, i) => g.series.reduce((n, s) => n + Math.abs(s.values[i]?.value ?? 0), 0) || 1) : null
    for (const s of g.series) stacks.set(s, s.values.map((v, i) => {
      const n = (v.value ?? 0) / (whole?.[i] ?? 1)
      if (!g.stacked) return { from: 0, to: n }
      const pile = n < 0 && g.kind === 'bar' ? down : up, from = pile[i] ?? 0
      pile[i] = from + n
      return { from, to: from + n }
    }))
  }
  const main = groups[0]!, level = groups.some((g) => g.kind === 'bar' && g.level), net = main.kind === 'radar'
  const valueAxes = [...new Set(groups.map((g) => axisOf(g, 'value') ?? none))], valuesOn = (axis: Axis) => groups.filter((g) => (axisOf(g, 'value') ?? none) === axis)
  const numbersOn = (axis: Axis) => valuesOn(axis).flatMap((g) => g.series.flatMap((s) => [...stacks.get(s)!.filter((_, i) => s.values[i]!.value !== null).map((p) => p.to), ...(g.kind === 'bar' || g.kind === 'area' ? [0] : [])]).filter(Number.isFinite))
  const formatOn = (axis: Axis) => (valuesOn(axis).some((g) => g.percent) && (axis.linked || !axis.format || axis.format === 'General') ? '0%' : !axis.linked && axis.format ? axis.format : valuesOn(axis).flatMap((g) => g.series.flatMap((s) => s.values.find((v) => v.value !== null)?.format ?? []))[0] ?? axis.format ?? 'General')
  const long = level ? room.right - room.left : room.bottom - room.top
  const scales = new Map<Axis, Scale>(valueAxes.map((a) => [a, scaleOf(numbersOn(a), a, long * (level ? 0.5 : 1), valuesOn(a).some((g) => g.percent))]))
  const names = new Map(valueAxes.map((a) => [a, scales.get(a)!.steps.map((v) => written(v, formatOn(a)))]))

  if (net) {
    const list = categories(main), axis = valueAxes[0]!, scale = scales.get(axis)!, font = (axisOf(main, 'category') ?? none).font, radius = Math.max(4, Math.min((room.right - room.left) / 2 - 40, (room.bottom - room.top) / 2 - font.size * 1.6))
    const at = (i: number, part: number) => [middle.x + Math.sin((2 * Math.PI * i) / list.length) * part * radius, middle.y - Math.cos((2 * Math.PI * i) / list.length) * part * radius] as const
    const ring = (parts: number[]) => `M${parts.map((p, i) => at(i, p).map((n) => n.toFixed(2)).join(' ')).join('L')}Z`
    for (const v of scale.steps) put('path', { d: ring(list.map(() => scale.part(v))), fill: 'none', ...stroke(axis.grid ?? { color: '#d9d9d9', width: 1 }) })
    list.forEach((text, i) => {
      const [x, y] = at(i, 1), [tx, ty] = at(i, 1 + (font.size * 0.8) / radius), side = Math.sin((2 * Math.PI * i) / list.length)
      put('line', { x1: middle.x, y1: middle.y, x2: x, y2: y, ...stroke(axis.grid ?? { color: '#d9d9d9', width: 1 }) })
      write(text, tx, ty, font, Math.abs(side) < 0.1 ? 'middle' : side > 0 ? 'start' : 'end')
    })
    for (const s of main.series) {
      const parts = list.map((_, i) => scale.part(s.values[i]?.value ?? scale.low))
      put('path', { d: ring(parts), fill: main.filled ? (s.fill ?? 'none') : 'none', 'stroke-linejoin': 'round', ...stroke(main.filled ? s.line : (s.line ?? { color: s.fill ?? '#000', width: 2.5 })) })
      if (s.marker) parts.forEach((p, i) => mark(s.marker!, ...at(i, p)))
    }
    if (!axis.gone && axis.labels) scale.steps.forEach((v, i) => write(names.get(axis)![i]!, middle.x - 4, middle.y - scale.part(v) * radius, axis.font, 'end'))
    return svg
  }

  // The room for what's written at the sides
  const across = groups.find((g) => g.kind === 'scatter') && !level ? axisOf(main, 'category') ?? none : null, base = axisOf(main, 'category') ?? none
  const spread = across && scaleOf(groups.flatMap((g) => g.series.flatMap((s) => (s.xs.some((x) => x.value !== null) ? s.xs.map((x) => x.value ?? NaN) : s.values.map((_, i) => i + 1)).filter(Number.isFinite))), across, (room.right - room.left) / 2, false)
  const list = across ? [] : categories(groups.find((g) => g.series.some((s) => s.categories.length)) ?? main)
  const spreadNames = spread && spread.steps.map((v) => written(v, !across!.linked && across!.format ? across!.format : groups.flatMap((g) => g.series.flatMap((s) => s.xs.find((x) => x.value !== null)?.format ?? []))[0] ?? 'General'))
  const plot: Box = { ...room }
  const sideOf = (a: Axis) => (level ? (a === valueAxes[0] ? 'bottom' : 'top') : a === valueAxes[0] ? (a.at === 'r' ? 'right' : 'left') : 'right') as keyof Box
  const reserve = (side: keyof Box, by: number) => { plot[side] += side === 'left' || side === 'top' ? by : -by }
  const titles: { title: NonNullable<Title>; side: keyof Box }[] = []
  for (const a of valueAxes) {
    if (a.gone) continue
    const side = sideOf(a)
    if (a.title) {
      titles.push({ title: a.title, side })
      reserve(side, a.title.font.size * 1.3 * a.title.text.split('\n').length + 2)
    }
    if (a.labels) reserve(side, level ? a.font.size * 1.2 + 6 : Math.max(0, ...names.get(a)!.map((t) => wide(t, a.font))) + 7)
  }
  const flat = level ? 'left' : 'bottom'
  if (!base.gone && base.title) {
    titles.push({ title: base.title, side: flat })
    reserve(flat, base.title.font.size * 1.3 * base.title.text.split('\n').length + 2)
  }
  let turned = 0, skip = base.skip ?? 1
  if (!base.gone && base.labels) {
    if (level) reserve('left', Math.min(width * 0.35, Math.max(0, ...list.map((t) => wide(t, base.font))) + 7))
    else if (spread) reserve('bottom', base.font.size * 1.2 + 6)
    else {
      const each = (plot.right - plot.left) / Math.max(1, list.length), longest = Math.max(0, ...list.map((t) => wide(t, base.font)))
      turned = base.turn ?? (longest > each * skip * 0.98 ? (longest > 34 || each * 1 < longest * 0.5 ? (each < base.font.size * 1.1 ? -90 : -45) : 0) : 0)
      const need = turned ? base.font.size * (turned % 90 ? 1.5 : 1.15) : longest + 4
      if (!base.skip) skip = Math.max(1, Math.ceil(need / each))
      const lean = Math.abs(Math.sin((turned * Math.PI) / 180)) * Math.min(longest, height * 0.3) + Math.abs(Math.cos((turned * Math.PI) / 180)) * base.font.size
      reserve('bottom', lean + 8)
    }
  }
  if (!level) plot.top = Math.max(plot.top, room.top + (valueAxes[0]!.gone ? 2 : valueAxes[0]!.font.size / 2))
  if (level || spread) plot.right -= 12
  if (chart.plot.place) {
    const [x, y, w, h] = chart.plot.place
    Object.assign(plot, { left: x * width, top: y * height, right: (x + w) * width, bottom: (y + h) * height })
  }
  const W = Math.max(1, plot.right - plot.left), H = Math.max(1, plot.bottom - plot.top)
  put('rect', { x: plot.left, y: plot.top, width: W, height: H, fill: chart.plot.fill ?? 'none', ...stroke(chart.plot.line) })
  const onValue = (a: Axis, v: number) => {
    const s = scales.get(a)!, p = Math.max(-0.01, Math.min(1.01, s.part(v))), part = a.backwards ? 1 - p : p
    return level ? plot.left + part * W : plot.bottom - part * H
  }
  const onBase = (part: number) => (level ? (base.backwards ? plot.top + part * H : plot.bottom - part * H) : base.backwards ? plot.right - part * W : plot.left + part * W)
  const onSpread = (v: number) => onBase(spread!.part(v))

  // ---- lines behind, then what they're for
  for (const a of valueAxes) if (a.grid && !a.gone || a.grid && a === valueAxes[0]) for (const v of scales.get(a)!.steps) {
    const at = onValue(a, v)
    put('line', level ? { x1: at, x2: at, y1: plot.top, y2: plot.bottom, ...stroke(a.grid) } : { x1: plot.left, x2: plot.right, y1: at, y2: at, ...stroke(a.grid) })
  }
  if (base.grid) for (const p of spread ? spread.steps.map(spread.part) : list.map((_, i) => i / list.length)) put('line', level ? { x1: plot.left, x2: plot.right, y1: onBase(p), y2: onBase(p), ...stroke(base.grid) } : { x1: onBase(p), x2: onBase(p), y1: plot.top, y2: plot.bottom, ...stroke(base.grid) })

  const order = { area: 0, bar: 1, line: 2, scatter: 3 } as Record<string, number>
  const betweenMarks = groups.some((g) => g.kind === 'bar' || g.kind === 'line')
  const trace = (points: ({ x: number; y: number } | null)[], smooth: boolean) => {
    let d = '', last: { x: number; y: number } | null = null
    points.forEach((p, i) => {
      if (!p) {
        if (chart.blanks !== 'span') last = null
        return
      }
      if (!last) d += `M${p.x.toFixed(2)} ${p.y.toFixed(2)}`
      else if (smooth) {
        const before = points[i - 2] ?? last, after = points[i + 1] ?? p
        d += `C${(last.x + (p.x - before.x) / 6).toFixed(2)} ${(last.y + (p.y - before.y) / 6).toFixed(2)} ${(p.x - (after.x - last.x) / 6).toFixed(2)} ${(p.y - (after.y - last.y) / 6).toFixed(2)} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`
      } else d += `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`
      last = p
    })
    return d
  }
  for (const g of [...groups].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))) {
    const axis = axisOf(g, 'value') ?? none, count = Math.max(1, list.length), slot = (level ? H : W) / count, zero = Math.max(scales.get(axis)!.low, Math.min(scales.get(axis)!.high, 0))
    const bars = g.stacked ? 1 : g.series.length, thick = slot / (bars - (bars - 1) * (g.overlap / 100) + g.gap / 100)
    const middleOf = (i: number) => onBase(betweenMarks || g.kind === 'bar' ? (i + 0.5) / count : count > 1 ? i / (count - 1) : 0.5)
    const biggest = Math.max(1e-9, ...g.series.flatMap((s) => s.sizes.map((v) => v.value ?? 0)))
    g.series.forEach((s, k) => {
      const piles = stacks.get(s)!
      const label = (i: number, x: number, y: number, anchor: 'start' | 'middle' | 'end', down = 0) => { if (s.labels) later.push(() => write(labelOf(s, i), x, y + down, s.labels!.font, anchor)) }
      if (g.kind === 'bar') {
        piles.forEach(({ from, to }, i) => {
          if (s.values[i]!.value === null) return
          const a = onValue(axis, g.stacked ? from : zero), b = onValue(axis, to), start = middleOf(i) + (g.stacked ? -thick / 2 : ((level !== base.backwards ? -1 : 1) * (k - (bars - 1) / 2) * thick * (1 - g.overlap / 100)) - thick / 2), p = s.points.get(i)
          const size = Math.abs(b - a), low = Math.min(a, b), look = { fill: (p ? p.fill : s.fill) ?? 'none', ...stroke(p ? p.line : s.line) }
          put('rect', level ? { x: low, y: start, width: size, height: thick, ...look } : { x: start, y: low, width: thick, height: size, ...look })
          const place = s.labels?.place ?? (g.stacked ? 'ctr' : 'outEnd'), way = b === a ? (level ? 1 : -1) : Math.sign(b - a), font = s.labels?.font.size ?? 0
          const at = place === 'ctr' ? (a + b) / 2 : place === 'inBase' ? a - way * -(level ? 4 : font * 0.7) : place === 'inEnd' ? b - way * (level ? 4 : font * 0.7) : b + way * (level ? 4 : font * 0.7)
          if (level) label(i, at, start + thick / 2, place === 'ctr' ? 'middle' : (place === 'outEnd' || place === 'inBase') === way > 0 ? 'start' : 'end')
          else label(i, start + thick / 2, at, 'middle')
        })
        return
      }
      const points = s.values.map((v, i) => {
        const x = g.kind === 'scatter' ? onSpread(s.xs.some((n) => n.value !== null) ? (s.xs[i]?.value ?? NaN) : i + 1) : middleOf(i), y = onValue(axis, v.value === null ? zero : piles[i]!.to)
        return (v.value === null && chart.blanks !== 'zero' && g.kind !== 'area') || !Number.isFinite(x) ? null : { x, y }
      })
      if (g.kind === 'area') {
        const over = trace(points, false), under = piles.map(({ from }, i) => `L${middleOf(i).toFixed(2)} ${onValue(axis, g.stacked ? from : zero).toFixed(2)}`).reverse().join('')
        if (points.length) put('path', { d: `${over}${under}Z`, fill: s.fill ?? 'none', ...stroke(s.line) })
      } else {
        if (s.line) put('path', { d: trace(points, s.smooth), fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...stroke(s.line) })
        if (s.sizes.length) points.forEach((p, i) => { if (p) put('circle', { cx: p.x, cy: p.y, r: Math.sqrt(Math.max(0, s.sizes[i]?.value ?? 0) / biggest) * Math.min(W, H) * 0.125, fill: s.fill ?? 'none', 'fill-opacity': 0.75, ...stroke(s.line) }) })
        else if (s.marker) points.forEach((p, i) => { if (p) mark({ ...s.marker!, fill: s.points.get(i)?.fill ?? s.marker!.fill }, p.x, p.y) })
      }
      const place = s.labels?.place ?? (g.kind === 'area' ? 'ctr' : 'r'), gap = (s.marker?.size ?? 2) / 2 + 3, font = s.labels?.font.size ?? 0
      points.forEach((p, i) => { if (p) label(i, p.x + (place === 'r' ? gap : place === 'l' ? -gap : 0), p.y, place === 'r' ? 'start' : place === 'l' ? 'end' : 'middle', place === 't' ? -gap - font * 0.4 : place === 'b' ? gap + font * 0.4 : 0) })
    })
  }

  // ---- the axes and what's written at them
  const crossing = (() => {
    const a = valueAxes[0]!, s = scales.get(a)!
    return onValue(a, a.log ? s.low : Math.max(s.low, Math.min(s.high, 0)))
  })()
  for (const a of valueAxes) {
    if (a.gone) continue
    const side = sideOf(a), at = plot[side]
    put('line', level ? { x1: plot.left, x2: plot.right, y1: at, y2: at, ...stroke(a.line) } : { x1: at, x2: at, y1: plot.top, y2: plot.bottom, ...stroke(a.line) })
    if (a.labels) scales.get(a)!.steps.forEach((v, i) => {
      const p = onValue(a, v), text = names.get(a)![i]!
      if (level) write(text, p, at + (side === 'bottom' ? 1 : -1) * (a.font.size * 0.6 + 5), a.font, 'middle')
      else write(text, at + (side === 'left' ? -5 : 5), p, a.font, side === 'left' ? 'end' : 'start')
    })
  }
  if (!base.gone) {
    put('line', level ? { x1: crossing, x2: crossing, y1: plot.top, y2: plot.bottom, ...stroke(base.line) } : { x1: plot.left, x2: plot.right, y1: crossing, y2: crossing, ...stroke(base.line) })
    if (base.labels && spread) spread.steps.forEach((v, i) => write(spreadNames![i]!, onSpread(v), plot.bottom + base.font.size * 0.6 + 5, base.font, 'middle'))
    else if (base.labels) list.forEach((text, i) => {
      const count = list.length, at = onBase(betweenMarks || groups.some((g) => g.kind === 'bar') ? (i + 0.5) / count : count > 1 ? i / (count - 1) : 0.5)
      if (level) write(short(text, base.font, Math.max(20, plot.left - SIDE)), plot.left - 5, at, base.font, 'end')
      else if (i % skip === 0) {
        const down = plot.bottom + 5 + base.font.size * (turned ? 0.35 : 0.6)
        write(turned ? short(text, base.font, height * 0.3) : text, at, down, base.font, turned < 0 ? 'end' : turned > 0 ? 'start' : 'middle', turned)
      }
    })
  }
  const edges = { left: room.left, right: room.right, top: room.top, bottom: room.bottom }
  for (const { title: { text, font }, side } of titles) {
    const high = font.size * 1.2 * text.split('\n').length
    if (side === 'bottom' || side === 'top') write(text, (plot.left + plot.right) / 2, edges[side] + (side === 'bottom' ? -1 : 1) * (high / 2), font, 'middle')
    else write(text, edges[side] + (side === 'left' ? 1 : -1) * (high / 2), (plot.top + plot.bottom) / 2, font, 'middle', -90)
  }
  later.forEach((act) => act())
  return svg
}

/** A line of text as lines that fit */
function wrapped(text: string, fits: (text: string) => boolean): string[] {
  const lines: string[] = []
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1)
    if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}
