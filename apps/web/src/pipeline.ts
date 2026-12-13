// Several things done to documents one after another, put together once and kept in this browser. They're done to copies: what's open stays as it is.
import { accountDoc, change } from './account'
import { contentOf, fromShown, shownSize } from './crop'
import { merge, newDocument, partOf, type OpenDocument, type Page } from './documents'
import type { TextKey } from './i18n'
import { FORMATS, NUMBERING, WATERMARK, type Numbering, type Watermark } from './marks'
import { readPages } from './pdf/read-pages'
import { build, fileName, flat } from './pdf/save'
import { LEVELS, smaller, type LevelName } from './pdf/smaller'
import { closeSource, getSource, openSource } from './pdf/source'
import { fix, isScan, plansFor } from './fixing'
import { parseRanges } from './ranges'

/** Which pages of each document: all, every other, or those told ("1-3, 5") */
export type Which = { of: 'all' | 'odd' | 'even' | 'some'; some: string }
export type Step = { id: string } & (
  | { kind: 'merge'; name: string; order: 'listed' | 'name' }
  | { kind: 'split'; /** each with so many pages, into so many documents, or as told ("1-3, 4-6") */ by: 'every' | 'parts' | 'ranges'; every: number; parts: number; ranges: string }
  | { kind: 'pick'; which: Which }
  | { kind: 'rotate'; by: 90 | 180 | 270; which: Which }
  | { kind: 'trim'; /** mm left around what's on them */ around: number; which: Which }
  | { kind: 'watermark'; mark: Watermark; which: Which }
  | { kind: 'numbering'; mark: Numbering; which: Which }
  | { kind: 'ocr'; /** those with text too */ again: boolean }
  | { kind: 'scan'; /** light evened out; laid level and upright */ tone: boolean; straight: boolean }
  | { kind: 'compress'; level: LevelName | 'own'; dpi: number; /** percent */ quality: number }
  | { kind: 'flatten' }
  | { kind: 'archive' }
  // Those with others in them: done to each document by itself, or only to some documents (the others go on as they are)
  | { kind: 'each'; steps: Step[] }
  | { kind: 'if'; when: 'more' | 'fewer' | 'name'; /** pages */ than: number; /** what's in its name */ text: string; steps: Step[] }
  // Another pipeline, as a step of this one
  | { kind: 'call'; pipeline: string }
  // Nothing is done by this one: it's there for who reads it
  | { kind: 'note'; text: string }
)
export type StepKind = Step['kind']
export const STEP_KINDS: StepKind[] = ['merge', 'split', 'pick', 'rotate', 'trim', 'watermark', 'numbering', 'scan', 'ocr', 'flatten', 'compress', 'archive', 'each', 'if', 'call', 'note']
/** Those that do something */
export const doing = (steps: Step[]) => steps.filter((s) => s.kind !== 'note')
/** The steps in one, if it can have any */
export const inside = (s: Step): Step[] | null => ('steps' in s ? s.steps : null)
export type Pipeline = { id: string; name: string; steps: Step[] }

const ALL: Which = { of: 'all', some: '' }
const FIRST: { [K in StepKind]: Omit<Extract<Step, { kind: K }>, 'id'> } = {
  merge: { kind: 'merge', name: '', order: 'listed' }, split: { kind: 'split', by: 'every', every: 1, parts: 2, ranges: '' }, pick: { kind: 'pick', which: { of: 'some', some: '1' } }, rotate: { kind: 'rotate', by: 90, which: ALL }, trim: { kind: 'trim', around: 3, which: ALL },
  watermark: { kind: 'watermark', mark: WATERMARK, which: ALL }, numbering: { kind: 'numbering', mark: NUMBERING, which: ALL }, ocr: { kind: 'ocr', again: false }, scan: { kind: 'scan', tone: true, straight: true }, compress: { kind: 'compress', level: 'usual', dpi: 150, quality: 72 }, flatten: { kind: 'flatten' }, archive: { kind: 'archive' },
  each: { kind: 'each', steps: [] }, if: { kind: 'if', when: 'more', than: 10, text: '', steps: [] }, call: { kind: 'call', pipeline: '' }, note: { kind: 'note', text: '' },
}
export const newStep = (kind: StepKind, pipeline = ''): Step => ({ ...structuredClone(FIRST[kind]), ...(kind === 'call' && { pipeline }), id: crypto.randomUUID() }) as Step

// ---- changing them, wherever they are
/** Where steps are: in the pipeline itself (''), or in the step called that */
export type Place = { in: string; at: number }
export const changedStep = (steps: Step[], id: string, to: (s: Step) => Step): Step[] => steps.map((s) => (s.id === id ? to(s) : 'steps' in s ? { ...s, steps: changedStep(s.steps, id, to) } : s))
export const withoutStep = (steps: Step[], id: string): Step[] => steps.filter((s) => s.id !== id).map((s) => ('steps' in s ? { ...s, steps: withoutStep(s.steps, id) } : s))
export const findStep = (steps: Step[], id: string): Step | undefined => { for (const s of steps) { const found = s.id === id ? s : 'steps' in s ? findStep(s.steps, id) : undefined; if (found) return found } return undefined }
export const withStep = (steps: Step[], step: Step, to: Place): Step[] => (to.in ? changedStep(steps, to.in, (s) => ('steps' in s ? { ...s, steps: s.steps.toSpliced(to.at, 0, step) } : s)) : steps.toSpliced(to.at, 0, step))
/** Put somewhere else (`to`: as it is with it still where it was); not into itself */
export function movedStep(steps: Step[], id: string, to: Place): Step[] {
  const step = findStep(steps, id)
  if (!step || to.in === id || ('steps' in step && findStep(step.steps, to.in))) return steps
  const list = to.in ? inside(findStep(steps, to.in)!)! : steps, was = list.findIndex((s) => s.id === id)
  return withStep(withoutStep(steps, id), step, { in: to.in, at: was >= 0 && was < to.at ? to.at - 1 : to.at })
}

const KEY = 'pdfcat:workflows' // (what they were called first)
/** (from this browser, where anything may have written: only what's known is taken, the rest as it is at first) */
/** The pipelines kept: the account's when connected (account.ts), else this browser's own */
export function keptPipelines(): Pipeline[] {
  try {
    const all = accountDoc()?.pipelines ?? JSON.parse(localStorage.getItem(KEY) ?? '[]') as Pipeline[]
    return all.filter((w) => w && typeof w.id === 'string' && typeof w.name === 'string' && Array.isArray(w.steps)).map((w) => ({ ...w, steps: knownSteps(w.steps) }))
  } catch { return [] }
}
const knownSteps = (steps: unknown, deep = 0): Step[] => (Array.isArray(steps) && deep < 12 ? (steps as Step[]).filter((s) => STEP_KINDS.includes(s?.kind)).map((s) => known(s, deep)) : [])
function known(step: Step, deep: number): Step {
  const like = <T extends object>(first: T, given: unknown): T => Object.fromEntries(Object.entries(first).map(([k, v]) => { const g = (given as Record<string, unknown> | undefined)?.[k]; return [k, Array.isArray(v) ? [] : v && typeof v === 'object' ? like(v, g) : typeof g === typeof v ? g : v] })) as T
  const s = { ...like(FIRST[step.kind], step), id: String(step.id) } as Step, old = step as { text?: string; at?: string; format?: string }
  if ('steps' in s) s.steps = knownSteps((step as { steps?: unknown }).steps, deep + 1)
  if (s.kind === 'watermark' && typeof old.text === 'string') s.mark.text = old.text
  if (s.kind === 'numbering') {
    if (/^(top|bottom) (left|center|right)$/.test(old.at ?? '')) s.mark.at = old.at as Numbering['at']
    if (FORMATS.includes(old.format as Numbering['format'])) s.mark.format = old.format as Numbering['format']
    if (!FORMATS.includes(s.mark.format)) s.mark.format = 'n'
  }
  if (s.kind === 'note') s.text = s.text.slice(0, 2000)
  if (s.kind === 'compress' && s.level !== 'own' && !(s.level in LEVELS)) s.level = 'usual'
  return s
}
export function keepPipelines(all: Pipeline[]) {
  if (accountDoc()) return change({ o: 'pipelines', all })
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* not allowed: they aren't kept */ }
}

// ---- in files, to be given to others: with those they call
const MARK = 'pipeline', VERSION = 1
const called = (steps: Step[]): string[] => steps.flatMap((s) => (s.kind === 'call' ? [s.pipeline] : 'steps' in s ? called(s.steps) : []))
export function asText(which: Pipeline[], all: Pipeline[]): string {
  const taken = new Map(which.map((p) => [p.id, p]))
  for (const p of taken.values()) for (const id of called(p.steps)) { const next = all.find((o) => o.id === id); if (next) taken.set(id, next) } // (a Map goes on with what's put into it on the way)
  return JSON.stringify({ pdfcat: MARK, version: VERSION, pipelines: [...taken.values()] }, null, 2)
}
/** Those in such a file, as new ones; null: it isn't one */
export function fromText(text: string): Pipeline[] | null {
  try {
    const given = JSON.parse(text) as { pdfcat?: string; pipelines?: Pipeline[] }
    if (given.pdfcat !== MARK || !Array.isArray(given.pipelines)) return null
    const some = given.pipelines.filter((p) => p && typeof p.name === 'string' && Array.isArray(p.steps)), ids = new Map(some.map((p) => [String(p.id), crypto.randomUUID() as string]))
    const anew = (steps: Step[]): Step[] => steps.map((s) => ({ ...s, id: crypto.randomUUID(), ...('steps' in s && { steps: anew(s.steps) }), ...(s.kind === 'call' && { pipeline: ids.get(s.pipeline) ?? '' }) }) as Step)
    return some.length ? some.map((p) => ({ id: ids.get(String(p.id))!, name: p.name.slice(0, 60), steps: anew(knownSteps(p.steps)) })) : null
  } catch { return null }
}

// ---- what each takes and gives, told before anything is done

/** A document on its way: what it's called, how many pages it has, and whether it's a PDF/A by now */
type Flow = { name: string; pages: number; archive: boolean }
export type Problem = { text: TextKey; with?: Record<string, string>; /** it may be meant */ only?: 'warning'; /** what's wrong in the pipeline it calls */ within?: Problem }
/** `takes` and `gives`: how many documents */
export type Checked = { takes: number; gives: number; pages: number; problem?: Problem }
/** How many a step takes at least, and what comes of one: the same number, one, or more */
export const PORTS: Record<StepKind, { least: number; gives: 'same' | 'one' | 'more' }> = {
  merge: { least: 2, gives: 'one' }, split: { least: 1, gives: 'more' }, pick: { least: 1, gives: 'same' }, rotate: { least: 1, gives: 'same' }, trim: { least: 1, gives: 'same' }, watermark: { least: 1, gives: 'same' }, numbering: { least: 1, gives: 'same' }, ocr: { least: 1, gives: 'same' }, scan: { least: 1, gives: 'same' }, compress: { least: 1, gives: 'same' }, flatten: { least: 1, gives: 'same' }, archive: { least: 1, gives: 'same' },
  each: { least: 1, gives: 'same' }, if: { least: 1, gives: 'same' }, call: { least: 1, gives: 'same' }, note: { least: 0, gives: 'same' },
}

/** Their numbers, from 1; null: it can't be read, or there aren't so many */
export function pagesOf({ of, some }: Which, count: number): number[] | null {
  if (of === 'some') return some.trim() ? ((() => { const all = parseRanges(some, count); return all && [...new Set(all.flat())] })()) : null
  return Array.from({ length: count }, (_, i) => i + 1).filter((n) => of === 'all' || n % 2 === (of === 'odd' ? 1 : 0))
}
/** The pages of each document it's split into */
function partsOf(s: Extract<Step, { kind: 'split' }>, count: number): number[][] | null {
  if (s.by === 'ranges') return s.ranges.trim() ? parseRanges(s.ranges, count) : null
  const n = s.by === 'every' ? s.every : s.parts
  if (!Number.isInteger(n) || n < 1) return null
  // (into so many: the first ones have one more, if it doesn't come out even)
  const sizes = s.by === 'every' ? Array.from({ length: Math.ceil(count / n) }, (_, i) => Math.min(n, count - i * n)) : Array.from({ length: Math.min(n, count) }, (_, i) => Math.floor(count / Math.min(n, count)) + (i < count % Math.min(n, count) ? 1 : 0))
  let at = 0
  return sizes.map((size) => Array.from({ length: size }, () => ++at))
}

const between = (v: number, low: number, high: number) => Number.isFinite(v) && v >= low && v <= high
type Outcome = { out: Flow[]; problem?: Problem }
const sum = (flow: Flow[]) => flow.reduce((n, f) => n + f.pages, 0)
/** Whether what's in an "if" is done to a document */
export const isMeant = (s: Extract<Step, { kind: 'if' }>, d: { name: string; pages: number }) => (s.when === 'name' ? d.name.toLowerCase().includes(s.text.trim().toLowerCase()) : s.when === 'more' ? d.pages > s.than : d.pages < s.than)
function checkOne(s: Step, flow: Flow[], world: World): Outcome {
  const fewest = Math.min(...flow.map((f) => f.pages)), many = flow.length, wrong = (text: TextKey, more?: Problem['with']) => ({ out: s.kind === 'merge' ? [{ name: s.name, pages: sum(flow), archive: false }] : flow, problem: { text, with: more } satisfies Problem })
  if (flow.some((f) => f.archive) && !['each', 'if', 'call'].includes(s.kind)) return wrong('pipeAfterArchive')
  if (many < PORTS[s.kind].least) return wrong('pipeNeeds', { n: String(PORTS[s.kind].least), got: String(many) })
  if ('which' in s) {
    const each = flow.map((f) => pagesOf(s.which, f.pages))
    if (each.some((p) => !p)) return wrong(!s.which.some.trim() ? 'pipeNoPages' : parseRanges(s.which.some, 1_000_000) ? 'pipeBeyond' : 'pipeUnread', { n: String(fewest) })
    if (s.kind === 'pick') {
      const left = each.map((p) => new Set(p).size)
      if (left.some((n) => !n)) return wrong('pipeEmpty')
      return { out: flow.map((f, i) => ({ ...f, pages: each[i]!.length })), ...(left.every((n, i) => n === flow[i]!.pages) && { problem: { text: 'pipeSame', only: 'warning' } satisfies Problem }) }
    }
    if (each.every((p) => !p!.length)) return { out: flow, problem: { text: 'pipeNone', only: 'warning' } }
  }
  switch (s.kind) {
    case 'merge': return { out: [{ name: s.name, pages: sum(flow), archive: false }] }
    case 'split': {
      const each = flow.map((f) => partsOf(s, f.pages))
      if (each.some((p) => !p?.length)) return wrong(s.by !== 'ranges' ? 'pipeNumber' : !s.ranges.trim() ? 'pipeNoPages' : parseRanges(s.ranges, 1_000_000) ? 'pipeBeyond' : 'pipeUnread', { n: String(fewest) })
      const out = each.flatMap((p, i) => p!.map((pages) => ({ name: flow[i]!.name, pages: pages.length, archive: false })))
      return { out, ...(s.by !== 'ranges' && out.length === many && { problem: { text: 'pipeOne', only: 'warning' } satisfies Problem }) }
    }
    case 'trim': return between(s.around, 0, 50) ? { out: flow } : wrong('pipeNumber')
    case 'watermark': return s.mark.text.trim() ? { out: flow } : wrong('pipeNoText')
    case 'compress': return s.level !== 'own' || (between(s.dpi, 36, 600) && between(s.quality, 10, 100)) ? { out: flow } : wrong('pipeNumber')
    case 'archive': return { out: flow.map((f) => ({ ...f, archive: true })) }
    case 'each': return { out: flow.flatMap((f) => through(s.steps, [f], world)), ...(!doing(s.steps).length && { problem: { text: 'pipeHollow', only: 'warning' } }) }
    case 'if': {
      if (s.when === 'name' ? !s.text.trim() : !Number.isInteger(s.than) || s.than < 1) return wrong(s.when === 'name' ? 'pipeNoName' : 'pipeNumber')
      const some = flow.filter((f) => isMeant(s, f)), others = flow.filter((f) => !some.includes(f))
      return { out: [...(some.length ? through(s.steps, some, world) : []), ...others], ...(!doing(s.steps).length ? { problem: { text: 'pipeHollow', only: 'warning' } } : !some.length && { problem: { text: 'pipeNoneMeant', only: 'warning' } }) }
    }
    case 'call': {
      const it = world.all.find((p) => p.id === s.pipeline)
      if (!it) return wrong('pipeMissing')
      if (world.inside.includes(it.id)) return wrong('pipeLoop', { name: it.name })
      const found = new Map<string, Checked>(), out = through(it.steps, flow, { ...world, inside: [...world.inside, it.id], found }), bad = [...found.values()].find(isError)
      return bad ? { out, problem: { text: 'pipeWithin', with: { name: it.name, why: '' }, within: bad.problem } } : { out }
    }
    default: return { out: flow }
  }
}
/** `inside`: the pipelines it's in by now; `found`: what's been found out about each step */
type World = { all: Pipeline[]; inside: string[]; found: Map<string, Checked> }
function through(steps: Step[], flow: Flow[], world: World): Flow[] {
  for (const s of doing(steps)) {
    const { out, problem } = checkOne(s, flow, world), before = world.found.get(s.id)
    // (in an "each" it comes up once for every document: all of it together, and the worst there is)
    world.found.set(s.id, { takes: flow.length + (before?.takes ?? 0), gives: out.length + (before?.gives ?? 0), pages: sum(out) + (before?.pages ?? 0), problem: before?.problem && (before.problem.only !== 'warning' || !problem || problem.only === 'warning') ? before.problem : problem })
    flow = out
  }
  return flow
}
/** Each step as it would be with these documents: what comes in, what goes out, and what's wrong; and what comes of it all */
export function check(pipeline: Pipeline, documents: { name: string; pages: number }[], all: Pipeline[]): { at: Map<string, Checked>; gives: number; pages: number; errors: number } {
  const found = new Map<string, Checked>(), out = documents.length ? through(pipeline.steps, documents.map((d) => ({ ...d, archive: false })), { all, inside: [pipeline.id], found }) : []
  return { at: found, gives: out.length, pages: sum(out), errors: [...found.values()].filter(isError).length }
}
export const isError = (c: Checked) => !!c.problem && c.problem.only !== 'warning'

// ---- doing it
type File_ = { name: string; blob: Blob }
/** Does all the steps; gives the files there are then */
export async function runPipeline(pipeline: Pipeline, all: Pipeline[], documents: OpenDocument[], mergedName: string, progress: (done: number) => void, signal: AbortSignal): Promise<File_[]> {
  // (each as pages, to be changed, or as a file, once it has been written anew)
  type Now = ({ doc: OpenDocument } | File_)[]
  const start: Now = documents.map((doc) => ({ doc: { ...doc, id: crypto.randomUUID() } }))
  const opened: string[] = [], bare = (name: string) => fileName(name).replace(/\.pdf$/, '')
  const asDoc = async (one: Now[number]): Promise<OpenDocument> => {
    if ('doc' in one) return one.doc
    const source = await openSource(one.blob, undefined, undefined, signal)
    opened.push(source.id)
    return newDocument(one.name, source.id, source.sizes.length)
  }
  const asFile = async (one: Now[number]): Promise<File_> => ('blob' in one ? one : { name: fileName(one.doc.name), blob: await build(one.doc) })
  async function through(given: Step[], now: Now, progress: (done: number) => void): Promise<Now> {
    const steps = doing(given)
    for (const [i, step] of steps.entries()) {
      const told = (done: number) => progress((i + done) / steps.length), each = async (which: Which, change: (page: Page) => Page | Promise<Page>) => {
        const out: Now = []
        for (const one of now) {
          const doc = await asDoc(one), chosen = new Set(pagesOf(which, doc.pages.length)), pages: Page[] = []
          for (const [at, page] of doc.pages.entries()) { signal.throwIfAborted(); pages.push(chosen.has(at + 1) ? await change(page) : page) }
          out.push({ doc: { ...doc, pages } })
          told(out.length / now.length)
        }
        now = out
      }
      told(0)
      signal.throwIfAborted()
      switch (step.kind) {
        case 'merge': {
          const docs: OpenDocument[] = []
          for (const one of now) docs.push(await asDoc(one))
          if (step.order === 'name') docs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          now = [{ doc: merge(docs, step.name.trim() || mergedName) }]
          break
        }
        case 'split': {
          const out: Now = []
          for (const one of now) {
            const doc = await asDoc(one), parts = partsOf(step, doc.pages.length)!, digits = String(parts.length).length
            if (parts.length === 1 && parts[0]!.length === doc.pages.length) out.push({ doc })
            else parts.forEach((pages, k) => out.push({ doc: { ...partOf(doc, pages), name: `${bare(doc.name)}-${String(k + 1).padStart(digits, '0')}.pdf` } }))
          }
          now = out
          break
        }
        case 'pick': {
          const out: Now = []
          for (const one of now) { const doc = await asDoc(one); out.push({ doc: { ...partOf(doc, pagesOf(step.which, doc.pages.length)!), name: doc.name } }) }
          now = out
          break
        }
        case 'rotate': await each(step.which, (p) => ({ ...p, rotation: p.rotation + step.by })); break
        case 'trim': await each(step.which, async (p) => {
          const source = getSource(p.sourceId)!, frame = await contentOf(p, source, signal)
          if (!frame) return p
          const size = shownSize(p, source), more = (step.around * 72) / 25.4 - 8 /* (that much room there is already) */, [x, y] = [more / size.width, more / size.height], left = Math.max(0, frame.left - x), top = Math.max(0, frame.top - y)
          return { ...p, crop: fromShown({ left, top, width: Math.min(1, frame.left + frame.width + x) - left, height: Math.min(1, frame.top + frame.height + y) - top }, p.rotation) ?? undefined }
        }); break
        case 'watermark': await each(step.which, (p) => ({ ...p, watermark: { ...step.mark, text: step.mark.text.trim() } })); break
        case 'numbering': await each(step.which, (p) => ({ ...p, numbering: step.mark })); break
        case 'ocr': {
          const out: Now = []
          for (const one of now) {
            const doc = await asDoc(one), read = await readPages(doc.pages, step.again, (done) => told((out.length + done) / now.length), signal)
            if (read) opened.push(read.source.id)
            out.push({ doc: read ? { ...doc, pages: doc.pages.map((p) => (read.over.has(p.id) ? { ...p, over: read.over.get(p.id)! } : p)) } : doc })
          }
          now = out
          break
        }
        case 'scan': {
          const out: Now = []
          for (const one of now) {
            const doc = await asDoc(one), scans: typeof doc.pages = []
            for (const p of doc.pages) { signal.throwIfAborted(); if (await isScan(p)) scans.push(p) }
            const { pages, made } = await fix(doc, scans.length ? await plansFor(scans, { tone: step.tone ? { bright: 0, contrast: 0 } : undefined, straight: step.straight }, (done) => told((out.length + done * 0.9) / now.length), signal) : new Map(), signal)
            opened.push(...made.map((s) => s.id))
            out.push({ doc: { ...doc, pages: doc.pages.map((p) => pages.get(p.id) ?? p) } })
          }
          now = out
          break
        }
        case 'each': {
          const out: Now = []
          for (const [k, one] of now.entries()) out.push(...(await through(step.steps, [one], (done) => told((k + done) / now.length))))
          now = out
          break
        }
        case 'if': {
          const some: Now = [], others: Now = []
          for (const one of now) { const doc = await asDoc(one); (isMeant(step, { name: doc.name, pages: doc.pages.length }) ? some : others).push('doc' in one ? one : { doc }) }
          now = [...(some.length ? await through(step.steps, some, told) : []), ...others]
          break
        }
        case 'call': now = await through(all.find((p) => p.id === step.pipeline)!.steps, now, told); break
        default: {
          const out: Now = []
          for (const one of now) {
            const file = await asFile(one), tell = (done: number) => told((out.length + done) / now.length)
            const made = step.kind === 'compress' ? await smaller(file.blob, step.level === 'own' ? { dpi: step.dpi, quality: step.quality / 100 } : LEVELS[step.level], signal, tell) : step.kind === 'flatten' ? (await flat(file.blob)).blob : await (await import('./pdf/ghost')).toArchive(file.blob, tell, signal)
            out.push({ name: file.name, blob: step.kind === 'compress' && made.size >= file.blob.size ? file.blob : made })
          }
          now = out
        }
      }
    }
    return now
  }
  try {
    const now = await through(pipeline.steps, start, (done) => progress(done * 0.9))
    const files: File_[] = [], taken = new Set<string>()
    for (const one of now) {
      const { name, blob } = await asFile(one)
      signal.throwIfAborted()
      let free = name
      for (let n = 2; taken.has(free); n++) free = name.replace(/\.pdf$/, ` (${n}).pdf`)
      taken.add(free)
      files.push({ name: free, blob })
      progress(0.9 + (0.1 * files.length) / now.length)
    }
    return files
  } finally {
    opened.forEach(closeSource)
  }
}
