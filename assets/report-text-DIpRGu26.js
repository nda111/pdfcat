import{d as e,l as t,u as n}from"./index-NbqX_E8T.js";var r=e=>e.replace(/[&<>"]/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`})[e]),i=e=>e.found&&/^https?:/.test(e.found.url)?`<a href="${r(e.found.url)}">${r(e.found.doi||e.found.url.replace(/^https?:\/\//,``))}</a>`:``;function a({t:a,...o}){let s=e=>`<span class="v ${e.verdict}">${a(`ref_${e.verdict}`)}</span>${e.byHand?` <span class="hand">${a(`refByHand`)}</span>`:``}`,c=o.all.length||1,l=t=>`${t.found?`<p class="found"><b>${r(t.found.title)}</b><br>${r(e(t.found).join(` · `))}${i(t)&&`<br>${i(t)}`}</p>`:``}`;return`<!DOCTYPE html>
<html lang="${o.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${r(`${o.title}: ${o.name}`)}</title><style>
:root { color-scheme: light dark; --ink: light-dark(#24211e, #ebe8e4); --dim: light-dark(#6b645d, #9a958f); --paper: light-dark(#f4f2ef, #18171a); --card: light-dark(#fff, #222125); --line: light-dark(#e4e0da, #34323a)
  ${Object.entries(t).map(([e,t])=>`; --${e}: light-dark(${t}, color-mix(in oklab, ${t}, white 45%))`).join(``)} }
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
<h1>${r(o.title)}</h1><p class="about"><b>${r(o.name)}</b><br>${r(o.when)} · ${r(o.sources)} · pdfcat ${r(o.version)}</p>
<div class="bar" aria-hidden="true">${o.counts.filter(e=>e.n).map(e=>`<i class="${e.verdict}" style="width:${100*e.n/c}%"></i>`).join(``)}</div>
<ul class="counts"><li><b style="color:inherit">${o.all.length}</b>${a(`refTotal`)}</li>${o.counts.map(e=>`<li class="${e.verdict}"><b>${e.n}</b>${a(`ref_${e.verdict}`)}</li>`).join(``)}</ul>
${o.attention.length?`<h2>${a(`refAttention`)}</h2>${o.attention.map(e=>`<article class="${e.verdict}"><header><b>${r(e.n)}</b> ${s(e)} <span class="kind">${r(e.kind)}</span></header><p>${r(e.text)}</p>${e.remarks.map(e=>`<p class="remark">${r(e)}</p>`).join(``)}
${e.differences.length?`<table class="diff"><thead><tr><th></th><th>${a(`refCitedAs`)}</th><th>${a(`refFoundAs`)}</th></tr></thead><tbody>${e.differences.map(e=>`<tr><th>${r(e.label)}</th><td><del>${r(e.cited)}</del></td><td><ins>${r(e.found)}</ins></td></tr>`).join(``)}</tbody></table>`:``}${l(e)}${e.note?`<p class="note"><b>${a(`refNote`)}</b> ${r(e.note)}</p>`:``}<footer>${r(e.sources)}</footer></article>`).join(`
`)}`:``}
<h2>${a(`refAll`)}</h2><table class="all"><thead><tr><th>${a(`refNumber`)}</th><th>${a(`refVerdict`)}</th><th>${a(`refKind`)}</th><th>${a(`reference`)}</th></tr></thead><tbody>
${o.all.map(e=>`<tr><td>${r(e.n)}</td><td class="${e.verdict}">${s(e)}</td><td>${r(e.kind)}</td><td>${r(e.text)}${i(e)&&`<small>${i(e)}</small>`}<small>${n(e,a).map(r).join(`<br>`)}</small></td></tr>`).join(`
`)}
</tbody></table><h2>${a(`refLimits`)}</h2><ul>${o.limits.map(e=>`<li>${r(e)}</li>`).join(``)}</ul></main></body></html>`}var o=e=>e.replace(/([\\`*_[\]<>|#])/g,`\\$1`).replace(/\s+/g,` `);function s({t,...r}){let i=e=>e.found&&/^https?:/.test(e.found.url)?`<${e.found.url}>`:``,a=e=>`${t(`ref_${e.verdict}`)}${e.byHand?` (${t(`refByHand`)})`:``}`,s=n=>[`### [${o(n.n)}] ${a(n)}`,`> ${o(n.text)}`,...n.remarks.length?[n.remarks.map(e=>`**${o(e)}**`).join(`  
`)]:[],...n.differences.length?[[`| | ${t(`refCitedAs`)} | ${t(`refFoundAs`)} |`,`|---|---|---|`,...n.differences.map(e=>`| ${e.label} | ${o(e.cited)} | ${o(e.found)} |`)].join(`
`)]:[],[`- ${t(`refKind`)}: ${n.kind}`,...n.found?[`- ${t(`refFoundAs`)}: ${o(n.found.title)}. ${o(e(n.found).join(`, `))} ${i(n)}`]:[],`- ${t(`refAsked`)}: ${n.sources}`,...n.note?[`- ${t(`refNote`)}: ${o(n.note)}`]:[]].join(`
`)].join(`

`);return[`# ${r.title}`,[`- ${t(`refDocument`)}: ${o(r.name)}`,`- ${t(`refWhen`)}: ${r.when}`,`- ${t(`refAsked`)}: ${r.sources}`,`- pdfcat ${r.version}`].join(`
`),`## ${t(`refSummary`)}`,[`| ${t(`refVerdict`)} | ${t(`refCount`)} |`,`|---|---:|`,...r.counts.map(e=>`| ${t(`ref_${e.verdict}`)} | ${e.n} |`),`| **${t(`refTotal`)}** | **${r.all.length}** |`].join(`
`),...r.attention.length?[`## ${t(`refAttention`)}`,...r.attention.map(s)]:[],`## ${t(`refAll`)}`,r.all.map(e=>`- **[${o(e.n)}]** ${a(e)} · ${e.kind}  \n  ${o(e.text)} ${i(e)}  \n  ${o(n(e,t).join(` · `))}`).join(`
`),`## ${t(`refLimits`)}`,r.limits.map(e=>`- ${e}`).join(`
`),``].join(`

`)}export{a as toHtml,s as toMarkdown};