// The report as a page of its own (HTML, with all it needs in it), and as Markdown to be read as it is
import { aside, COLORS, placeIn, type ReportData, type Row } from './report'

const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const link = (r: Row) => (r.found && /^https?:/.test(r.found.url) ? `<a href="${esc(r.found.url)}">${esc(r.found.doi || r.found.url.replace(/^https?:\/\//, ''))}</a>` : '')

export function toHtml({ t, ...d }: ReportData): string {
  const tag = (r: Row) => `<span class="v ${r.verdict}">${t(`ref_${r.verdict}`)}</span>${r.byHand ? ` <span class="hand">${t('refByHand')}</span>` : ''}`
  const total = d.all.length || 1
  const details = (r: Row) => `${r.found ? `<p class="found"><b>${esc(r.found.title)}</b><br>${esc(placeIn(r.found).join(' · '))}${link(r) && `<br>${link(r)}`}</p>` : ''}`
  const card = (r: Row) => `<article class="${r.verdict}"><header><b>${esc(r.n)}</b> ${tag(r)} <span class="kind">${esc(r.kind)}</span></header><p>${esc(r.text)}</p>${r.remarks.map((m) => `<p class="remark">${esc(m)}</p>`).join('')}
${r.differences.length ? `<table class="diff"><thead><tr><th></th><th>${t('refCitedAs')}</th><th>${t('refFoundAs')}</th></tr></thead><tbody>${r.differences.map((x) => `<tr><th>${esc(x.label)}</th><td><del>${esc(x.cited)}</del></td><td><ins>${esc(x.found)}</ins></td></tr>`).join('')}</tbody></table>` : ''}${details(r)}${r.note ? `<p class="note"><b>${t('refNote')}</b> ${esc(r.note)}</p>` : ''}<footer>${esc(r.sources)}</footer></article>`
  return `<!DOCTYPE html>
<html lang="${d.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(`${d.title}: ${d.name}`)}</title><style>
:root { color-scheme: light dark; --ink: light-dark(#24211e, #ebe8e4); --dim: light-dark(#6b645d, #9a958f); --paper: light-dark(#f4f2ef, #18171a); --card: light-dark(#fff, #222125); --line: light-dark(#e4e0da, #34323a)
  ${Object.entries(COLORS).map(([v, c]) => `; --${v}: light-dark(${c}, color-mix(in oklab, ${c}, white 45%))`).join('')} }
* { box-sizing: border-box } body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.6 Pretendard, system-ui, "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif; word-break: keep-all; overflow-wrap: anywhere }
main { max-width: 860px; margin: 0 auto; padding: 48px 20px 80px } h1 { margin: 0; font-size: 28px; line-height: 1.25 } h2 { margin: 44px 0 14px; font-size: 19px } a { color: inherit; text-underline-offset: 2px }
.about { margin: 10px 0 28px; color: var(--dim); font-size: 13px } .bar { display: flex; height: 10px; border-radius: 9px; overflow: hidden; gap: 2px } .bar i { background: var(--c) }
.counts { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 14px 0 0; padding: 0; list-style: none } .counts b { display: block; font-size: 24px; line-height: 1.2; color: var(--c); font-variant-numeric: tabular-nums } .counts li { font-size: 13px }
.retracted { --c: var(--retracted) } .differs { --c: var(--differs) } .missing { --c: var(--missing) } .unsure { --c: var(--unsure) } .confirmed { --c: var(--confirmed) }
.v { color: var(--c); font-weight: 650 } .hand, .kind { border: 1px solid var(--line); border-radius: 99px; padding: 1px 8px; font-size: 11.5px; color: var(--dim) }
article { margin: 0 0 12px; padding: 14px 18px; background: var(--card); border: 1px solid var(--line); border-left: 3px solid var(--c); border-radius: 8px; break-inside: avoid } article p { margin: 8px 0 } article footer { color: var(--dim); font-size: 12px; margin-top: 8px }
.remark { color: var(--c); font-weight: 550 } .found { padding-left: 12px; border-left: 2px solid var(--line); font-size: 13.5px } .note { background: var(--paper); border-radius: 6px; padding: 6px 10px; font-size: 13.5px }
table { width: 100%; border-collapse: collapse; font-size: 13.5px } th, td { text-align: left; vertical-align: top; padding: 7px 10px 7px 0; border-bottom: 1px solid var(--line) } thead th { font-size: 12px; color: var(--dim); font-weight: 600 }
.diff th:first-child { width: 4.5em; white-space: nowrap } del { text-decoration-color: var(--retracted); background: color-mix(in srgb, var(--retracted) 12%, transparent) } ins { text-decoration: none; background: color-mix(in srgb, var(--confirmed) 14%, transparent) }
.all { table-layout: fixed } .all thead th { position: sticky; top: 0; background: var(--paper); padding-top: 10px } .all th:nth-child(1) { width: 3em } .all th:nth-child(2) { width: 8.5em } .all th:nth-child(3) { width: 6em } .all small { display: block; color: var(--dim) }
@media (max-width: 600px) { .all th:nth-child(3), .all td:nth-child(3) { display: none } } @media print { body { background: #fff } .all thead th { position: static } thead { display: table-header-group } tr { break-inside: avoid } }
</style></head><body><main>
<h1>${esc(d.title)}</h1><p class="about"><b>${esc(d.name)}</b><br>${esc(d.when)} · ${esc(d.sources)} · pdfcat ${esc(d.version)}</p>
<div class="bar" aria-hidden="true">${d.counts.filter((c) => c.n).map((c) => `<i class="${c.verdict}" style="width:${(100 * c.n) / total}%"></i>`).join('')}</div>
<ul class="counts"><li><b style="color:inherit">${d.all.length}</b>${t('refTotal')}</li>${d.counts.map((c) => `<li class="${c.verdict}"><b>${c.n}</b>${t(`ref_${c.verdict}`)}</li>`).join('')}</ul>
${d.attention.length ? `<h2>${t('refAttention')}</h2>${d.attention.map(card).join('\n')}` : ''}
<h2>${t('refAll')}</h2><table class="all"><thead><tr><th>${t('refNumber')}</th><th>${t('refVerdict')}</th><th>${t('refKind')}</th><th>${t('reference')}</th></tr></thead><tbody>
${d.all.map((r) => `<tr><td>${esc(r.n)}</td><td class="${r.verdict}">${tag(r)}</td><td>${esc(r.kind)}</td><td>${esc(r.text)}${link(r) && `<small>${link(r)}</small>`}<small>${aside(r, t).map(esc).join('<br>')}</small></td></tr>`).join('\n')}
</tbody></table><h2>${t('refLimits')}</h2><ul>${d.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></main></body></html>`
}

const md = (text: string) => text.replace(/([\\`*_[\]<>|#])/g, '\\$1').replace(/\s+/g, ' ')
export function toMarkdown({ t, ...d }: ReportData): string {
  const at = (r: Row) => (r.found && /^https?:/.test(r.found.url) ? `<${r.found.url}>` : ''), verdict = (r: Row) => `${t(`ref_${r.verdict}`)}${r.byHand ? ` (${t('refByHand')})` : ''}`
  const item = (r: Row) => [
    `### [${md(r.n)}] ${verdict(r)}`, `> ${md(r.text)}`, ...(r.remarks.length ? [r.remarks.map((m) => `**${md(m)}**`).join('  \n')] : []),
    ...(r.differences.length ? [[`| | ${t('refCitedAs')} | ${t('refFoundAs')} |`, '|---|---|---|', ...r.differences.map((x) => `| ${x.label} | ${md(x.cited)} | ${md(x.found)} |`)].join('\n')] : []),
    [`- ${t('refKind')}: ${r.kind}`, ...(r.found ? [`- ${t('refFoundAs')}: ${md(r.found.title)}. ${md(placeIn(r.found).join(', '))} ${at(r)}`] : []), `- ${t('refAsked')}: ${r.sources}`, ...(r.note ? [`- ${t('refNote')}: ${md(r.note)}`] : [])].join('\n'),
  ].join('\n\n')
  return [
    `# ${d.title}`, [`- ${t('refDocument')}: ${md(d.name)}`, `- ${t('refWhen')}: ${d.when}`, `- ${t('refAsked')}: ${d.sources}`, `- pdfcat ${d.version}`].join('\n'),
    `## ${t('refSummary')}`, [`| ${t('refVerdict')} | ${t('refCount')} |`, '|---|---:|', ...d.counts.map((c) => `| ${t(`ref_${c.verdict}`)} | ${c.n} |`), `| **${t('refTotal')}** | **${d.all.length}** |`].join('\n'),
    ...(d.attention.length ? [`## ${t('refAttention')}`, ...d.attention.map(item)] : []),
    `## ${t('refAll')}`, d.all.map((r) => `- **[${md(r.n)}]** ${verdict(r)} · ${r.kind}  \n  ${md(r.text)} ${at(r)}  \n  ${md(aside(r, t).join(' · '))}`).join('\n'),
    `## ${t('refLimits')}`, d.limits.map((l) => `- ${l}`).join('\n'), '',
  ].join('\n\n')
}
