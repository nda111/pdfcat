// The report as an Excel workbook: a line for each reference, to be sorted and filtered, and a sheet that counts them
import { OFFICE, pack, relations, types, xml } from '../pdf/ooxml'
import { VERDICTS } from './check'
import { COLORS, type ReportData, type Row } from './report'

const S = `xmlns="${OFFICE}/spreadsheetml/2006/main"`
const column = (n: number) => String.fromCharCode(65 + n)
// (cells' looks, in the order of styles.xml below)
const PLAIN = 0, HEAD = 1, WRAP = 2, LINK = 3, TITLE = 4, BOLD = 5, FIRST = 6

export function toXlsx({ t, ...d }: ReportData): Promise<Blob> {
  const text = (at: string, value: string, look = PLAIN) => (value ? `<c r="${at}" s="${look}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>` : `<c r="${at}" s="${look}"/>`), number = (at: string, value: number | string, look = PLAIN, formula = '') => `<c r="${at}" s="${look}">${formula ? `<f>${xml(formula)}</f>` : ''}<v>${value}</v></c>`
  const isNumber = (v: string) => /^\d{1,9}$/.test(v)
  const differs = (r: Row) => [...r.differences.map((x) => `${x.label}: ${x.cited} → ${x.found}`), ...r.remarks].join('\n')
  const columns: { head: string; width: number; of: (r: Row) => string; look?: number }[] = [
    { head: t('refNumber'), width: 7, of: (r) => r.n }, { head: t('refVerdict'), width: 16, of: (r) => t(`ref_${r.verdict}`) }, { head: t('refByHand'), width: 12, of: (r) => (r.byHand ? '✓' : '') }, { head: t('refKind'), width: 12, of: (r) => r.kind },
    { head: t('reference'), width: 60, of: (r) => r.text, look: WRAP }, { head: t('refDifferences'), width: 46, of: differs, look: WRAP }, { head: `${t('refFoundAs')}: ${t('refField_title')}`, width: 44, of: (r) => r.found?.title ?? '', look: WRAP },
    { head: `${t('refFoundAs')}: ${t('refField_authors')}`, width: 34, of: (r) => r.found?.authors ?? '', look: WRAP }, { head: t('refField_year'), width: 8, of: (r) => r.found?.year ?? '' }, { head: t('refVenue'), width: 28, of: (r) => r.found?.venue ?? '', look: WRAP },
    { head: t('refLink'), width: 32, of: (r) => r.found?.doi || r.found?.url || '', look: LINK }, { head: t('refAsked'), width: 34, of: (r) => r.sources, look: WRAP }, { head: t('refNote'), width: 34, of: (r) => r.note, look: WRAP },
  ]
  if (d.short) columns.splice(0, columns.length, ...[0, 1, 3, 4].map((i) => columns[i]!), { head: t('refAsked'), width: 40, of: (r) => r.sources, look: WRAP })
  const last = column(columns.length - 1), end = d.all.length + 1, links = d.all.flatMap((r, i) => (r.found && /^https?:/.test(r.found.url) ? [{ at: `${column(10)}${i + 2}`, url: r.found.url }] : []))
  const list = `<worksheet ${S} xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${end}"/><sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C2" sqref="C2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1" ht="24" customHeight="1">${columns.map((c, i) => text(`${column(i)}1`, c.head, HEAD)).join('')}</row>${d.all.map((r, y) => {
    // (as high as its longest cell: Excel doesn't work that out for a file it hasn't written)
    const lines = Math.max(...columns.map((c) => c.of(r).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil([...l].reduce((w, ch) => w + (ch > 'ᄀ' ? 2 : 1), 0) / (c.width - 1))), 0)))
    return `<row r="${y + 2}" ht="${Math.min(400, Math.max(1, lines) * 15 + 5)}" customHeight="1">${columns.map((c, x) => { const at = `${column(x)}${y + 2}`, value = c.of(r); return (x === 0 || x === 8) && isNumber(value) ? number(at, value) : text(at, value, x === 1 ? FIRST + VERDICTS.indexOf(r.verdict) : (c.look ?? PLAIN)) }).join('')}</row>`
  }).join('')}</sheetData><autoFilter ref="A1:${last}${end}"/>${links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.at}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`
  const sheet = t('reference'), range = `'${sheet}'!$B$2:$B$${end}`
  let y = 0
  const row = (...cells: ((at: (x: number) => string) => string)[]) => { y++; return `<row r="${y}">${cells.map((c) => c((x) => `${column(x)}${y}`)).join('')}</row>` }, pair = (a: string, b: string) => row((at) => text(at(0), a, BOLD), (at) => text(at(1), b, WRAP)), gap = () => row()
  const summary = [
    row((at) => text(at(0), d.title, TITLE)), gap(), pair(t('refDocument'), d.name), pair(t('refWhen'), d.when), pair(t('refAsked'), d.sources), pair('pdfcat', d.version), gap(), row((at) => text(at(0), t('refVerdict'), HEAD), (at) => text(at(1), t('refCount'), HEAD)),
    ...d.counts.map((c) => row((at) => text(at(0), t(`ref_${c.verdict}`), FIRST + VERDICTS.indexOf(c.verdict)), (at) => number(at(1), c.n, PLAIN, `COUNTIF(${range},${at(0)})`))), row((at) => text(at(0), t('refTotal'), BOLD), (at) => number(at(1), d.all.length, BOLD, `COUNTA(${range})`)), gap(), ...d.limits.map((l, i) => pair(i ? '' : t('refLimits'), l)),
  ].join('')
  const font = (more = '') => `<font>${more}<sz val="11"/>%<name val="Calibri"/><family val="2"/></font>`, fonts = [font().replace('%', ''), font('<b/>').replace('%', ''), font('<u/>').replace('%', '<color rgb="FF1A5FB4"/>'), font('<b/>').replace('%', '').replace('11', '16'), ...VERDICTS.map((v) => font('<b/>').replace('%', `<color rgb="FF${COLORS[v].slice(1).toUpperCase()}"/>`))]
  const xf = (f: number, fill: number, border: number, wrap: boolean) => `<xf numFmtId="0" fontId="${f}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${fill ? 'center' : 'top'}"${wrap ? ' wrapText="1"' : ''}/></xf>`
  const styles = `<styleSheet ${S}><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F2EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8A837B"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${6 + VERDICTS.length}">${[xf(0, 0, 0, false), xf(1, 2, 1, false), xf(0, 0, 0, true), xf(2, 0, 0, true), xf(3, 0, 0, false), xf(1, 0, 0, false), ...VERDICTS.map((_, i) => xf(4 + i, 0, 0, false))].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  return pack({
    '[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['/xl/worksheets/sheet2.xml', 'spreadsheetml.worksheet'], ['/xl/styles.xml', 'spreadsheetml.styles']]),
    '_rels/.rels': relations([['officeDocument', 'xl/workbook.xml']]), 'xl/_rels/workbook.xml.rels': relations([['worksheet', 'worksheets/sheet1.xml'], ['worksheet', 'worksheets/sheet2.xml'], ['styles', 'styles.xml']]),
    'xl/workbook.xml': `<workbook ${S} xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheets><sheet name="${xml(t('refSummary'))}" sheetId="1" r:id="rId1"/><sheet name="${xml(sheet)}" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">'${xml(sheet)}'!$A$1:$${last}$${end}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="1">'${xml(sheet)}'!$1:$1</definedName></definedNames></workbook>`,
    'xl/styles.xml': styles, 'xl/worksheets/sheet1.xml': `<worksheet ${S}><sheetViews><sheetView showGridLines="0" tabSelected="1" workbookViewId="0"/></sheetViews><cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="80" customWidth="1"/></cols><sheetData>${summary}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': list, ...(links.length ? { 'xl/worksheets/_rels/sheet2.xml.rels': relations(links.map((l) => ['hyperlink', l.url, true])) } : {}),
  }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
