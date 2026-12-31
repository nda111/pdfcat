// pdfcat's page tools (corecat 1.13; csw-studio's 04): what only this page does well, given to askcat as tools all the same, done by the
// code pdfcat's own buttons run. The plugin says them and words their cards (plugin.py: app.page_tool); the account's newest open page
// of pdfcat answers. Each: the file found as its card found it (the plugin's /tool-file: one in dbcat not given yet is given now, as
// opening it here would, its card having said so), read from dbcat, opened here apart from what's shown (the person's documents stay
// as they are), changed as the pipeline's steps (pipeline.ts) or as Markup does it, built as Save builds it, and saved as a new version
// of the same file. What's said back as the step's change ('version': before and after) is undone by the plugin, with no page needed.
// A file open here is changed in its open document instead, as the person would change it (unsaved, one step, ask-open.ts), and so
// are the plugin's own changes to it (open_change). Locked files: not here (the plugin finds none). Words for the model in English;
// it answers the person in theirs.
import { hub, PageToolError, servePageTools, type PageTool, type PageToolAnswer, type PageToolCard } from '@corecat/client'
import { FilesError, type Node } from '@corecat/client/files'
import { newDocument, type OpenDocument, type Page } from './documents'
import { files } from './drive'
import { FORMATS, NUMBERING, WATERMARK, type Numbering } from './marks'
import type { Markup } from './markup'
import { newStep, runPipeline, type Step, type Which } from './pipeline'
import { build, flat } from './pdf/save'
import { write } from './pdf/write'
import { closeSource, getPage, getSource, openSource } from './pdf/source'
import { textOfPage } from './pdf/save'
import { findHidden } from './pdf/hidden'
import { compare } from './pdf/compare'
import { fieldsOn, type Field } from './pdf/fields'
import { entryOf } from './references/bibtex'
import { foundFor, seenIn } from './references/paper'
import { referencesIn, type Reference } from './references/list'
import { check } from './references/check'
import { accountDoc } from './account'
import { marksInFile, readMarks } from './pdf/marked'
import { parseRanges } from './ranges'
import { highlightOf, placed } from './suggestions'
import { fromShown, toShown } from './turns'
import { askWindow, changeOpen, docOfMade, handleOf, isHandle, madeOpen, onAsked, openHere, pagesOf, pipelinesChanged, undoOpen, where } from './ask-open'
import { merge as mergeDocs, partOf } from './documents'
import { drawnOf, fix, plansFor } from './fixing'
import { shapeIn, type ShapeName } from './shapes'
import { pointFrom, turnedBack } from './markup'
import { exportAs, NoTextError, type Export } from './pdf/save'
import { fixedWords, wordsIn } from './pdf/write'
import { readWeb } from './extension'
import { readImages } from './pdf/read-pages'
import { isImage, isWriting } from './files'
import { store } from './store'
import { captionOn } from './view-control'
import { shapesOf } from './pdf/shapes'
import { readText } from './pdf/find'
import type { Crop } from './documents'
import { sightNow } from './reading'
import { keepPipelines, keptPipelines, STEP_KINDS, type Pipeline, type StepKind } from './pipeline'

const LONGEST = 115_000 // (ms: within corecat's 120 s for a tool)
const LONGER = 590_000 // (ms: a long one's, OCR say, within the 600 s a page tool has while it says it's working: servePageTools does)

/** The file asked for, as its card found it; given to pdfcat now if it wasn't yet. A handle ("open:…"): the document open here, as a
 *  node in name only (never read from dbcat nor saved there: it's changed where it's open, and saved as the person saves it) */
async function fileFor(asked: unknown): Promise<Node> {
  if (isHandle(String(asked ?? ''))) {
    const doc = openHere(String(asked))
    if (!doc) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
    return { id: String(asked), name: doc.name, object: null } as unknown as Node
  }
  const r = await hub.api('GET', `/api/pdfcat/tool-file?${new URLSearchParams({ file: String(asked ?? '') })}`)
  if (r.status !== 200) {
    const said = (r.body && typeof r.body === 'object' && 'detail' in r.body ? String((r.body as { detail: unknown }).detail) : '') || 'That file could not be found.'
    throw new PageToolError(r.status === 404 ? 'not-found' : 'bad-args', said)
  }
  const f = r.body as { id: string; to_give: boolean }
  return f.to_give ? files.pick(f.id, 'write') : files.get(f.id)
}

/** The file opened here as a document of its own (not one shown), and its closing */
async function opened(node: Node, signal: AbortSignal): Promise<{ doc: OpenDocument; close: () => void; size: number }> {
  const open = isHandle(node.id) ? openHere(node.id) : null
  if (open) return { doc: open, close: () => {}, size: 0 }
  if (isHandle(node.id)) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
  const blob = new Blob([await files.read(node.id, { version: node.object })], { type: 'application/pdf' })
  const source = await openSource(blob, undefined, undefined, signal)
  return { doc: newDocument(node.name, source.id, source.sizes.length), close: () => closeSource(source.id), size: blob.size }
}

/** The file as it's worked on: the document open here, if it is (with what the person changed and hasn't saved: askcat changes it
 *  there as they would, ask-open.ts), else read from dbcat and opened apart */
type Worked = { doc: OpenDocument; node: Node; here: OpenDocument | null; close: () => void; size: number | null }
async function workOn(node: Node, signal: AbortSignal, args: Record<string, unknown>): Promise<Worked> {
  const here = args[OPEN] === true || isHandle(node.id) ? openHere(node.id, node.object) : null
  if (here) return { doc: here, node, here, close: () => {}, size: null }
  return { ...(await opened(node, signal)), node, here: null }
}
/** A card's words, if the file is open here: changed in the document open here, not saved as a new version (as plugin.py's _where_said) */
async function whereSaid(text: string, node: Node): Promise<string> {
  if (!isHandle(node.id) && !(await where(node.id, node.object))) return text
  return text.replace(/ ?새 버전으로 저장합니다\.( 이전 버전은 dbcat에 남습니다\.)?/, ' pdfcat에 열린 문서에 바로 반영합니다(저장은 직접 저장할 때 됩니다).')
    .replace(/saved as a new version\.( The earlier version stays in dbcat\.)?/, 'in the document open in pdfcat (saved when you save it there).')
}
/** (in a tool's args, this window's own: the file is open here where it's seen, and changed here) */
const OPEN = '__open_here'
const HERE = 'in the document open in pdfcat, not saved yet: it is saved when the person saves it, as their own changes are. Undo takes it back.'
/** What's made of it: into the document open here (one step, unsaved), else saved as a new version (`done`: what was done, {name} its name) */
async function finished(w: Worked, made: { pages: Page[] } | { blob: Blob }, done: string, label: { en: string; ko: string }): Promise<PageToolAnswer> {
  if (!w.here) return saved(w.node, 'pages' in made ? await build({ ...w.doc, pages: made.pages }) : made.blob, done, label, 'pages' in made ? made.pages.length : w.doc.pages.length)
  const pages = 'pages' in made ? made.pages : await pagesOf(made.blob, w.here.name)
  return {
    text: `${done.replace('{name}', `"${w.node.name}"`)} ${HERE}`,
    data: { file: w.node.id, name: w.node.name, pages: pages.length, saved: false },
    undo: { label, changes: [changeOpen(w.here, pages)] },
  }
}

/** Saved as a new version of it (`done`: what was done, the file's name where {name} is) (the one worked on still the latest: else the person is told it changed meanwhile), as the step's change */
async function saved(node: Node, blob: Blob, done: string, label: { en: string; ko: string }, pages: number): Promise<PageToolAnswer> {
  let now: Node
  try {
    now = await files.upload(blob, { replace: node.id, base: node.object, type: 'application/pdf' })
  } catch (e) {
    if (e instanceof FilesError && e.status === 409) throw new PageToolError('busy', 'The file changed meanwhile: read it again, then try again.')
    if (e instanceof FilesError && e.status === 507) throw new PageToolError('too-big', 'There is no room for it: the account is over its storage quota, or the disk is full.')
    if (e instanceof FilesError && (e.status === 403 || e.status === 404)) throw new PageToolError('not-allowed', 'pdfcat may not save to that file (shared to read only?).')
    throw e
  }
  return {
    text: `${done.replace('{name}', `"${node.name}"`)} and saved it as a new version. The earlier version is kept in dbcat: Undo puts it back.`,
    data: { file: node.id, name: node.name, pages },
    undo: { label, changes: [{ kind: 'version', file: node.id, before: node.object, after: now.object }] },
  }
}

/** Which pages, as the pipeline's steps take them ("all", or "1-3, 5") */
function which(said: unknown): Which {
  const s = String(said ?? 'all').trim()
  return !s || s.toLowerCase() === 'all' ? { of: 'all', some: '' } : { of: 'some', some: s }
}

const num = (v: unknown, fallback: number, low: number, high: number, what: string) => {
  if (v === undefined || v === null || v === '') return fallback
  const n = Number(v)
  if (!Number.isFinite(n) || n < low || n > high) throw new PageToolError('bad-args', `${what} is ${low} to ${high}: not ${String(v)}.`)
  return n
}
const colour = (v: unknown, fallback: string) => {
  if (v === undefined || v === null || v === '') return fallback
  const s = String(v).trim(), hex = /^#?([0-9a-f]{6})$/i.exec(s)
  if (!hex) throw new PageToolError('bad-args', `A color is like #e60000: not ${s}.`)
  return `#${hex[1]!.toLowerCase()}`
}

/** A file's pages changed by one of the pipeline's steps, saved as a new version */
function byStep(make: (args: Record<string, unknown>) => Step, done: (args: Record<string, unknown>) => string, label: { en: string; ko: string }, unchanged?: string, longest = LONGEST): PageTool {
  return {
    run: async (args) => {
      const step = make(args), node = await fileFor(args.file), signal = AbortSignal.timeout(longest)
      const w = await workOn(node, signal, args), { doc, close } = w
      try {
        const size = w.size ?? (unchanged ? (await build(doc)).size : 0)
        const [out] = await runPipeline({ id: 'askcat', name: '', steps: [step] }, [], [doc], doc.name, () => {}, signal)
        if (!out) throw new PageToolError('failed', 'Nothing came of it.')
        if (unchanged && out.blob.size >= size) return { text: unchanged.replace('{name}', node.name), data: { file: node.id, name: node.name } }
        return await finished(w, { blob: out.blob }, done(args), label)
      } finally { close() }
    },
  }
}

/** A text box written on a page as Markup writes one: upright, as big as its words, in their own fonts whatever the script */
const addText: PageTool = {
  run: async (args) => {
    const text = String(args.text ?? '').replace(/\\n/g, '\n')
    if (!text.trim()) throw new PageToolError('bad-args', 'text is empty: give the words to write.')
    const x = num(args.x, 0, 0, 100, 'x') / 100, y = num(args.y, 0, 0, 100, 'y') / 100, size = num(args.size, 12, 4, 200, 'size'), color = colour(args.color, '#000000')
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGEST)
    const w = await workOn(node, signal, args), { doc, close } = w
    try {
      const at = Number(args.page) - 1, page = doc.pages[at]
      if (!page) throw new PageToolError('bad-args', `It has ${doc.pages.length} pages: page is 1 to ${doc.pages.length}.`)
      const box: Markup = { id: crypto.randomUUID(), color, opacity: 1, time: Date.now(), kind: 'text', box: { left: x, top: y, width: Math.max(0.05, Math.min(0.9, 1 - x)), height: 0 }, text, size, align: 'top left', turn: 0, hugs: true }
      const pages: Page[] = doc.pages.map((p, i) => (i === at ? { ...p, markups: [...(p.markups ?? []), box] } : p))
      return await finished(w, { pages }, `Wrote on page ${at + 1} of {name}`, { en: 'Add text', ko: '글 넣기' })
    } finally { close() }
  },
}

/** The file asked for, opened for reading (`then`), closed after */
async function reading<T>(asked: unknown, then: (doc: OpenDocument, node: Node, signal: AbortSignal) => Promise<T>): Promise<T> {
  const node = await fileFor(asked), signal = AbortSignal.timeout(LONGEST)
  const { doc, close } = await opened(node, signal)
  try { return await then(doc, node, signal) } finally { close() }
}
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text)

const hiddenPrompts: PageTool = {
  run: (args) => reading(args.file, async (doc, node, signal) => {
    const { found, bare } = await findHidden(doc, () => {}, signal)
    const out = found.slice(0, 100).map((h) => ({ ...(h.number ? { page: h.number } : {}), where: h.where, ...(h.field && { field: h.field }), text: cut(h.text, 400), why: h.why, for_an_ai: h.asks }))
    return { data: { file: node.id, name: node.name, found: out, total: found.length, ...(bare && { pages_without_text: bare, note: 'Pages without text (scans) were not looked at: recognize their text first (ocr).' }) } }
  }),
}

const bibtex: PageTool = {
  run: (args) => reading(args.file, async (doc, node) => {
    const seen = await seenIn(doc)
    return { text: entryOf(seen), data: { file: node.id, name: node.name, guessed_title: seen.guessed, ...(seen.doi && { doi: seen.doi }), ...(seen.arxiv && { arxiv: seen.arxiv }) } }
  }),
}
const lookUpBibtex: PageTool = {
  run: (args) => reading(args.file, async (doc, node, signal) => {
    const seen = await seenIn(doc)
    if (!seen.doi && !seen.arxiv && !seen.title) throw new PageToolError('not-found', 'Nothing in it to look it up by (no DOI, arXiv number or title).')
    const found = await foundFor(seen, signal)
    return found ? { text: entryOf(found), data: { file: node.id, name: node.name, found: true } } : { text: `Not found where papers are kept; as written in it:\n${entryOf(seen)}`, data: { file: node.id, name: node.name, found: false } }
  }),
}

async function refsOf(doc: OpenDocument): Promise<Reference[]> {
  const pages: { pieces: Awaited<ReturnType<typeof textOfPage>>; height: number }[] = []
  for (const page of doc.pages) pages.push({ pieces: await textOfPage(page), height: getSource(page.sourceId)!.sizes[page.index]![page.rotation % 180 ? 'width' : 'height'] })
  return referencesIn(pages)
}
const refRow = (r: Reference, i: number) => ({ n: i + 1, ...(r.label && { label: r.label }), text: cut(r.text, 600), kind: r.kind, page: r.at.page + 1, ...(r.doi && { doi: r.doi }), ...(r.arxiv && { arxiv: r.arxiv }) })
const references: PageTool = {
  run: (args) => reading(args.file, async (doc, node) => {
    const refs = await refsOf(doc)
    if (!refs.length) return { text: `No list of references was found in "${node.name}".`, data: { file: node.id, name: node.name, references: [] } }
    return { data: { file: node.id, name: node.name, references: refs.slice(0, 300).map(refRow), total: refs.length } }
  }),
}
const checkReferences: PageTool = {
  run: (args) => reading(args.file, async (doc, node, signal) => {
    const refs = await refsOf(doc), start = Math.max(1, Math.floor(num(args.start, 1, 1, 100000, 'start'))), count = Math.floor(num(args.count, 20, 1, 20, 'count'))
    if (!refs.length) throw new PageToolError('not-found', `No list of references was found in "${node.name}".`)
    if (start > refs.length) throw new PageToolError('bad-args', `It lists ${refs.length} references: start is 1 to ${refs.length}.`)
    const some = refs.slice(start - 1, start - 1 + count), out: Record<string, unknown>[] = new Array(some.length)
    // (four at a time, as the reference check does)
    let next = 0
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let i = next++; i < some.length; i = next++) {
        const r = some[i]!, c = await check(r, signal).catch(() => null)
        out[i] = { ...refRow(r, start - 1 + i), verdict: c?.verdict ?? 'unsure', ...(c?.differences.length && { differences: c.differences }), ...(c?.why && { why: c.why }), ...(c?.published && { published_as: c.published }), ...(c?.wrongId && { wrong_id: c.wrongId }) }
      }
    }))
    return { data: { file: node.id, name: node.name, checked: out, total: refs.length, ...(start - 1 + count < refs.length && { next: start + count }) } }
  }),
}

const compared: PageTool = {
  run: (args) => reading(args.file, async (a, first, signal) => {
    const node = await fileFor(args.other), { doc: b, close } = await opened(node, signal)
    try {
      const c = await compare(a.pages, b.pages, () => {}, signal)
      const side = (x: { text: string; at: { page: number }[] } | null) => (x ? { text: cut(x.text, 300), pages: [...new Set(x.at.map((p) => p.page + 1))] } : null)
      return { data: {
        earlier: { file: first.id, name: first.name }, later: { file: node.id, name: node.name }, total: c.changes.length,
        changes: c.changes.slice(0, 150).map((x) => ({ ...(x.look && { look: x.look }), before: side(x.before), after: side(x.after) })),
        ...(c.gone.length && { pages_gone: c.gone.map((n) => n + 1) }), ...(c.bare && { pages_without_text: c.bare }),
      } }
    } finally { close() }
  }),
}

// ---- forms
async function fieldsIn(doc: OpenDocument): Promise<{ field: Field; page: number }[]> {
  const out: { field: Field; page: number }[] = [], seen = new Set<string>()
  for (const [i, p] of doc.pages.entries()) for (const field of await fieldsOn(getSource(p.sourceId)!, p.index)) {
    if (seen.has(field.name) && field.kind !== 'radio') continue
    seen.add(field.name); out.push({ field, page: i + 1 })
  }
  return out
}
const fieldRow = ({ field: f, page }: { field: Field; page: number }) => ({
  name: f.name, kind: f.kind, page, value: f.value, ...(f.hint && { hint: f.hint }), ...(f.readOnly && { read_only: true }), ...(f.required && { required: true }),
  ...((f.kind === 'check' || f.kind === 'radio') && { on: f.on }), ...((f.kind === 'choice' || f.kind === 'list') && { options: f.options.map((o) => o.value), several: f.several }),
})
const formFields: PageTool = {
  run: (args) => reading(args.file, async (doc, node) => {
    const all = await fieldsIn(doc)
    return { data: { file: node.id, name: node.name, fields: all.slice(0, 500).map(fieldRow), total: all.length } }
  }),
}
/** "name=value" said, as the fields have them (a check box's on or off as its own values; a list's several, by |) */
function valuesFor(args: Record<string, unknown>, all: { field: Field; page: number }[]): { name: string; was: string; now: string | string[]; page: number }[] {
  const said = Array.isArray(args.values) ? args.values.map(String) : []
  if (!said.length) throw new PageToolError('bad-args', 'values is empty: give "name=value" for each field (form_fields lists them).')
  return said.map((line) => {
    const at = line.indexOf('='), name = at < 0 ? '' : line.slice(0, at).trim(), value = at < 0 ? '' : line.slice(at + 1)
    const there = all.filter((x) => x.field.name === name)
    if (!there.length) throw new PageToolError('not-found', `No field called ${JSON.stringify(name || line)}: form_fields lists them.`)
    const f = there[0]!.field
    if (f.readOnly) throw new PageToolError('bad-args', `${name} can't be filled in (it's read-only).`)
    let now: string | string[] = value
    if (f.kind === 'check') now = /^(on|yes|true|1|checked|✓|x)$/i.test(value.trim()) ? f.on : 'Off'
    else if (f.kind === 'radio') {
      const onOf = (x: Field) => ('on' in x ? x.on : ''), pick = there.find((x) => onOf(x.field).toLowerCase() === value.trim().toLowerCase())
      if (!pick) throw new PageToolError('bad-args', `${name} is one of ${there.map((x) => onOf(x.field)).join(', ')}.`)
      now = onOf(pick.field)
    }
    else if (f.kind === 'choice' || f.kind === 'list') {
      const picked = f.several ? value.split('|').map((v) => v.trim()) : [value.trim()], known = new Set(f.options.map((o) => o.value))
      const wrong = picked.find((v) => !known.has(v) && f.kind === 'list')
      if (wrong !== undefined) throw new PageToolError('bad-args', `${name} has no option ${JSON.stringify(wrong)}: it's one of ${[...known].join(', ')}.`)
      now = f.several ? picked : picked[0]!
    } else if (f.kind === 'sign') throw new PageToolError('bad-args', `${name} is a place for a signature: use sign there instead.`)
    const was = Array.isArray(f.value) ? f.value.join(' | ') : f.value
    return { name, was, now, page: there[0]!.page }
  })
}
const fillForm: PageTool = {
  card: (args, lang) => reading(args.file, async (doc, node) => {
    const v = valuesFor(args, await fieldsIn(doc)), shown = (x: string | string[]) => (Array.isArray(x) ? x.join(' | ') : x)
    const text = lang === 'ko' ? `"${node.name}"의 양식 칸 ${v.length}개를 채워 새 버전으로 저장합니다. 이전 버전은 dbcat에 남습니다.` : `Fills in ${v.length} field${v.length === 1 ? '' : 's'} of "${node.name}", saved as a new version. The earlier version stays in dbcat.`
    return {
      text: await whereSaid(text, node), marks: [...new Set(v.map((x) => `${node.id}/p${x.page}`))],
      view: { v: 1, summary: text.slice(0, 200), blocks: [{ type: 'changes', id: 'fields', fields: [{ key: 'value', label: lang === 'ko' ? '값' : 'Value' }],
        rows: v.map((x) => ({ id: `f${v.indexOf(x)}`, text: cut(x.name, 200), aside: lang === 'ko' ? `${x.page}쪽` : `p. ${x.page}`, cells: { value: { was: cut(x.was, 200), now: cut(shown(x.now), 200) } } })) }] },
    }
  }),
  run: (args, { answer }) => {
    const node_ = fileFor(args.file)
    return node_.then(async (node) => {
      const signal = AbortSignal.timeout(LONGEST), w = await workOn(node, signal, args), { doc, close } = w
      try {
        let v = valuesFor(args, await fieldsIn(doc))
        // (the card's ticks: only those still ticked)
        const ticked = answer?.fields as Record<string, unknown> | undefined
        if (ticked && typeof ticked === 'object') v = v.filter((_, i) => Array.isArray(ticked[`f${i}`]) && (ticked[`f${i}`] as unknown[]).length > 0)
        if (!v.length) return { text: 'Nothing was filled in: the person ticked none of them.', data: { file: node.id } }
        const fields = Object.fromEntries(v.map((x) => [x.name, x.now]))
        const pages: Page[] = doc.pages.map((p) => ({ ...p, fields: { ...p.fields, ...fields } }))
        return await finished(w, { pages }, `Filled in ${v.length} field${v.length === 1 ? '' : 's'} of {name}`, { en: 'Fill in the form', ko: '양식 채우기' })
      } finally { close() }
    })
  },
}

// ---- a signature: one of the person's own, picked on the card (never chosen by the model); locked ones aren't offered (they need the vault)
/** A data: URL's picture, read here (the page's CSP lets fetch take no data: URL) */
function blobOf(url: string): Blob {
  const at = url.indexOf(','), head = url.slice(5, at), body = url.slice(at + 1)
  if (!url.startsWith('data:') || at < 0) throw new PageToolError('failed', 'That signature could not be read.')
  const bytes = head.endsWith(';base64') ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body))
  return new Blob([bytes], { type: head.split(';')[0] || 'image/png' })
}
/** A signature small enough for the card (a data: WebP, under corecat's 48 KB), to be seen as it's picked; null: it couldn't be made so */
async function small(url: string): Promise<string | null> {
  const bitmap = await createImageBitmap(blobOf(url))
  try {
    for (const wide of [320, 220, 140]) {
      const w = Math.min(wide, bitmap.width), h = Math.max(1, Math.round((bitmap.height * w) / bitmap.width)), canvas = new OffscreenCanvas(w, h)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
      if (blob.size <= 46 * 1024) return await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = fail; r.readAsDataURL(blob) })
    }
    return null
  } finally { bitmap.close() }
}
const kept = () => (accountDoc()?.signatures ?? []).filter((x) => !!x.url).map((x) => ({ id: x.id, url: x.url! }))
const sign: PageTool = {
  card: async (args, lang) => {
    const list = kept(), node = await fileFor(args.file), name = node.name, page = Number(args.page)
    if (!list.length) throw new PageToolError('not-found', "No signature is kept in pdfcat's Sign (or only locked ones): the person makes one there first.")
    if (!Number.isInteger(page) || page < 1) throw new PageToolError('bad-args', 'page is the page to sign, from 1.')
    const text = lang === 'ko' ? `"${name}" ${page}쪽에 서명을 넣어 새 버전으로 저장합니다. 넣을 서명을 고르세요.` : `Signs page ${page} of "${name}" with the signature picked here, saved as a new version.`
    return { text: await whereSaid(text, node), marks: [`${node.id}/p${page}`], view: { v: 1, summary: text.slice(0, 200), blocks: [{ type: 'choice', id: 'signature', label: lang === 'ko' ? '서명 (서명하기 목록의 순서대로)' : 'Signature (in the order of Sign\'s list)', required: true,
      options: await Promise.all(list.map(async (x, i) => ({ id: x.id, text: lang === 'ko' ? `${i + 1}번째 서명` : `Signature ${i + 1}`, ...(await small(x.url).then((picture) => (picture ? { picture } : {}), () => ({}))) }))),
      ...(list.length === 1 && { value: list[0]!.id }) }] } }
  },
  run: async (args, { answer }) => {
    const picked = typeof answer?.signature === 'string' ? answer.signature : '', one = kept().find((x) => x.id === picked)
    if (!one) throw new PageToolError('bad-args', 'No signature was picked on the card: only the person picks one.')
    const x = num(args.x, 0, 0, 100, 'x') / 100, y = num(args.y, 0, 0, 100, 'y') / 100, w = num(args.width, 25, 2, 100, 'width') / 100
    const blob = blobOf(one.url), bitmap = await createImageBitmap(blob), ratio = bitmap.height / bitmap.width
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGEST), on = await workOn(node, signal, args), { doc, close } = on
    try {
      const at = Number(args.page) - 1, page = doc.pages[at]
      if (!page) throw new PageToolError('bad-args', `It has ${doc.pages.length} pages: page is 1 to ${doc.pages.length}.`)
      const sheet = getSource(page.sourceId)!.sizes[page.index]!, h = (w * sheet.width * ratio) / sheet.height
      const mark: Markup = { id: crypto.randomUUID(), color: '#000000', opacity: 1, time: Date.now(), kind: 'picture', box: { left: x, top: y, width: w, height: h }, picture: { blob, ...size, name: 'signature' }, way: 0 }
      const pages: Page[] = doc.pages.map((p, i) => (i === at ? { ...p, markups: [...(p.markups ?? []), mark] } : p))
      return await finished(on, { pages }, `Signed page ${at + 1} of {name}`, { en: 'Sign', ko: '서명' })
    } finally { close() }
  },
}

// ---- a copy locked with a password: typed by the person on the card (a secret field: masked, never shown back, never kept by askcat),
// as Protect makes one; the password is never in what's said back
const protect: PageTool = {
  run: async (args, { answer }) => {
    const password = typeof answer?.password === 'string' ? answer.password : ''
    if (!password) throw new PageToolError('bad-args', 'No password was typed on the card: only the person types it there.')
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGEST), { doc, close } = await opened(node, signal)
    try {
      const stem = node.name.replace(/\.pdf$/i, ''), asked = String(args.name ?? '').trim().replace(/[\\/]/g, '_').slice(0, 200)
      const name = /\.pdf$/i.test(asked || 'x') && asked ? asked : `${asked || `${stem} (locked)`}.pdf`
      const blob = await write({ blobs: [await build(doc)], protect: { lock: { algorithm: 'AES-256', open: password, owner: '', may: { printing: true, copying: true, changing: true } }, signing: null }, cover: null })
      let made: Node
      try { made = await files.upload(blob, { parent: node.parent ?? undefined, name, type: 'application/pdf', conflict: 'rename' }) }
      catch (e) {
        if (e instanceof FilesError && e.status === 507) throw new PageToolError('too-big', 'There is no room for it: the account is over its storage quota, or the disk is full.')
        throw e
      }
      return {
        text: `Made "${made.name}", a copy of "${node.name}" locked with the password the person typed (AES-256), beside it. Undo takes it away. pdfcat's tools can't read the locked copy.`,
        data: { file: made.id, name: made.name, of: node.id },
        undo: { label: { en: 'Protect', ko: '암호 걸기' }, changes: [{ kind: 'file', file: made.id, object: made.object }] },
      }
    } finally { close() }
  },
}

// ---- askcat's changes the plugin makes (rotate, delete_pages, reorder, crop, annotate), made here instead when the file is open here
// (plugin.py asks first: 'open_change'): in the open document as the person's own would be, unsaved, one step (ask-open.ts). Pages are
// counted as they're shown here. {change: null}: not open here (or not this way), and the plugin saves a new version as before
const MARK_COLORS: Record<string, string> = { yellow: '#ffd83b', green: '#5ed666', blue: '#5ca8ff', pink: '#ff80c0', red: '#e63c32' }
function pagesSaid(said: unknown, count: number, what = 'pages', doc?: OpenDocument): number[] {
  const s = String(said ?? 'all').trim()
  if (!s || /^(all|\*)$/i.test(s)) return Array.from({ length: count }, (_, i) => i + 1)
  if (/^(odd|even)$/i.test(s)) return Array.from({ length: count }, (_, i) => i + 1).filter((n) => n % 2 === (/^odd$/i.test(s) ? 1 : 0))
  // (the page in sight, of that document: the reading pane's)
  if (/^(this( page)?|here|current)$/i.test(s)) {
    const id = sightNow()?.pageId, at = doc && id ? doc.pages.findIndex((p) => p.id === id) : -1
    if (at < 0) throw new PageToolError('bad-args', 'Which page is in sight is not known here: give its number.')
    return [at + 1]
  }
  const groups = parseRanges(s, count)
  if (!groups) throw new PageToolError('bad-args', `${what} is like "3", "3-5" or "1,4", within its ${count} pages (as open in pdfcat): not ${JSON.stringify(s)}.`)
  return groups.flat()
}
async function changeAsked(d: Record<string, unknown>): Promise<Record<string, unknown>> {
  const here = openHere(String(d.file ?? ''), typeof d.object === 'string' ? d.object : null), op = (d.op ?? {}) as Record<string, unknown>
  if (!here) return { change: null }
  const pages = here.pages, count = pages.length, kind = String(op.kind ?? '')
  let next: Page[] | null = null
  if (kind === 'rotate') {
    const by = Number(op.degrees), these = new Set(pagesSaid(op.pages, count))
    if (![90, 180, 270].includes(by)) throw new PageToolError('bad-args', 'degrees is 90, 180 or 270.')
    next = pages.map((p, i) => (these.has(i + 1) ? { ...p, rotation: p.rotation + by } : p))
  } else if (kind === 'delete_pages') {
    const these = new Set(pagesSaid(op.pages, count, 'pages', here))
    if (these.size >= count) throw new PageToolError('bad-args', 'That is every page: at least one must stay.')
    next = pages.filter((_, i) => !these.has(i + 1))
  } else if (kind === 'reorder') {
    const order = pagesSaid(op.order, count, 'order')
    if (order.length !== count || new Set(order).size !== count) throw new PageToolError('bad-args', `order has every page once, ${count} of them (as open in pdfcat).`)
    next = order.map((n) => pages[n - 1]!)
  } else if (kind === 'crop') {
    // (asked of the source right after its pages were made a new document here: that new one's, never the source's)
    const made = madeJustNow(here.id, pagesSaid(op.pages, count, 'pages', here))
    if (made) {
      const d = store.get().docs.find((x) => x.id === made.made)!, at = new Set(pagesSaid(op.pages, count, 'pages', here).map((n) => made.numbers.indexOf(n) + 1))
      const m = (op.margins ?? {}) as Record<string, number>, [t, r, b, l] = ['top', 'right', 'bottom', 'left'].map((k) => Math.max(0, Math.min(0.45, Number(m[k]) || 0))) as [number, number, number, number]
      const next = d.pages.map((p, i) => { if (!at.has(i + 1)) return p; const was = toShown(p.crop, p.rotation), shown = { left: was.left + l * was.width, top: was.top + t * was.height, width: was.width * (1 - l - r), height: was.height * (1 - t - b) }; return { ...p, crop: fromShown(shown, p.rotation) ?? undefined } })
      return { change: changeOpen(d, next), pages: next.length, note: `cropped in "${d.name}" (the new document just made), not in the source` }
    }
    const these = new Set(pagesSaid(op.pages, count, 'pages', here)), m = (op.margins ?? {}) as Record<string, number>
    const [t, r, b, l] = ['top', 'right', 'bottom', 'left'].map((k) => Math.max(0, Math.min(0.45, Number(m[k]) || 0))) as [number, number, number, number]
    next = pages.map((p, i) => {
      if (!these.has(i + 1)) return p
      const was = toShown(p.crop, p.rotation), shown = { left: was.left + l * was.width, top: was.top + t * was.height, width: was.width * (1 - l - r), height: was.height * (1 - t - b) }
      return { ...p, crop: fromShown(shown, p.rotation) ?? undefined }
    })
  } else if (kind === 'annotate') {
    const at = Number(op.page) - 1, page = pages[at], words = String(op.text ?? '').trim(), note = String(op.note ?? '').trim()
    if (!page) throw new PageToolError('bad-args', `It has ${count} pages (as open in pdfcat): page is 1 to ${count}.`)
    const color = MARK_COLORS[String(op.color ?? 'yellow')] ?? MARK_COLORS.yellow!
    let mark: Markup
    const found = words ? (await placed([page], [{ page: 1, text: words, why: '', kind: null }])).placed[0] : undefined
    if (words && !found) return { change: null } // (not found so here: the plugin's own finding, on the file)
    if (op.what === 'highlight') {
      if (!found) throw new PageToolError('bad-args', 'A highlight needs the text to go over: give text.')
      mark = { ...highlightOf(found, { color, opacity: 0.55 }), ...(note && { text: note }) }
    } else {
      const right = found ? Math.min(0.95, Math.max(...found.lines.map((x) => x.left + x.width)) + 0.01) : 0.04, top = found ? Math.min(...found.lines.map((x) => x.top)) : 0.04
      mark = { id: crypto.randomUUID(), kind: 'note', color: '#f79a3b', opacity: 1, time: Date.now(), at: [right, top], text: note }
    }
    next = pages.map((p, i) => (i === at ? { ...p, markups: [...(p.markups ?? []), mark] } : p))
    return { change: changeOpen(here, next), pages: next.length, over: found?.found ?? '' }
  } else if (kind === 'edit_annotations') {
    // (each by its id from the plugin's annotations tool, "page:place" in the file: that annotation of the file's page, wherever the
    // page is in the document open here; changed or taken away as Markup does it: the file's own left out, a changed copy among its marks)
    const source = getSource(here.baseId)
    if (!source) return { change: null }
    await readMarks(source)
    // (pdf-lib only now, as the plugin asks: it isn't in what the page loads first)
    const { PDFArray, PDFDocument, PDFName, PDFRef } = await import('@cantoo/pdf-lib')
    const lib = await PDFDocument.load(await source.blob.arrayBuffer(), { updateMetadata: false }), sheets = lib.getPages()
    const edits = (Array.isArray(op.edits) ? op.edits : []) as { id?: string; remove?: boolean; color?: string; note?: string | null }[]
    let changed = 0, removed = 0
    next = [...pages]
    for (const e of edits) {
      const [p, k] = String(e.id ?? '').split(':').map(Number) as [number, number]
      const list = sheets[p - 1]?.node.lookup(PDFName.of('Annots')), ref = list instanceof PDFArray && Number.isInteger(k) ? list.get(k) : undefined
      if (list instanceof PDFArray && Number.isInteger(k) && k < list.size() && !(ref instanceof PDFRef)) return { change: null } // (written in the list itself, as PDFium writes them: not one of the marks read here; changed in the file, as before)
      if (!(ref instanceof PDFRef)) throw new PageToolError('not-found', `There is no annotation ${String(e.id)}: list them again (the file may have changed).`)
      const annot = `${ref.objectNumber}R${ref.generationNumber || ''}` /* (as pdf/annotate.ts's nameOf) */, at = next.findIndex((pg) => pg.sourceId === source.id && pg.index === p - 1)
      if (at < 0) throw new PageToolError('not-found', `Page ${p} of the file, with ${String(e.id)}, is no longer in the document open in pdfcat (taken out there).`)
      const pg = next[at]!, mine = pg.markups?.find((m) => m.annot === annot), theirs = pg.without?.includes(annot) ? undefined : marksInFile(pg).find((m) => m.annot === annot)
      const was = mine ?? theirs
      if (!was) throw new PageToolError('not-found', `${String(e.id)} was taken away in pdfcat already.`)
      const rest = (pg.markups ?? []).filter((m) => m.annot !== annot), without = [...new Set([...(pg.without ?? []), annot])]
      if (e.remove) { next[at] = { ...pg, markups: rest, without }; removed++; continue }
      const now = { ...was, id: mine?.id ?? crypto.randomUUID(), time: Date.now(), ...(e.color && { color: e.color }), ...(e.note != null && 'text' in was && { text: String(e.note) }) } as Markup
      next[at] = { ...pg, markups: [...rest, now], without }
      changed++
    }
    return { change: changeOpen(here, next), pages: next.length, changed, removed }
  } else if (kind === 'flatten') {
    // (as Flatten does it, of the document as it is here; only the pages asked take the flattened ones)
    const these = new Set(pagesSaid(op.pages, count, 'pages', here)), made = await flat(await build(here)), fresh = await pagesOf(made.blob, here.name)
    if (fresh.length !== count) return { change: null }
    next = pages.map((p, i) => (these.has(i + 1) ? fresh[i]! : p))
  } else return { change: null }
  return { change: changeOpen(here, next), pages: next.length }
}

// ======== the rest of pdfcat's Tools, given to askcat as tools (the user, 2026-12-31: "도구에 있는 것들 전부"), each with its panel's own
// options and defaults: export, straighten, draw a shape, make a PDF of files, a word OCR read wrong written right, a web page as a
// PDF, extract/split/merge/save a copy of a document open here, and the pipelines (list, read, make, change, delete, run)

/** Pages said ("3", "2-5", "all", "odd", "even"), in the order said */
function pagesIn(said: unknown, count: number, doc?: OpenDocument): number[] {
  return pagesSaid(said, count, 'pages', doc)
}
/** A file written by the page's own saving code, caught here instead of going to the device */
function caught(name: string): { handle: FileSystemFileHandle; blob: () => Blob } {
  const parts: BlobPart[] = []
  const handle = { kind: 'file', name, createWritable: async () => ({ write: async (p: BlobPart | Blob) => { parts.push(p) }, close: async () => {}, abort: async () => { parts.length = 0 } }) }
  return { handle: handle as unknown as FileSystemFileHandle, blob: () => new Blob(parts) }
}
/** A file made, put in dbcat beside the one it's of (the person's My files, for one open here only), as the step's change */
async function putBeside(node: Node, blob: Blob, name: string, type: string): Promise<{ made: Node; change: { kind: 'file'; file: string; object: string | null } }> {
  try {
    const made = await files.upload(blob, { parent: isHandle(node.id) ? undefined : node.parent ?? undefined, name, type, conflict: 'rename' })
    return { made, change: { kind: 'file', file: made.id, object: made.object ?? null } }
  } catch (e) {
    if (e instanceof FilesError && e.status === 507) throw new PageToolError('too-big', 'There is no room for it: the account is over its storage quota, or the disk is full.')
    throw e
  }
}
const stemOf = (name: string) => name.replace(/\.pdf$/i, '')

// ---- Export to (the dialog's: PNG at 150 dpi first; Word and PowerPoint with tables as tables, PowerPoint editable)
const EXPORTS: Record<string, { as: string; ending: string; mime: string }> = {
  png: { as: 'image/png', ending: 'png', mime: 'image/png' }, jpeg: { as: 'image/jpeg', ending: 'jpg', mime: 'image/jpeg' }, jpg: { as: 'image/jpeg', ending: 'jpg', mime: 'image/jpeg' },
  docx: { as: 'docx', ending: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  pptx: { as: 'pptx', ending: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  xlsx: { as: 'xlsx', ending: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  md: { as: 'markdown', ending: 'md', mime: 'text/markdown' }, markdown: { as: 'markdown', ending: 'md', mime: 'text/markdown' },
  html: { as: 'html', ending: 'html', mime: 'text/html' }, txt: { as: 'text', ending: 'txt', mime: 'text/plain' }, text: { as: 'text', ending: 'txt', mime: 'text/plain' },
  pdfa: { as: 'pdfa', ending: 'pdf', mime: 'application/pdf' },
}
const exportTo: PageTool = {
  run: async (args) => {
    const f = EXPORTS[String(args.format ?? 'png').toLowerCase()]
    if (!f) throw new PageToolError('bad-args', `format is one of ${Object.keys(EXPORTS).join(', ')}.`)
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGER), w = await workOn(node, signal, args), { doc, close } = w
    try {
      const numbers = pagesIn(args.pages, doc.pages.length, doc), from = [{ doc, pages: numbers.map((n) => ({ page: doc.pages[n - 1]!, number: n })) }]
      const image = f.as === 'image/png' || f.as === 'image/jpeg', digits = String(doc.pages.length).length
      const name = image ? (numbers.length === 1 ? `${stemOf(node.name)}-${String(numbers[0]).padStart(digits, '0')}.${f.ending}` : `${stemOf(node.name)}.zip`) : f.as === 'pdfa' ? `${stemOf(node.name)} (PDF-A).pdf` : `${stemOf(node.name)}.${f.ending}`
      const what = (image ? { as: f.as, dpi: num(args.dpi, 150, 36, 600, 'dpi'), from } : f.as === 'pptx' ? { as: 'pptx', editable: args.editable !== false, tables: args.tables !== false, from } : f.as === 'docx' ? { as: 'docx', tables: args.tables !== false, from } : { as: f.as, from }) as Export
      const out = caught(name)
      try { await exportAs(what, { handle: out.handle, name }, () => {}, signal) } catch (e) { if (e instanceof NoTextError) throw new PageToolError('bad-args', 'Nothing is written on those pages to take out (scans?): recognize their text first (ocr), or export them as images.'); throw e }
      const { made, change } = await putBeside(node, out.blob(), name, image && numbers.length > 1 ? 'application/zip' : f.mime)
      return { text: `Exported ${numbers.length === doc.pages.length ? 'all of' : `pages ${numbers.join(', ')} of`} "${node.name}" as "${made.name}", beside it in dbcat. Undo takes it away.`, data: { file: made.id, name: made.name }, undo: { label: { en: 'Export', ko: '내보내기' }, changes: [change] } }
    } finally { close() }
  },
}

// ---- Straighten (tilt): each page laid level, by the angle said or as found (the dialog's first guess); light kept as it is
const straighten: PageTool = {
  run: async (args) => {
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGER), w = await workOn(node, signal, args), { doc, close } = w
    try {
      const numbers = pagesIn(args.pages, doc.pages.length, doc), pages = numbers.map((n) => doc.pages[n - 1]!)
      const angle = args.angle === undefined || args.angle === null || args.angle === '' ? null : num(args.angle, 0, -45, 45, 'angle')
      const set = angle === null ? undefined : new Map(pages.map((p) => [p.id, { turn: 0, angle: -angle }]))
      const plans = await plansFor(pages, { straight: true, set }, () => {}, signal)
      const { pages: fixed } = await fix(doc, plans, signal)
      if (!fixed.size) return { text: `The pages of "${node.name}" are level already: nothing was changed.`, data: { file: node.id, name: node.name } }
      const next = doc.pages.map((p) => fixed.get(p.id) ?? p)
      return await finished(w, w.here ? { pages: next } : { blob: await build({ ...doc, pages: next }) }, `Straightened ${fixed.size} page${fixed.size === 1 ? '' : 's'} of {name}`, { en: 'Straighten', ko: '기울기 바로잡기' })
    } finally { close() }
  },
}

// ---- Draw a shape (Markup's: a rectangle, an ellipse, a check mark, a cross, a line, an arrow), in red as Markup's ink, 2 pt
const DRAWN = ['rectangle', 'ellipse', 'triangle', 'star', 'heart', 'check', 'cross', 'line', 'arrow'] as const
const draw: PageTool = {
  run: async (args) => {
    const shape = String(args.shape ?? 'rectangle') as (typeof DRAWN)[number]
    if (!DRAWN.includes(shape)) throw new PageToolError('bad-args', `shape is one of ${DRAWN.join(', ')}.`)
    const x = num(args.x, 10, 0, 100, 'x') / 100, y = num(args.y, 10, 0, 100, 'y') / 100, wd = num(args.width, 20, 0.5, 100, 'width') / 100, ht = num(args.height, shape === 'line' || shape === 'arrow' ? 0 : 10, 0, 100, 'height') / 100
    const color = colour(args.color, '#e60000'), line = num(args.line_width, 2, 0.25, 40, 'line_width'), fill = args.fill ? colour(args.fill, color) : undefined
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGEST), w = await workOn(node, signal, args), { doc, close } = w
    try {
      const at = Number(args.page) - 1, page = doc.pages[at]
      if (!page) throw new PageToolError('bad-args', `It has ${doc.pages.length} pages: page is 1 to ${doc.pages.length}.`)
      const sheet = getSource(page.sourceId)!.sizes[page.index]!, common = { id: crypto.randomUUID(), color, opacity: 1, time: Date.now() }
      // (its box is as shown, from the page's top left; kept in parts of the page as it is in its file)
      const box = turnedBack({ left: x, top: y, width: wd, height: ht }, page.rotation)
      let mark: Markup
      if (shape === 'line' || shape === 'arrow') {
        const [a, b] = [pointFrom([x, y], page.rotation), pointFrom([x + wd, y + ht], page.rotation)]
        mark = { ...common, kind: shape, from: a, to: b, width: line }
      } else if (shape === 'cross') {
        mark = { ...common, kind: 'ink', strokes: [[[box.left, box.top], [box.left + box.width, box.top + box.height]], [[box.left + box.width, box.top], [box.left, box.top + box.height]]], width: line }
      } else {
        const name: ShapeName = shape === 'rectangle' ? 'rect' : shape
        mark = { ...common, kind: 'shape', shape: name, contours: shapeIn(name, box, (box.width * sheet.width) / Math.max(1e-6, box.height * sheet.height)), width: line, ...(fill && { fill }), way: Math.round(page.rotation / 90) % 4 }
      }
      const pages: Page[] = doc.pages.map((p, i) => (i === at ? { ...p, markups: [...(p.markups ?? []), mark] } : p))
      return await finished(w, { pages }, `Drew ${shape === 'ellipse' || shape === 'arrow' ? 'an' : 'a'} ${shape} on page ${at + 1} of {name}`, { en: 'Draw', ko: '도형 그리기' })
    } finally { close() }
  },
}

// ---- Correct a word OCR read wrong (the review's): on a page whose text pdfcat recognized here
const correctOcr: PageTool = {
  run: async (args) => {
    const node = await fileFor(args.file), signal = AbortSignal.timeout(LONGEST), w = await workOn(node, signal, args), { doc, close } = w
    try {
      if (!w.here) throw new PageToolError('bad-args', 'Only a document open in pdfcat whose text pdfcat recognized (ocr) there can have its words written right: open it there first.')
      const at = Number(args.page) - 1, page = doc.pages[at], wrong = String(args.wrong ?? '').trim(), right = String(args.right ?? '').trim()
      if (!page) throw new PageToolError('bad-args', `It has ${doc.pages.length} pages: page is 1 to ${doc.pages.length}.`)
      if (!page.over) throw new PageToolError('bad-args', `Page ${at + 1} has no text recognized in pdfcat (ocr it first, or its text is the file's own).`)
      if (!wrong || !right) throw new PageToolError('bad-args', 'wrong (the word as read) and right (as it should be) are both needed.')
      const words = await wordsIn(getSource(page.over.sourceId)!.blob, page.over.index), there = words.flatMap((x, k) => (x.text === wrong ? [k] : []))
      if (!there.length) throw new PageToolError('not-found', `"${wrong}" is not among the words read on page ${at + 1}.`)
      const made = await openSource(await fixedWords(getSource(page.over.sourceId)!.blob, page.over.index, Object.fromEntries(there.map((k) => [k, right]))))
      const pages = doc.pages.map((p, i) => (i === at ? { ...p, over: { sourceId: made.id, index: page.over!.index } } : p))
      return await finished(w, { pages }, `Wrote "${right}" for "${wrong}" (${there.length} time${there.length === 1 ? '' : 's'}) in the text read on page ${at + 1} of {name}`, { en: 'Correct OCR text', ko: 'OCR 글자 고치기' })
    } finally { close() }
  },
}

// ---- Make a PDF of files in dbcat: pictures into one (the Images dialog's: each page as big as its picture, no margin; read too
// only if asked), and each Word, PowerPoint, Excel, Markdown or HTML file into one of its own; beside the first in dbcat
async function anyFile(asked: unknown): Promise<Node> {
  const r = await hub.api('GET', `/api/pdfcat/tool-any-file?${new URLSearchParams({ file: String(asked ?? '') })}`)
  if (r.status !== 200) throw new PageToolError(r.status === 404 ? 'not-found' : 'bad-args', (r.body && typeof r.body === 'object' && 'detail' in r.body ? String((r.body as { detail: unknown }).detail) : '') || 'That file could not be found.')
  const f = r.body as { id: string; to_give: boolean }
  return f.to_give ? files.pick(f.id, 'read') : files.get(f.id)
}
const makePdf: PageTool = {
  run: async (args) => {
    const asked = Array.isArray(args.files) ? args.files.map(String) : []
    if (!asked.length) throw new PageToolError('bad-args', 'files is empty: give the pictures or documents (their ids or names in dbcat).')
    const nodes = await Promise.all(asked.map(anyFile)), signal = AbortSignal.timeout(LONGER)
    const read = await Promise.all(nodes.map(async (n) => new File([await files.read(n.id, { version: n.object })], n.name, { type: n.type ?? '' })))
    const pictures = read.filter((f) => isImage(f)), writing = read.filter((f) => !isImage(f) && isWriting(f)), other = read.filter((f) => !isImage(f) && !isWriting(f))
    if (other.length) throw new PageToolError('bad-args', `${other.map((f) => `"${f.name}"`).join(', ')}: not a picture, nor a Word, PowerPoint, Excel, Markdown or HTML file.`)
    const layout = { paper: args.paper === 'a4' ? 'a4' : 'image', margin: num(args.margin, 0, 0, 50, 'margin') } as const
    const made: { made: Node; change: { kind: 'file'; file: string; object: string | null } }[] = []
    if (pictures.length) {
      const words = args.ocr ? await readImages(pictures, () => {}, signal) : undefined
      const first = stemOf(pictures[0]!.name.replace(/\.\w+$/, '')), name = `${pictures.length > 1 ? `${first} (+${pictures.length - 1})` : first}.pdf`
      made.push(await putBeside(nodes[read.indexOf(pictures[0]!)]!, await write({ blobs: pictures, layout, words }), name, 'application/pdf'))
    }
    for (const f of writing) made.push(await putBeside(nodes[read.indexOf(f)]!, await (await import('./pdf/sheets')).fileToPdf(f, () => {}, signal), `${f.name.replace(/\.\w+$/, '')}.pdf`, 'application/pdf'))
    return { text: `Made ${made.map((m) => `"${m.made.name}"`).join(', ')} in dbcat, beside ${made.length === 1 ? 'the first file' : 'their files'}. Undo takes ${made.length === 1 ? 'it' : 'them'} away.`, data: { files: made.map((m) => ({ file: m.made.id, name: m.made.name })) }, undo: { label: { en: 'Make a PDF', ko: 'PDF 만들기' }, changes: made.map((m) => m.change) } }
  },
}

// ---- A web page as a PDF (the extension reads it, in the person's browser; it opens here, unsaved, as the page's own Web does)
const webToPdf: PageTool = {
  run: async (args) => {
    const url = String(args.url ?? '').trim()
    if (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url)) throw new PageToolError('bad-args', 'url is a web address, from http:// or https://.')
    const before = new Set(store.get().docs.map((d) => d.id))
    readWeb(url)
    const doc = await new Promise<OpenDocument | null>((done) => {
      const timer = setTimeout(() => { off(); done(null) }, 90_000)
      const off = store.subscribe(() => { const d = store.get().docs.find((x) => !before.has(x.id)); if (d) { clearTimeout(timer); off(); done(d) } })
    })
    if (!doc) throw new PageToolError('failed', "The page wasn't read: pdfcat's browser extension reads web pages, and it isn't there, or the page couldn't be reached.")
    return { text: `Read ${url} as "${doc.name}" (${doc.pages.length} pages), open in pdfcat, not saved yet. For tools its file is ${handleOf(doc)}.`, data: { file: handleOf(doc), name: doc.name, pages: doc.pages.length } }
  },
}

// ---- Extract, split, merge, save a copy, of documents open here (by their handles): as the page does them, in the workspace
/** A figure's or a table's area on a page, from what's on it (pdf.js: its pictures, drawings and text pieces), in parts of the page as
 *  it is in its file; null if none is found with confidence. The drawings and pictures are gathered into clusters (6 pt apart at most),
 *  the text in or touching them taken too (axis labels, legends, (a)/(b)); the cluster nearest the caption on its side (above a
 *  figure's, below a table's) grown by what's close to it (subfigures side by side, their labels), never body text (wide lines of
 *  words, a paragraph), another caption or a running header; joined with the caption's lines; kept to the caption's column when it's
 *  one column wide; 4 pt around it */
type B = { x0: number; y0: number; x1: number; y1: number }
const meets = (a: B, b: B, gap = 0) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap
const joined = (a: B, b: B): B => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })
const LABEL = /^\s*(figure|fig\.?|table|tab\.?|그림|표)\s*([0-9]+|[ivx]+)/i
async function figureCrop(page: Page, label: string): Promise<Crop | null> {
  const cap = await captionOn(page, label)
  if (!cap?.caption || !cap.parts.length) return null
  const source = getSource(page.sourceId)
  if (!source) return null
  const r = await readText(source, page.index), W = r.width, H = r.height
  const found = await shapesOf(await getPage(source, page.index), 0)
  // (text, as lines: pieces on one baseline, near each other)
  type Line = { b: B; size: number; text: string; gappy: boolean }
  const pieces = r.pieces.filter((p) => p.text.trim()).map((p) => ({ b: { x0: p.x, y0: p.y - 0.82 * p.size, x1: p.x + p.width, y1: p.y + 0.24 * p.size }, size: p.size, text: p.text }))
  pieces.sort((a, b) => a.b.y1 - b.b.y1 || a.b.x0 - b.b.x0)
  const lines: (Line & { gaps: number[] })[] = []
  for (const p of pieces) {
    const l = lines.find((x) => Math.abs(x.b.y1 - p.b.y1) < p.size * 0.5 && p.b.x0 - x.b.x1 < p.size * 2.5 && p.b.x1 > x.b.x0 - p.size)
    if (l) { l.gaps.push(p.b.x0 - l.b.x1); l.b = joined(l.b, p.b); l.text += ' ' + p.text; l.size = Math.max(l.size, p.size) }
    else lines.push({ b: { ...p.b }, size: p.size, text: p.text, gappy: false, gaps: [] })
  }
  for (const l of lines) l.gappy = l.gaps.some((g) => g > l.size * 1.5)
  // (the caption: its first line, then the lines after it in its column while they go on as a paragraph does)
  const c0 = cap.parts.map((x) => ({ x0: x.left * W, y0: x.top * H, x1: (x.left + x.width) * W, y1: (x.top + x.height) * H })).reduce(joined)
  const first = lines.find((l) => meets(l.b, c0)) ?? { b: c0, size: 10, text: '', gappy: false }
  let capB = { ...first.b }
  for (const l of lines.filter((x) => x.b.y0 > first.b.y0 + 1).sort((a, b) => a.b.y0 - b.b.y0)) {
    if (l.b.x0 > capB.x1 + first.size || l.b.x1 < capB.x0 - first.size) continue // (another column's)
    if (l.b.y0 - capB.y1 > first.size * 0.9 || l.b.x0 < capB.x0 - first.size * 2 || l.b.x0 > capB.x0 + first.size * 4 || LABEL.test(l.text)) break
    capB = joined(capB, l.b)
  }
  // (two columns: lines of words on both sides of the middle; the caption's column, unless it's wider than one)
  const mid = W / 2, words = lines.filter((l) => l.b.x1 - l.b.x0 > W * 0.25 && !l.gappy)
  const two = words.filter((l) => l.b.x1 < mid + 4).length >= 3 && words.filter((l) => l.b.x0 > mid - 4).length >= 3
  const col: [number, number] = two && capB.x1 < mid + 8 ? [0, mid] : two && capB.x0 > mid - 8 ? [mid, W] : [0, W]
  const colW = col[1] - col[0], inCol = (b: B) => b.x1 > col[0] - 2 && b.x0 < col[1] + 2
  // (body text: a wide line of words with another like it just above or below it; a running header or a page number at the edge)
  const body = new Set(lines.filter((l) => l.b.x1 - l.b.x0 > colW * 0.6 && !l.gappy && lines.some((m) => m !== l && m.b.x1 - m.b.x0 > colW * 0.6 && !m.gappy && Math.abs(m.b.y0 - l.b.y0) < l.size * 2.2)))
  const edge = (b: B) => b.y1 < H * 0.07 || b.y0 > H * 0.93
  const texts = lines.filter((l) => !body.has(l) && !edge(l.b) && inCol(l.b) && !meets(l.b, capB, -1) && !LABEL.test(l.text))
  // (the drawings and pictures: not the page's background, nor dust)
  const marks = [...found.images, ...found.others, ...found.shapes.map((x) => x.box)]
    .filter((b) => (b.x1 - b.x0 > 1 || b.y1 - b.y0 > 1) && (b.x1 - b.x0) * (b.y1 - b.y0) < W * H * 0.8 && inCol(b) && !edge(b))
  const clusters: B[] = []
  for (const m of marks) {
    let b = { ...m }
    for (let k = clusters.length - 1; k >= 0; k--) if (meets(clusters[k]!, b, 6)) { b = joined(b, clusters[k]!); clusters.splice(k, 1) }
    clusters.push(b)
  }
  for (let again = true; again;) { again = false; for (let i = 0; i < clusters.length; i++) for (let j = clusters.length - 1; j > i; j--) if (meets(clusters[i]!, clusters[j]!, 6)) { clusters[i] = joined(clusters[i]!, clusters[j]!); clusters.splice(j, 1); again = true } }
  const figure = cap.kind === 'figure', side = (b: B) => (figure ? b.y1 <= capB.y0 + 3 : b.y0 >= capB.y1 - 3)
  const gap = (b: B) => (figure ? capB.y0 - b.y1 : b.y0 - capB.y1)
  const near = clusters.filter((b) => side(b) && gap(b) < H * 0.35 && b.x1 > capB.x0 - colW * 0.2 && b.x0 < capB.x1 + colW * 0.2).sort((a, b) => gap(a) - gap(b))
  let box: B | null = near[0] ?? null
  // (a table without rules: its rows, the lines just below its caption, cells apart)
  if (!box && !figure) {
    for (const l of lines.filter((x) => x.b.y0 >= capB.y1 - 1 && inCol(x.b)).sort((a, b) => a.b.y0 - b.b.y0)) {
      if ((box ? l.b.y0 - box.y1 : l.b.y0 - capB.y1) > l.size * 2.2 || (body.has(l) && !l.gappy) || LABEL.test(l.text)) break
      box = box ? joined(box, l.b) : { ...l.b }
    }
  }
  if (!box) return null
  // (grown: the text in or touching it, the drawings beside it on its side (subfigures), till nothing more is close; a table's rows
  // are further apart than a figure's labels)
  const reach = figure ? 4 : 12
  for (let grew = true; grew;) {
    grew = false
    for (const l of texts) if (side(l.b) && meets(l.b, box, reach) && !(l.b.x0 >= box.x0 && l.b.x1 <= box.x1 && l.b.y0 >= box.y0 && l.b.y1 <= box.y1)) { box = joined(box, l.b); grew = true }
    for (const c of clusters) if (c !== box && side(c) && !(c.x0 >= box.x0 && c.x1 <= box.x1 && c.y0 >= box.y0 && c.y1 <= box.y1)) {
      const overlap = Math.min(c.y1, box.y1) - Math.max(c.y0, box.y0), across = Math.min(c.x1, box.x1) - Math.max(c.x0, box.x0)
      if (meets(c, box, figure ? 8 : 12) || (overlap > 0.4 * Math.min(c.y1 - c.y0, box.y1 - box.y0) && across > -colW * 0.5)) { box = joined(box, c); grew = true }
    }
  }
  // (a table's last rule: a thin line as wide as it, just below)
  if (!figure) for (const c of clusters) if (c.y1 - c.y0 < 3 && c.x1 - c.x0 >= (box.x1 - box.x0) * 0.8 && c.y0 >= box.y1 - 1 && c.y0 - box.y1 < first.size * 3) box = joined(box, c)
  let all = joined(box, capB)
  if (col[1] - col[0] < W) all = { ...all, x0: Math.max(all.x0, col[0]), x1: Math.min(all.x1, col[1]) }
  const m = 4, x0 = Math.max(0, all.x0 - m), y0 = Math.max(0, all.y0 - m), x1 = Math.min(W, all.x1 + m), y1 = Math.min(H, all.y1 + m)
  if ((x1 - x0) * (y1 - y0) < W * H * 0.01) return null
  return { left: x0 / W, top: y0 / H, width: (x1 - x0) / W, height: (y1 - y0) / H }
}

// (the last made of an open document here (extract): a crop of the same pages asked of it right after is the made one's, never the source's)
let lastMade: { from: string; numbers: number[]; made: string; at: number } | null = null
export const madeJustNow = (from: string, numbers: number[]) =>
  lastMade && lastMade.from === from && Date.now() - lastMade.at < 120_000 && numbers.every((n) => lastMade!.numbers.includes(n)) && store.get().docs.find((d) => d.id === lastMade!.made) ? lastMade : null

/** A document open here; else the file from dbcat, opened apart (what's made of it opens here, and the file stays as it is) */
async function docOf(f: unknown): Promise<{ doc: OpenDocument; open: boolean }> {
  const x = openHere(String(f ?? ''))
  if (x) return { doc: x, open: true }
  if (isHandle(String(f ?? ''))) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
  const node = await fileFor(f), { doc } = await opened(node, AbortSignal.timeout(LONGEST))
  return { doc: { ...doc, name: node.name }, open: false }
}
/** A figure's or table's page and its area: on the pages said first, else anywhere in it (the model may have said the page in sight);
 *  not-found, said plainly, if its caption isn't in it or its area can't be found with confidence */
/** The page drawn small with the area kept marked (the rest dimmed), for the card: a data: WebP under corecat's 48 KB, or null */
async function keptPicture(page: Page, crop: Crop): Promise<string | null> {
  const source = getSource(page.sourceId)
  if (!source) return null
  try {
    for (const long of [520, 400, 300]) {
      const drawn = await drawnOf(source, page.index, long, AbortSignal.timeout(20_000)), c = document.createElement('canvas')
      c.width = drawn.width; c.height = drawn.height
      const pen = c.getContext('2d')!, [x, y, w, h] = [crop.left * c.width, crop.top * c.height, crop.width * c.width, crop.height * c.height]
      pen.drawImage(drawn, 0, 0); pen.fillStyle = 'rgba(20, 24, 40, 0.45)'
      pen.fillRect(0, 0, c.width, y); pen.fillRect(0, y + h, c.width, c.height - y - h); pen.fillRect(0, y, x, h); pen.fillRect(x + w, y, c.width - x - w, h)
      pen.strokeStyle = '#4a72d8'; pen.lineWidth = 3; pen.strokeRect(x, y, w, h)
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/webp', 0.75))
      if (blob && blob.size <= 46 * 1024) return await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = fail; r.readAsDataURL(blob) })
    }
  } catch (e) { console.error(e) }
  return null
}

async function figureIn(doc: OpenDocument, label: string, pages?: number[]): Promise<{ n: number; crop: Crop }> {
  const order = [...new Set([...(pages ?? []), ...doc.pages.map((_, i) => i + 1)])]
  let captioned = 0
  for (const n of order) {
    const c = await captionOn(doc.pages[n - 1]!, label)
    if (!c?.caption) continue
    captioned ||= n
    const crop = await figureCrop(doc.pages[n - 1]!, label)
    if (crop) return { n, crop }
  }
  throw new PageToolError('not-found', captioned ? `"${label}" is on p. ${captioned} of "${doc.name}", but its picture or drawing couldn't be found there with confidence: nothing was cropped. Tell the person so, in words; or crop by margins.`
    : `There is no "${label}" in "${doc.name}" (no caption with it, as its text reads; a scan's text needs recognizing first): nothing was cropped. Tell the person so, in words.`)
}

async function openMake(d: Record<string, unknown>): Promise<Record<string, unknown>> {
  const what = String(d.make ?? '')
  const named = (fallback: string) => (typeof d.name === 'string' && d.name.trim() ? d.name.trim().replace(/[\\/]/g, '_').replace(/(?<!\.pdf)$/i, '.pdf') : fallback)
  const NEW = 'It is open in pdfcat as a new document, not saved yet (saved when the person saves it); the source is as it was.'
  if (what === 'extract') {
    const { doc, open } = await docOf(d.file), numbers = pagesIn(d.pages, doc.pages.length, open ? doc : undefined), part = partOf(doc, numbers)
    part.name = named(`${stemOf(doc.name)} (p. ${numbers.join(', ')}).pdf`)
    const change = madeOpen([part], open ? [doc] : [], true)
    lastMade = open ? { from: doc.id, numbers, made: part.id, at: Date.now() } : null
    return { change, text: `Made "${part.name}" of page${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')} of "${doc.name}". ${NEW} For tools its file is ${handleOf(part)}. Undo takes it away.`, data: { file: handleOf(part), name: part.name, pages: part.pages.length } }
  }
  if (what === 'crop_new') {
    // (pages of it as a new document, each cropped: to a figure or table by its caption, or by margins as shown)
    const { doc, open } = await docOf(d.file), label = typeof d.figure === 'string' ? d.figure.trim() : ''
    let numbers = d.pages !== undefined && d.pages !== '' ? pagesIn(d.pages, doc.pages.length, open ? doc : undefined) : []
    // (a figure: where it is, the pages said tried first, then the whole document)
    const fig = label ? await figureIn(doc, label, numbers) : null
    if (fig) numbers = [fig.n]
    if (!numbers.length) throw new PageToolError('bad-args', 'Say which pages (pages) or which figure (figure).')
    const part = partOf(doc, numbers)
    if (fig) part.pages[0] = { ...part.pages[0]!, crop: fig.crop }
    else {
      const m = (d.margins ?? {}) as Record<string, number>, [t, r, b, l] = ['top', 'right', 'bottom', 'left'].map((k) => Math.max(0, Math.min(0.45, Number(m[k]) || 0))) as [number, number, number, number]
      part.pages = part.pages.map((p) => { const was = toShown(p.crop, p.rotation), shown = { left: was.left + l * was.width, top: was.top + t * was.height, width: was.width * (1 - l - r), height: was.height * (1 - t - b) }; return { ...p, crop: fromShown(shown, p.rotation) ?? undefined } })
    }
    part.name = named(`${stemOf(doc.name)} (${label || `p. ${numbers.join(', ')}`}).pdf`)
    return { change: madeOpen([part], open ? [doc] : [], true), text: `Made "${part.name}": page${numbers.length === 1 ? '' : 's'} ${numbers.join(', ')} of "${doc.name}", cropped${label ? ` to ${label} with its caption` : ''}. ${NEW} For tools its file is ${handleOf(part)}. Undo takes it away.`, data: { file: handleOf(part), name: part.name, pages: part.pages.length, ...(fig && { page: fig.n, crop: fig.crop }) } }
  }
  if (what === 'split') {
    const { doc, open } = await docOf(d.file), n = doc.pages.length, at = String(d.at ?? '').trim(), every = Number(d.every ?? 0)
    const starts = at ? [...new Set([1, ...pagesSaid(at, n)])].sort((a, b) => a - b) : every >= 1 ? Array.from({ length: Math.ceil(n / every) }, (_, i) => i * every + 1) : null
    if (!starts) throw new PageToolError('bad-args', 'Say where the parts start (at: "4,9") or how many pages each has (every).')
    const parts = starts.map((s, i) => partOf(doc, Array.from({ length: (starts[i + 1] ?? n + 1) - s }, (_, k) => s + k)))
    if (parts.length < 2) throw new PageToolError('bad-args', 'That makes one part only: nothing to split.')
    return { change: madeOpen(parts, open ? [doc] : [], true), text: `Split "${doc.name}" into ${parts.length} documents (${parts.map((p) => `"${p.name}"`).join(', ')}). They are open in pdfcat as new documents, not saved yet; the source is as it was. Undo takes them away.`, data: { files: parts.map((p) => ({ file: handleOf(p), name: p.name, pages: p.pages.length })) } }
  }
  if (what === 'merge') {
    const got = await Promise.all((Array.isArray(d.files) ? d.files : []).map(docOf)), docs = got.map((x) => x.doc)
    if (docs.length < 2) throw new PageToolError('bad-args', 'Merging takes two documents or more.')
    const name = named(`${stemOf(docs[0]!.name)} (merged).pdf`), one = mergeDocs(docs, name)
    return { change: madeOpen([one], got.filter((x) => x.open).map((x) => x.doc), true), text: `Merged ${docs.map((x) => `"${x.name}"`).join(', ')} into "${name}". ${NEW} For tools its file is ${handleOf(one)}. Undo takes it away.`, data: { file: handleOf(one), name, pages: one.pages.length } }
  }
  if (what === 'save_copy') {
    const { doc } = await docOf(d.file), name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().replace(/[\\/]/g, '_').replace(/(?<!\.pdf)$/i, '.pdf') : doc.name
    const { made, change } = await putBeside({ id: handleOf(doc), name: doc.name } as unknown as Node, await build(doc), name, 'application/pdf')
    return { change, text: `Saved a copy of "${doc.name}" as it is here in dbcat, as "${made.name}" (in My files). Undo takes it away.`, data: { file: made.id, name: made.name } }
  }
  throw new PageToolError('bad-args', `Not done here: ${what}.`)
}

// ---- Pipelines (the Pipelines dialog's): kept with the account (account.ts), every step with the dialog's defaults
const STEP_OPTIONS = 'pages: all|odd|even, or numbers (never list the odd or even pages: a pipeline runs on files of other lengths); merge{name, order: listed|name}, split{by: every|parts|ranges, every: 1, parts: 2, ranges: "1-3, 4-6"}, pick{pages: "1"}, rotate{by: 90|180|270 (90), pages: all}, trim{around: 3 (mm), pages}, watermark{text, size: 0.7, angle: 45, opacity: 0.18, color: #e60000, under: false, tiled: false, pages}, numbering{format: n, at: bottom center, start: 1, size: 10, color: #333333, pages}, ocr{again: false}, scan{tone: true, straight: true}, compress{level: fine|usual|most (usual)}, flatten, archive (PDF/A), each{steps}, if{when: more|fewer|name, than: 10, text, steps}, call{pipeline: its name}, note{text}'
function stepFrom(o: unknown, all: Pipeline[]): Step {
  if (!o || typeof o !== 'object') throw new PageToolError('bad-args', `A step is an object with its kind: ${STEP_OPTIONS}.`)
  const g = o as Record<string, unknown>, kind = String(g.kind ?? '') as StepKind
  if (!STEP_KINDS.includes(kind)) throw new PageToolError('bad-args', `A step's kind is one of ${STEP_KINDS.join(', ')}: not ${JSON.stringify(g.kind)}.`)
  const s = newStep(kind) as Record<string, unknown>
  const pick = (v: unknown): Which => {
    const t = String(v ?? 'all').trim().toLowerCase()
    if (!t || t === 'all') return { of: 'all', some: '' }
    if (t === 'odd' || t === 'even') return { of: t, some: '' }
    // (a list of exactly the odd pages, or the even, from the first: said as odd or even, for a pipeline goes on files of other lengths)
    const n = (parseRanges(t, 100_000) ?? []).flat().sort((a, b) => a - b)
    if (n.length >= 2 && n.every((x, i) => x === n[0]! + 2 * i) && (n[0] === 1 || n[0] === 2)) return { of: n[0] === 1 ? 'odd' : 'even', some: '' }
    return { of: 'some', some: String(v) }
  }
  if ('which' in s && (g.pages !== undefined || g.which !== undefined)) s.which = pick(g.pages ?? g.which)
  if (kind === 'watermark' || kind === 'numbering') { const m = { ...(s.mark as Record<string, unknown>) }; for (const k of Object.keys(m)) if (g[k] !== undefined) m[k] = typeof m[k] === 'number' ? Number(g[k]) : typeof m[k] === 'boolean' ? !!g[k] : String(g[k]); s.mark = m }
  if (kind === 'call') { const p = all.find((x) => x.id === g.pipeline || x.name === g.pipeline); if (!p) throw new PageToolError('not-found', `No pipeline called ${JSON.stringify(g.pipeline)} to call.`); s.pipeline = p.id }
  for (const k of Object.keys(s)) if (!['id', 'kind', 'which', 'mark', 'steps', 'pipeline'].includes(k) && g[k] !== undefined) s[k] = typeof s[k] === 'number' ? Number(g[k]) : typeof s[k] === 'boolean' ? !!g[k] : String(g[k])
  if ('steps' in s) s.steps = (Array.isArray(g.steps) ? g.steps : []).map((x) => stepFrom(x, all))
  return s as Step
}
const stepsFrom = (said: unknown, all: Pipeline[]): Step[] => {
  let list: unknown = said
  if (typeof said === 'string') try { list = JSON.parse(said) } catch { throw new PageToolError('bad-args', `steps is a JSON list of steps: ${STEP_OPTIONS}.`) }
  if (!Array.isArray(list) || !list.length) throw new PageToolError('bad-args', `steps is a list of one step or more: ${STEP_OPTIONS}.`)
  return list.map((x) => stepFrom(x, all))
}
/** A step as the model reads it: its kind and options, no ids */
const shownStep = (s: Step, all: Pipeline[]): Record<string, unknown> => {
  const { id: _, ...rest } = s as Step & Record<string, unknown>
  if (s.kind === 'call') return { kind: 'call', pipeline: all.find((p) => p.id === s.pipeline)?.name ?? s.pipeline }
  if ('steps' in s) return { ...rest, steps: s.steps.map((x) => shownStep(x, all)) }
  return rest
}
const pipelineOf = (asked: unknown, all = keptPipelines()) => {
  const p = all.find((x) => x.id === asked) ?? all.find((x) => x.name === String(asked ?? '')) ?? all.find((x) => x.name.toLowerCase() === String(asked ?? '').trim().toLowerCase())
  if (!p) throw new PageToolError('not-found', `No pipeline called ${JSON.stringify(asked)}: list_pipelines lists them.`)
  return p
}
const nowPipelines = () => keptPipelines()
const listPipelines: PageTool = { run: () => { const all = keptPipelines(); return { data: { pipelines: all.map((p) => ({ name: p.name, steps: p.steps.map((s) => s.kind) })) }, ...(!all.length && { text: 'No pipelines are kept yet.' }) } } }
const readPipeline: PageTool = { run: (args) => { const all = keptPipelines(), p = pipelineOf(args.pipeline, all); return { data: { name: p.name, steps: p.steps.map((s) => shownStep(s, all)) } } } }
const makePipeline: PageTool = {
  run: (args) => {
    const all = keptPipelines(), name = String(args.name ?? '').trim()
    if (!name) throw new PageToolError('bad-args', 'name is the pipeline\'s name.')
    if (all.some((p) => p.name === name)) throw new PageToolError('bad-args', `A pipeline is called "${name}" already: change that one (edit_pipeline), or give another name.`)
    const p: Pipeline = { id: crypto.randomUUID(), name, steps: stepsFrom(args.steps, all) }
    return { text: `Made the pipeline "${name}" (${p.steps.map((s) => s.kind).join(' → ')}). Undo takes it away.`, data: { name, steps: p.steps.map((s) => shownStep(s, [...all, p])) }, undo: { label: { en: 'Make a pipeline', ko: '파이프라인 만들기' }, changes: [pipelinesChanged(all, [...all, p], keepPipelines, nowPipelines)] } }
  },
}
const editPipeline: PageTool = {
  run: (args) => {
    const all = keptPipelines(), p = pipelineOf(args.pipeline, all), name = typeof args.name === 'string' && args.name.trim() ? args.name.trim() : p.name
    if (name !== p.name && all.some((x) => x.name === name)) throw new PageToolError('bad-args', `A pipeline is called "${name}" already.`)
    const now: Pipeline = { ...p, name, steps: args.steps !== undefined && args.steps !== '' ? stepsFrom(args.steps, all) : p.steps }
    return { text: `Changed the pipeline "${p.name}"${name !== p.name ? `, now "${name}"` : ''} (${now.steps.map((s) => s.kind).join(' → ')}). Undo puts it back.`, data: { name, steps: now.steps.map((s) => shownStep(s, all)) }, undo: { label: { en: 'Change a pipeline', ko: '파이프라인 고치기' }, changes: [pipelinesChanged(all, all.map((x) => (x.id === p.id ? now : x)), keepPipelines, nowPipelines)] } }
  },
}
const deletePipeline: PageTool = {
  run: (args) => {
    const all = keptPipelines(), p = pipelineOf(args.pipeline, all)
    return { text: `Deleted the pipeline "${p.name}". Undo puts it back.`, data: { name: p.name }, undo: { label: { en: 'Delete a pipeline', ko: '파이프라인 삭제' }, changes: [pipelinesChanged(all, all.filter((x) => x.id !== p.id), keepPipelines, nowPipelines)] } }
  },
}
/** A pipeline run on files (open here, by their handles or as they are here; or in dbcat), as Run does: as many out as in, each the
 *  one it was made of, changed (in place if open here, else a new version); otherwise new documents (in the workspace, if any was open
 *  here; else new files beside the first in dbcat) */
const runPipe: PageTool = {
  run: async (args) => {
    const all = keptPipelines(), p = pipelineOf(args.pipeline, all), asked = Array.isArray(args.files) ? args.files.map(String) : []
    if (!asked.length) throw new PageToolError('bad-args', 'files is empty: give the documents to run it on (their handles, ids or names).')
    const signal = AbortSignal.timeout(LONGER), nodes = await Promise.all(asked.map(fileFor)), worked = await Promise.all(nodes.map((n) => workOn(n, signal, { [OPEN]: true })))
    try {
      const outs = await runPipeline(p, all, worked.map((w) => w.doc), `${stemOf(nodes[0]!.name)} (${p.name}).pdf`, () => {}, signal)
      const changes: unknown[] = [], said: string[] = []
      if (args.in_place !== true) {
        // (as Run, then Open here: each made opens as a document of its own, not saved yet, beside what it was made of, shown; those
        // it was made of stay as they were)
        const docs = await Promise.all(outs.map((o) => docOfMade(o.blob, o.name))), open = worked.filter((w) => w.here).map((w) => w.here!)
        // (each under the one it was made of, when as many came out as went in; else under the first open one)
        docs.forEach((d, i) => { const of = outs.length === worked.length ? worked[i]!.here : open[0]; if (of) d.parentId = of.id })
        changes.push(madeOpen(docs, open, true))
        said.push(`Ran "${p.name}": opened ${docs.map((d) => `"${d.name}" (${d.pages.length} page${d.pages.length === 1 ? '' : 's'}; for tools ${handleOf(d)})`).join(', ')} in pdfcat as new documents, not saved yet; ${worked.length === 1 ? 'the one it ran on is' : 'those it ran on are'} as ${worked.length === 1 ? 'it was' : 'they were'}.`)
      } else if (outs.length === worked.length) {
        for (const [i, w] of worked.entries()) {
          const got = await finished(w, { blob: outs[i]!.blob }, `Ran "${p.name}" on {name}`, { en: 'Run a pipeline', ko: '파이프라인 실행' })
          changes.push(...(got.undo?.changes ?? [])); said.push(got.text ?? '')
        }
      } else {
        const open = worked.filter((w) => w.here).map((w) => w.here!)
        if (open.length) {
          const docs = await Promise.all(outs.map(async (o) => ({ ...newDocument(o.name, '', 0), pages: await pagesOf(o.blob, o.name), name: o.name })))
          for (const d of docs) d.baseId = d.pages[0]?.sourceId ?? d.baseId
          changes.push(madeOpen(docs as OpenDocument[], open)); said.push(`Ran "${p.name}": made ${docs.map((d) => `"${d.name}"`).join(', ')}, open in pdfcat, not saved yet.`)
        } else for (const o of outs) { const m = await putBeside(nodes[0]!, o.blob, o.name, 'application/pdf'); changes.push(m.change); said.push(`Made "${m.made.name}" beside "${nodes[0]!.name}" in dbcat.`) }
      }
      return { text: `${said.join(' ')} Undo takes it back.`, data: { pipeline: p.name, made: outs.map((o) => o.name) }, undo: { label: { en: 'Run a pipeline', ko: '파이프라인 실행' }, changes } }
    } finally { worked.forEach((w) => w.close()) }
  },
}

export const PAGE_TOOLS: Record<string, PageTool> = {
  watermark: byStep((a) => {
    const text = String(a.text ?? '').trim()
    if (!text) throw new PageToolError('bad-args', 'text is empty: give the watermark\'s words.')
    return { ...newStep('watermark'), mark: { ...WATERMARK, text, color: colour(a.color, WATERMARK.color), opacity: num(a.opacity, WATERMARK.opacity * 100, 5, 100, 'opacity') / 100, angle: num(a.angle, WATERMARK.angle, -360, 360, 'angle'), tiled: !!a.tiled, under: !!a.under }, which: which(a.pages) } as Step
  }, (a) => `Put the watermark "${String(a.text)}" on {name}`, { en: 'Watermark', ko: '워터마크' }),
  page_numbers: byStep((a) => {
    const format = (a.format ?? NUMBERING.format) as Numbering['format'], at = (a.at ?? NUMBERING.at) as Numbering['at']
    if (!FORMATS.includes(format)) throw new PageToolError('bad-args', `format is one of ${FORMATS.join(', ')}.`)
    return { ...newStep('numbering'), mark: { ...NUMBERING, format, at, start: num(a.start, 1, -100000, 100000, 'start'), size: num(a.size, NUMBERING.size, 4, 72, 'size') }, which: which(a.pages) } as Step
  }, () => 'Numbered the pages of {name}', { en: 'Page numbers', ko: '쪽 번호' }),
  ocr: byStep((a) => ({ ...newStep('ocr'), again: !!a.again }) as Step, () => 'Recognized the text of {name}', { en: 'Recognize text', ko: '글자 인식' }, undefined, LONGER),
  improve_scan: byStep((a) => ({ ...newStep('scan'), tone: a.tone !== false, straight: a.straight !== false }) as Step, () => 'Improved the scanned pages of {name}', { en: 'Improve scan', ko: '스캔 보정' }, undefined, LONGER),
  compress: byStep((a) => {
    const level = String(a.level ?? 'usual')
    if (!['fine', 'usual', 'most'].includes(level)) throw new PageToolError('bad-args', 'level is fine, usual or most.')
    return { ...newStep('compress'), level } as Step
  }, (a) => `Made {name} smaller (${String(a.level ?? 'usual')})`, { en: 'Compress', ko: '압축' }, '"{name}" is as small as it gets at that level already: nothing was changed.', LONGER),
  make_pdfa: byStep(() => newStep('archive'), () => 'Made {name} a PDF/A', { en: 'PDF/A', ko: 'PDF/A' }, undefined, LONGER),
  trim_margins: byStep((a) => ({ ...newStep('trim'), around: num(a.around, 3, 0, 50, 'around'), which: which(a.pages) }) as Step, () => 'Trimmed the margins of {name}', { en: 'Trim margins', ko: '여백 자르기' }),
  add_text: addText,
  hidden_prompts: hiddenPrompts, bibtex, look_up_bibtex: lookUpBibtex, references, check_references: checkReferences, compare: compared,
  form_fields: formFields, fill_form: fillForm, sign, protect,
  export_as: exportTo, straighten, draw, correct_ocr: correctOcr, make_pdf: makePdf, web_to_pdf: webToPdf,
  list_pipelines: listPipelines, read_pipeline: readPipeline, make_pipeline: makePipeline, edit_pipeline: editPipeline, delete_pipeline: deletePipeline, run_pipeline: runPipe,
}

// (the page tools that change a file: run in the window where the person sees it open, if one does; else here, saved as a new version)
const CHANGING = new Set(['watermark', 'page_numbers', 'ocr', 'improve_scan', 'compress', 'make_pdfa', 'trim_margins', 'add_text', 'fill_form', 'sign', 'export_as', 'straighten', 'draw', 'correct_ocr', 'run_pipeline'])
// A handle's document is open in one of this browser's windows only: every tool on one goes there (its card too)
function routed(name: string, tool: PageTool): PageTool {
  const changing = CHANGING.has(name)
  return {
    ...tool,
    ...(tool.card && { card: async (args, lang) => {
      const file = String(args.file ?? ''), w = isHandle(file) ? await where(file) : null
      if (isHandle(file) && !w) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
      return w && !w.here ? (await askWindow(w.tab, 'card', { name, args, lang }, 30_000)) as PageToolCard : tool.card!(args, lang)
    } }),
    run: async (args, how) => {
      const file = String(args.file ?? (Array.isArray(args.files) ? args.files[0] : '') ?? '')
      if (!changing && !isHandle(file)) return tool.run(args, how)
      const node = isHandle(file) ? null : await fileFor(file), w = node ? await where(node.id, node.object) : await where(file)
      if (isHandle(file) && !w) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
      if (w && !w.here) return (await askWindow(w.tab, 'tool', { name, args, answer: how.answer, lang: how.lang })) as PageToolAnswer
      return tool.run({ ...args, [OPEN]: !!w }, how)
    },
  }
}
onAsked('tool', async (b) => {
  const tool = PAGE_TOOLS[String(b.name)]
  if (!tool) throw new PageToolError('no-tool', 'No such tool.')
  return tool.run({ ...(b.args as Record<string, unknown>), [OPEN]: true }, { lang: b.lang === 'ko' ? 'ko' : 'en', answer: (b.answer ?? null) as Record<string, unknown> | null, working: () => {} })
})
onAsked('card', async (b) => {
  const tool = PAGE_TOOLS[String(b.name)]
  if (!tool?.card) throw new PageToolError('no-tool', 'No such tool.')
  return tool.card(b.args as Record<string, unknown>, b.lang === 'ko' ? 'ko' : 'en')
})
onAsked('open_change', async (d) => changeAsked(d))
onAsked('open_make', async (d) => openMake(d))
onAsked('open_doc', async (d) => aboutOpen(String(d.file ?? ''), d))
onAsked('figure_check', async (d) => { const { doc } = await docOf(d.file), got = await figureIn(doc, String(d.figure ?? '').trim(), d.pages ? pagesIn(d.pages, doc.pages.length) : []); return { page: got.n, crop: got.crop, picture: await keptPicture(doc.pages[got.n - 1]!, got.crop) } })
/** A document open here, as the plugin's tools need it: its name, its pages, and the text of those asked (`pages`: from 1, 10 at most) */
async function aboutOpen(file: string, d: Record<string, unknown>): Promise<Record<string, unknown>> {
  const doc = openHere(file)
  if (!doc) return { open: false }
  const asked = (Array.isArray(d.pages) ? d.pages : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= doc.pages.length).slice(0, 10)
  const texts = await Promise.all(asked.map(async (n) => ({ page: n, text: flatText(await textOfPage(doc.pages[n - 1]!)) })))
  return { open: true, name: doc.name, pages: doc.pages.length, texts }
}
const flatText = (pieces: { text: string; endsLine?: boolean }[]) => pieces.map((p) => p.text + (p.endsLine ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim()

let serving: (() => void) | null = null
/** This page answers pdfcat's page tools (while it's open; the newest of the account's is asked) */
export function servePdfcatTools() {
  serving ??= servePageTools('pdfcat', {
    tools: Object.fromEntries(Object.entries(PAGE_TOOLS).map(([name, tool]) => [name, routed(name, tool)])),
    undo: undoOpen,
    other: {
      // (the plugin's own changes: made in the window where the person sees the file, if one does)
      open_change: async (d) => {
        const w = await where(String(d.file ?? ''), typeof d.object === 'string' ? d.object : null)
        return !w ? { change: null } : w.here ? changeAsked(d) : askWindow(w.tab, 'open_change', d, 15_000)
      },
      is_open: async (d) => ({ open: !!(await where(String(d.file ?? ''), typeof d.object === 'string' ? d.object : null)) }),
      // (before a crop's card: the figure is there and its area found, else the plain reason, and no card)
      figure_check: async (d) => {
        const file = String(d.file ?? ''), w = await where(file)
        if (w && !w.here) return askWindow(w.tab, 'figure_check', d, 30_000)
        const { doc } = await docOf(file), label = String(d.figure ?? '').trim()
        const said = d.pages !== undefined && d.pages !== '' ? pagesIn(d.pages, doc.pages.length) : [], got = await figureIn(doc, label, said)
        return { page: got.n, crop: got.crop, picture: await keptPicture(doc.pages[got.n - 1]!, got.crop) }
      },
      // (a handle's document, for the plugin's own tools and cards: its name and pages; its pages' text, read here)
      // (extract, split, merge, a copy saved, of documents open here: in the window that has them)
      open_make: async (d) => {
        const first = String((Array.isArray(d.files) ? d.files[0] : d.file) ?? ''), w = await where(first)
        if (!w && isHandle(first)) throw new PageToolError('not-found', 'That document is no longer open in pdfcat.')
        // (a file not open anywhere: opened here as a new document of what's asked)
        return !w || w.here ? openMake(d) : askWindow(w.tab, 'open_make', d, 60_000)
      },
      open_doc: async (d) => {
        const file = String(d.file ?? ''), w = await where(file)
        return !w ? { open: false } : w.here ? aboutOpen(file, d) : askWindow(w.tab, 'open_doc', d, 15_000)
      },
    },
  })
  return serving
}
