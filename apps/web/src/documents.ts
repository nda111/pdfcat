// The open documents and everything done to them: plain data and a reducer, so each step can be undone.
import type { Marks } from './marks'
import type { FieldValue } from './form'
import { isForm, type Markup } from './markup'
import { formatRanges } from './ranges'

/** What's left of a page, in parts of it as it is in its file (0 to 1) */
export type Crop = { left: number; top: number; width: number; height: number }

export type Page = Marks & {
  id: string
  sourceId: string // the file it's from
  index: number // in that file
  /** a page of another file laid over it: its text, read by OCR */
  over?: { sourceId: string; index: number }
  crop?: Crop
  fixed?: Fixed
  /** annotations its file has on it that are changed, and among its markups then, or taken away */
  without?: string[]
  /** what's filled into its file's form, by the fields' names (the same on all the pages of that file) */
  fields?: Record<string, FieldValue>
  rotation: number // degrees clockwise from how it was; goes past 360 rather than back to 0, so it turns on smoothly
}

/** A page straightened, or its light evened out: its file is a copy made for that, of the one it's `from` */
export type Fixed = { from: string; /** clockwise, in degrees */ angle: number; /** the page is bigger for it, rather than its corners cut off; or smaller, with nothing empty in it */ fits?: 'grows' | 'cuts'; /** more or less than what's found to be right (-50 to 50) */ tone?: { bright: number; contrast: number } }

/** What's told about a document, where that's not as its file has it (empty: it's taken out). `bare`: without its programs and dates too. */
export type Info = { title?: string; author?: string; subject?: string; keywords?: string; bare?: boolean }

/** What of a document can be changed, and undone */
type Content = { name: string; pages: Page[]; info?: Info }
/** `step`: which change led away from it (one made to several documents at once has the same in each) */
type Past = Content & { step: number }

export type OpenDocument = Content & {
  id: string
  /** the file whose title, attachments and so on it has */
  baseId: string
  /** the one it was split or extracted from: it's under that in the list. The list is in the tree's order. */
  parentId: string | null
  folded: boolean
  /** the names of those it was merged from */
  mergedFrom: string[] | null
  /** a file of it is gone (found out when restored) */
  missing: boolean
  /** its pages as in the file opened; null for one made here */
  original: Page[] | null
  saved: Page[] | null
  /** as it was saved: what was told about it, and how big the file is */
  savedInfo?: Info
  savedSize?: number
  past: Past[]
  future: Past[]
  selected: ReadonlySet<string>
  /** the file it is on the user's server, saved back there: its node in My files (drive.ts), or its id on an older server's bookshelf
   *  (shelf.ts) */
  shelf?: string
}

/** Documents made in one step (by a split, say), and those they were made from */
type Made = { step: number; ids: string[]; from: string[] }

/** Documents closed in one step, kept for a while, and all it takes to have them back as they were */
type Closing = {
  step: number
  docs: OpenDocument[]
  order: string[]
  /** those that were under one of them: where they went */
  moved: { id: string; from: string | null; to: string | null }[]
  made: State['made']
  unmade: State['unmade']
  shown: ReadonlySet<string>
  activeId: string | null
}
const CLOSED = 10 // (closings that can be undone: the files stay in the browser as long)

export type State = {
  docs: OpenDocument[]
  made: Made[]
  /** those undone: the documents are kept here, with whatever was done to them, to be there again */
  unmade: (Made & { docs: OpenDocument[] })[]
  closed: Closing[]
  /** closings undone */
  reopened: { step: number; ids: string[] }[]
  /** the documents in the workspace, and the one last used (saved by Ctrl+S) */
  shown: ReadonlySet<string>
  activeId: string | null
  /** pages: where a Shift selection starts, and where the keyboard is */
  anchor: string | null
  cursor: string | null
  step: number
}

export const initialState: State = { docs: [], made: [], unmade: [], closed: [], reopened: [], shown: new Set(), activeId: null, anchor: null, cursor: null, step: 0 }

/** toggle: that one too, or no longer; only: that one alone; add: that one too; range: from the last one to it; extend: those too */
export type SelectMode = 'only' | 'add' | 'toggle' | 'range' | 'extend'
export type Action =
  | { type: 'restore'; state: State }
  | { type: 'open'; doc: OpenDocument; quietly?: boolean } // (quietly: what's shown stays, if anything is)
  | { type: 'derive'; docs: OpenDocument[]; from: string[]; show: boolean } // each under its parent, after those there
  | { type: 'fold'; id: string }
  | { type: 'close'; ids: ReadonlySet<string> }
  | { type: 'show'; id: string; mode: 'only' | 'toggle' | 'range' }
  /** put on the bookshelf (its file's id there), or no longer */
  | { type: 'shelve'; id: string; shelf: string | null }
  /** these shown, as the document list has them picked (`active`: the last one clicked, if it's among them) */
  | { type: 'showSet'; ids: readonly string[]; active: string | null }
  | { type: 'moveDocs'; parentId: string | null; ids: ReadonlySet<string>; to: number } // to a place among those under that parent
  | { type: 'orderDocs'; ids: string[] } // all of them, side by side (the viewer's tabs)
  | { type: 'rename'; id: string; name: string }
  | { type: 'describe'; id: string; info: Info }
  | { type: 'saved'; id: string; pages: Page[]; info?: Info; size: number }
  /** its file's newer version (askcat's change, in My files) taken in, as saved: what it was before is a step back (Undo) */
  | { type: 'retake'; id: string; sourceId: string; pageCount: number }
  /** its pages as askcat's change made them here (as the person's own: unsaved, a step back with Undo) */
  | { type: 'pages'; id: string; pages: Page[] }
  // pages of the documents shown:
  | { type: 'select'; pageId: string; mode: SelectMode }
  | { type: 'selectThese'; ids: ReadonlySet<string> }
  | { type: 'selectAll' | 'undoAll' | 'redoAll' }
  | { type: 'undo' | 'redo'; /** what was done to the documents there are, not their closing */ within?: boolean }
  | { type: 'rotate'; ids: ReadonlySet<string>; by: 90 | -90 }
  | { type: 'lay'; over: ReadonlyMap<string, NonNullable<Page['over']>> } // text over pages, by their ids
  | { type: 'replace'; pages: ReadonlyMap<string, Page> } // by their ids: the same, of other files (straightened, say)
  | { type: 'crop'; crops: ReadonlyMap<string, Crop | null> } // by pages' ids; null: as they were
  | { type: 'mark'; ids: ReadonlySet<string>; marks: Marks } // (undefined: taken away; a key that isn't there: as it is)
  | { type: 'markup'; pageId: string; markups: Markup[]; /** its file's own that are changed or taken away (see Page) */ without?: string[] }
  | { type: 'fill'; pageId: string; name: string; value: FieldValue } // (in all the pages of the same file that are in that document)
  | { type: 'clearMarks'; /** by pages' ids: the files' own that were left */ without: ReadonlyMap<string, string[]> }
  | { type: 'remove'; ids: ReadonlySet<string> }
  | { type: 'move'; docId: string; to: number } // its selected pages, to before the page at `to` (the count: to the end)
  | { type: 'send'; ids: ReadonlySet<string>; docId: string; to: number; copies?: Page[] } // pages, into that document (copies: those, instead)

export const isDirty = (doc: OpenDocument) => doc.pages !== doc.saved || doc.info !== doc.savedInfo
/** The documents in the workspace whose pages are there */
export const shownDocs = (state: State) => state.docs.filter((d) => state.shown.has(d.id) && !d.missing)

type Origin = Partial<Pick<OpenDocument, 'info' | 'parentId' | 'mergedFrom' | 'original' | 'saved'>>
const document = (name: string, baseId: string, pages: Page[], more: Origin): OpenDocument => ({
  id: crypto.randomUUID(), name, baseId, pages, parentId: null, folded: false, mergedFrom: null, missing: false,
  original: null, saved: null, past: [], future: [], selected: new Set(), ...more,
})
/** (what's marked up on them is copied too: each is changed by itself from then on) */
export const copyPages = (pages: Page[]) => pages.map((p) => ({ ...p, id: crypto.randomUUID(), ...(p.markups && { markups: p.markups.map((m) => ({ ...m, id: crypto.randomUUID() })) }) }))

/** A file opened (or made just now, and not `saved` yet) */
export function newDocument(name: string, sourceId: string, pageCount: number, saved = true): OpenDocument {
  const pages = Array.from({ length: pageCount }, (_, index) => ({ id: crypto.randomUUID(), sourceId, index, rotation: 0 }))
  return document(name, sourceId, pages, { original: pages, saved: saved ? pages : null })
}
/** Some of a document's pages (numbered from 1) as one of their own, under it */
export function partOf(doc: OpenDocument, numbers: number[]): OpenDocument {
  const name = `${doc.name.replace(/\.pdf$/i, '')} (${formatRanges(numbers)})`
  return document(name, doc.baseId, copyPages(numbers.map((n) => doc.pages[n - 1]!)), { parentId: doc.id, info: doc.info })
}
export const merge = (docs: OpenDocument[], name: string) =>
  document(name, docs[0]!.baseId, copyPages(docs.flatMap((d) => d.pages)), { mergedFrom: docs.map((d) => d.name) })

/** Every document there is, or can be again */
export const allDocs = (state: State) => [...state.docs, ...[...state.unmade, ...state.closed.flatMap((c) => [c, ...c.unmade])].flatMap((u) => u.docs)]

/** The files documents need, for their pages now and as undone or done again */
export function usedSources(docs: OpenDocument[]) {
  const ids = new Set<string>()
  for (const d of docs) for (const { pages } of [d, ...d.past, ...d.future]) for (const p of pages) {
    ids.add(p.sourceId)
    if (p.over) ids.add(p.over.sourceId)
    if (p.fixed) ids.add(p.fixed.from)
  }
  return ids
}

/** Documents in the tree's order: each followed by those under it */
function treeOrder(docs: OpenDocument[]): OpenDocument[] {
  const under = (id: string | null): OpenDocument[] => docs.filter((d) => d.parentId === id).flatMap((d) => [d, ...under(d.id)])
  return under(null)
}

/** `guides`: for each level above it, whether the line there goes on below */
export type Row = { doc: OpenDocument; guides: boolean[]; children: number }
/** The lines of the list: those not folded away */
export function treeRows(docs: OpenDocument[]): Row[] {
  const under = (id: string | null, above: boolean[]): Row[] => {
    const here = docs.filter((d) => d.parentId === id)
    return here.flatMap((doc, i) => {
      const guides = id === null ? [] : [...above, i < here.length - 1]
      return [{ doc, guides, children: docs.filter((d) => d.parentId === doc.id).length }, ...(doc.folded ? [] : under(doc.id, guides))]
    })
  }
  return under(null, [])
}

/** A list with some of it moved to before the place `to` */
export function moved<T extends { id: string }>(list: T[], ids: ReadonlySet<string>, to: number): T[] {
  const stays = (x: T) => !ids.has(x.id)
  return [...list.slice(0, to).filter(stays), ...list.filter((x) => ids.has(x.id)), ...list.slice(to).filter(stays)]
}

const between = <T extends { id: string }>(list: T[], a: string | null, b: string) => {
  const to = list.findIndex((x) => x.id === b), from = list.findIndex((x) => x.id === a)
  return new Set(from < 0 ? [b] : list.slice(Math.min(from, to), Math.max(from, to) + 1).map((x) => x.id))
}

function toggled(set: ReadonlySet<string>, id: string) {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

export function reduce(state: State, action: Action): State {
  const { docs, shown } = state
  const visible = shownDocs(state)
  const selected = new Set(visible.flatMap((d) => [...d.selected]))

  const withSelection = (ids: ReadonlySet<string>): State => ({
    ...state,
    docs: docs.map((d) => (shown.has(d.id) ? { ...d, selected: new Set(d.pages.filter((p) => ids.has(p.id)).map((p) => p.id)) } : d)),
  })
  /** One step, in each document `change` gives something new for */
  const edit = (change: (doc: OpenDocument) => Partial<Content> | null): State => {
    let any = false
    const step = state.step + 1
    const next = docs.map((d) => {
      const content = change(d)
      if (!content) return d
      any = true
      return { ...d, ...content, past: [...d.past, { name: d.name, pages: d.pages, info: d.info, step }], future: [] }
    })
    if (!any) return state
    const changed = new Set(next.filter((d, i) => d !== docs[i]).map((d) => d.id))
    return { ...state, docs: next, step, reopened: [], unmade: state.unmade.filter((u) => !u.from.some((id) => changed.has(id))) }
  }

  switch (action.type) {
    case 'restore':
      return action.state
    case 'derive': {
      const parents = new Set(action.docs.map((d) => d.parentId)), from = new Set(action.from), step = state.step + 1
      const ids = action.docs.map((d) => d.id)
      const before = docs.map((d) => (from.has(d.id) ? { ...d, folded: d.folded && !parents.has(d.id), future: [] } : d))
      const next = {
        ...state, docs: treeOrder([...before, ...action.docs]), step, reopened: [], made: [...state.made, { step, ids, from: action.from }],
        unmade: state.unmade.filter((u) => !u.from.some((id) => from.has(id))),
      }
      return action.show ? { ...next, shown: new Set(ids), activeId: ids[0]! } : next
    }
    case 'fold':
      return { ...state, docs: docs.map((d) => (d.id === action.id ? { ...d, folded: !d.folded } : d)) }
    case 'open':
      if (action.quietly && docs.length) return { ...state, docs: [...docs, action.doc] }
      return { ...state, docs: [...docs, action.doc], shown: new Set([action.doc.id]), activeId: action.doc.id }
    case 'close': {
      const taken = docs.filter((d) => action.ids.has(d.id))
      if (!taken.length) return state
      const next = without(state, action.ids), step = state.step + 1
      const there = new Set(next.docs.map((d) => d.id)), parents = new Map(docs.map((d) => [d.id, d.parentId]))
      const stays = { made: (m: Made) => m.ids.some((id) => there.has(id)), unmade: (u: Made) => u.from.some((id) => there.has(id)) }
      const closing: Closing = {
        step, docs: taken, order: docs.map((d) => d.id), shown, activeId: state.activeId,
        moved: next.docs.flatMap((d) => (d.parentId === parents.get(d.id) ? [] : [{ id: d.id, from: parents.get(d.id)!, to: d.parentId }])),
        made: state.made.filter((m) => !stays.made(m)), unmade: state.unmade.filter((u) => !stays.unmade(u)),
      }
      return { ...next, step, made: next.made.filter(stays.made), unmade: next.unmade.filter(stays.unmade), closed: [...state.closed, closing].slice(-CLOSED), reopened: [] }
    }
    case 'show': {
      const { id, mode } = action
      if (mode === 'range') return { ...state, shown: between(treeRows(docs).map((r) => r.doc), state.activeId, id) } // (from the one last clicked, which stays so)
      const next = mode === 'toggle' ? toggled(shown, id) : new Set([id])
      if (!next.size) return state
      return { ...state, shown: next, activeId: next.has(id) ? id : docs.find((d) => next.has(d.id))!.id }
    }
    case 'shelve':
      return { ...state, docs: docs.map((d) => (d.id === action.id ? (action.shelf ? { ...d, shelf: action.shelf } : (({ shelf: _, ...rest }) => rest)(d)) : d)) }
    case 'showSet': {
      const ids = action.ids.filter((id) => docs.some((d) => d.id === id))
      if (!ids.length || (ids.length === shown.size && ids.every((id) => shown.has(id)) && (!action.active || action.active === state.activeId || !ids.includes(action.active)))) return state
      return { ...state, shown: new Set(ids), activeId: action.active && ids.includes(action.active) ? action.active : ids.includes(state.activeId ?? '') ? state.activeId : ids[0]! }
    }
    case 'moveDocs': {
      const { parentId, ids, to } = action
      const there = docs.filter((d) => d.parentId === parentId), stays = (d: OpenDocument) => !ids.has(d.id)
      const moving = docs.filter((d) => ids.has(d.id)).map((d) => ({ ...d, parentId }))
      const order = [...there.slice(0, to).filter(stays), ...moving, ...there.slice(to).filter(stays)]
      return { ...state, docs: treeOrder([...docs.filter((d) => stays(d) && d.parentId !== parentId), ...order]) }
    }
    case 'orderDocs': {
      const placed = action.ids.flatMap((id) => docs.find((d) => d.id === id) ?? [])
      return { ...state, docs: [...placed, ...docs.filter((d) => !placed.includes(d))].map((d) => (d.parentId === null ? d : { ...d, parentId: null })) }
    }
    case 'rename':
      return edit((d) => (d.id === action.id && d.name !== action.name ? { name: action.name } : null))
    case 'describe':
      return edit((d) => (d.id === action.id ? { info: action.info } : null))
    case 'saved':
      return { ...state, docs: docs.map((d) => (d.id === action.id ? { ...d, saved: action.pages, savedInfo: action.info, savedSize: action.size } : d)) }
    case 'retake': {
      const doc = docs.find((d) => d.id === action.id)
      if (!doc) return state
      const step = state.step + 1, pages = newDocument(doc.name, action.sourceId, action.pageCount).pages
      const taken: OpenDocument = { ...doc, baseId: action.sourceId, pages, original: pages, saved: pages, info: undefined, savedInfo: undefined, savedSize: undefined, selected: new Set(), past: [...doc.past, { name: doc.name, pages: doc.pages, info: doc.info, step }], future: [] }
      return { ...state, docs: docs.map((d) => (d === doc ? taken : d)), step, reopened: [], unmade: state.unmade.filter((u) => !u.from.includes(doc.id)) }
    }

    case 'select': {
      const { pageId: id, mode } = action
      const activeId = visible.find((d) => d.pages.some((p) => p.id === id))?.id ?? state.activeId
      if (mode === 'range' || mode === 'extend') {
        const all = visible.flatMap((d) => d.pages)
        const anchor = all.some((p) => p.id === state.anchor) ? state.anchor : id
        const range = between(all, anchor, id)
        return { ...withSelection(mode === 'extend' ? new Set([...selected, ...range]) : range), activeId, anchor, cursor: id }
      }
      if (mode === 'add') return { ...withSelection(new Set([...selected, id])), activeId, anchor: id, cursor: id }
      return { ...withSelection(mode === 'toggle' ? toggled(selected, id) : new Set([id])), activeId, anchor: id, cursor: id }
    }
    case 'selectThese':
      return withSelection(action.ids)
    case 'selectAll':
      return withSelection(new Set(visible.flatMap((d) => d.pages.map((p) => p.id))))

    case 'pages':
      return edit((d) => (d.id === action.id && d.pages !== action.pages ? { pages: action.pages } : null))
    case 'rotate':
      return edit((d) => (d.pages.some((p) => action.ids.has(p.id))
        ? { pages: d.pages.map((p) => (action.ids.has(p.id) ? { ...p, rotation: p.rotation + action.by } : p)) } : null))
    case 'lay':
      return edit((d) => (d.pages.some((p) => action.over.has(p.id)) ? { pages: d.pages.map((p) => (action.over.has(p.id) ? { ...p, over: action.over.get(p.id)! } : p)) } : null))
    case 'replace':
      return edit((d) => (d.pages.some((p) => action.pages.has(p.id)) ? { pages: d.pages.map((p) => action.pages.get(p.id) ?? p) } : null))
    case 'crop':
      return edit((d) => (d.pages.some((p) => action.crops.has(p.id)) ? { pages: d.pages.map((p) => (action.crops.has(p.id) ? { ...p, crop: action.crops.get(p.id) ?? undefined } : p)) } : null))
    case 'mark':
      return edit((d) => (d.pages.some((p) => action.ids.has(p.id)) ? { pages: d.pages.map((p) => (action.ids.has(p.id) ? { ...p, ...action.marks } : p)) } : null))
    case 'markup':
      return edit((d) => {
        const page = d.pages.find((p) => p.id === action.pageId)
        if (!page) return null
        // (a field called something else now: what's filled into it stays in it)
        const renamed = action.markups.flatMap((m) => {
          if (m.kind !== 'field') return []
          const before = page.markups?.find((b) => b.id === m.id), was = before?.kind === 'field' ? before.name : m.was
          return was && was !== m.name && page.fields && was in page.fields ? [[was, m.name] as const] : []
        })
        const fields = renamed.length ? { ...page.fields, ...Object.fromEntries(renamed.map(([was, name]) => [name, page.fields![was]!])) } : null
        return { pages: d.pages.map((p) => { const q = fields && p.sourceId === page.sourceId ? { ...p, fields } : p; return p.id === action.pageId ? { ...q, markups: action.markups, without: action.without ?? p.without } : q }) }
      })
    case 'fill':
      return edit((d) => {
        const page = d.pages.find((p) => p.id === action.pageId)
        return page ? { pages: d.pages.map((p) => (p.sourceId === page.sourceId ? { ...p, fields: { ...p.fields, [action.name]: action.value } } : p)) } : null
      })
    case 'clearMarks':
      return edit((d) => (d.pages.some((p) => action.without.has(p.id) && (p.markups?.some((m) => !isForm(m)) || action.without.get(p.id)!.length)) ? { pages: d.pages.map((p) => (action.without.has(p.id) ? { ...p, markups: p.markups?.filter(isForm) ?? [], without: [...(p.without ?? []), ...action.without.get(p.id)!] } : p)) } : null))
    case 'remove': {
      const stays = (p: Page) => !action.ids.has(p.id)
      const all = visible.flatMap((d) => d.pages), first = all.findIndex((p) => !stays(p))
      // (a PDF has at least one page)
      if (first < 0 || docs.some((d) => !d.pages.some(stays))) return state
      const left = all.filter(stays), cursor = (left[first] ?? left.at(-1)!).id
      const next = edit((d) => (d.pages.every(stays) ? null : { pages: d.pages.filter(stays) }))
      return { ...next, docs: next.docs.map(selectionThere), anchor: cursor, cursor }
    }
    case 'send': {
      const moving = action.copies ?? docs.flatMap((d) => d.pages.filter((p) => action.ids.has(p.id)))
      const ids = new Set(moving.map((p) => p.id))
      const target = docs.find((d) => d.id === action.docId)
      const emptied = docs.some((d) => d !== target && d.pages.length > 0 && d.pages.every((p) => ids.has(p.id)))
      if (!moving.length || !target || target.missing || emptied) return state
      const stays = (p: Page) => !ids.has(p.id)
      const next = edit((d) => {
        if (d === target) {
          const pages = [...d.pages.slice(0, action.to).filter(stays), ...moving, ...d.pages.slice(action.to).filter(stays)]
          return pages.length === d.pages.length && pages.every((p, i) => p === d.pages[i]) ? null : { pages }
        }
        return d.pages.every(stays) ? null : { pages: d.pages.filter(stays) }
      })
      // (selected pages stay so where they go, others stay as they were)
      return next === state ? state : {
        ...next, docs: next.docs.map((d) => (d.id === target.id ? { ...d, selected: new Set(d.pages.filter((p) => selected.has(p.id) || d.selected.has(p.id)).map((p) => p.id)) } : selectionThere(d))),
      }
    }
    case 'move':
      return edit((d) => {
        if (d.id !== action.docId) return null
        const pages = moved(d.pages, d.selected, action.to)
        return pages.every((p, i) => p === d.pages[i]) ? null : { pages }
      })

    // Undone: the last step among the documents shown, in all those it changed (pages moved from one to another are back
    // in both). Done again: the first one undone.
    case 'undo': {
      const step = undoStep(state, !action.within)
      if (step === null) return state
      const closing = state.closed.find((c) => c.step === step)
      if (closing) return reopen(state, closing)
      const made = state.made.find((m) => m.step === step)
      if (!made) return { ...state, docs: docs.map((d) => (d.past.at(-1)?.step === step ? back(d) : d)) }
      // made then: they go, with those made of them since
      const ids = new Set(made.ids)
      for (const d of docs) if (d.parentId && ids.has(d.parentId)) ids.add(d.id) // (in the tree's order: parents first)
      const taken = docs.filter((d) => ids.has(d.id))
      const next = without(state, ids, made.from)
      return { ...next, made: state.made.filter((m) => m !== made), unmade: [{ ...made, docs: taken }, ...state.unmade] }
    }
    case 'redo': {
      const step = redoStep(state, !action.within)
      if (step === null) return state
      const reopened = state.reopened.find((r) => r.step === step)
      if (reopened) return { ...reduce(state, { type: 'close', ids: new Set(reopened.ids) }), reopened: state.reopened.filter((r) => r !== reopened) }
      const again = state.unmade.find((u) => u.step === step)
      const now = state.step + 1 // (done again it's the last step: the first to be undone, before a document closed since it was first done)
      if (!again) return { ...state, step: now, docs: docs.map((d) => (d.future[0]?.step === step ? forth(d, now) : d)) }
      const there = new Set([...docs, ...again.docs].map((d) => d.id))
      const returned = again.docs.map((d) => (d.parentId && !there.has(d.parentId) ? { ...d, parentId: null } : d))
      const { docs: _, ...made } = again
      return { ...state, docs: treeOrder([...docs, ...returned]), step: now, made: [...state.made, { ...made, step: now }], unmade: state.unmade.filter((u) => u !== again) }
    }
    // (all the steps, one by one: each can then be done again, or undone, by itself)
    case 'undoAll':
    case 'redoAll': {
      const type = action.type === 'undoAll' ? 'undo' : 'redo'
      for (let now = state; ; ) {
        const next = reduce(now, { type, within: true })
        if (next === now) return now
        now = next
      }
    }
  }
}

/** The step Undo takes back, or Redo does again, for the documents shown; null if there's none */
export function undoStep(state: State, closings = true): number | null {
  const visible = shownDocs(state), ids = new Set(visible.map((d) => d.id)), there = new Set(state.docs.map((d) => d.id))
  const steps = visible.flatMap((d) => d.past.at(-1)?.step ?? [])
  for (const m of state.made) if (m.ids.some((id) => there.has(id)) && [...m.ids, ...m.from].some((id) => ids.has(id))) steps.push(m.step)
  if (closings) steps.push(...state.closed.map((c) => c.step))
  return steps.length ? Math.max(...steps) : null
}
export function redoStep(state: State, closings = true): number | null {
  const visible = shownDocs(state), ids = new Set(visible.map((d) => d.id))
  const steps = visible.flatMap((d) => d.future[0]?.step ?? [])
  for (const u of state.unmade) if (u.from.some((id) => ids.has(id))) steps.push(u.step)
  if (closings) steps.push(...state.reopened.map((r) => r.step))
  return steps.length ? Math.min(...steps) : null
}

/** Documents closed are there again, where they were in the list, and shown if they were */
function reopen(state: State, closing: Closing): State {
  const there = new Set([...state.docs, ...closing.docs].map((d) => d.id)), went = new Map(closing.moved.map((m) => [m.id, m]))
  // (those that were under them go back, unless they were put somewhere else since)
  const docs = state.docs.map((d) => (went.get(d.id) && went.get(d.id)!.to === d.parentId ? { ...d, parentId: went.get(d.id)!.from } : d))
  for (const doc of closing.docs) {
    const before = closing.order.slice(0, closing.order.indexOf(doc.id)).findLast((id) => docs.some((d) => d.id === id))
    docs.splice(docs.findIndex((d) => d.id === before) + 1, 0, doc.parentId && !there.has(doc.parentId) ? { ...doc, parentId: null } : doc)
  }
  const { shown, activeId } = closing
  return showSome({
    ...state, docs: treeOrder(docs), made: [...state.made, ...closing.made], unmade: [...state.unmade, ...closing.unmade], shown: new Set([...shown].filter((id) => there.has(id))), activeId,
    closed: state.closed.filter((c) => c !== closing), reopened: [{ step: closing.step, ids: closing.docs.map((d) => d.id) }, ...state.reopened],
  })
}

/** Some documents taken out: those under them move up, and if none is left in the workspace, another is shown (`rather` those) */
function without(state: State, ids: ReadonlySet<string>, rather: string[] = []): State {
  const byId = new Map(state.docs.map((d) => [d.id, d]))
  const above = (id: string | null): string | null => (id && ids.has(id) ? above(byId.get(id)?.parentId ?? null) : id)
  const docs = treeOrder(state.docs.filter((d) => !ids.has(d.id)).map((d) => (d.parentId && ids.has(d.parentId) ? { ...d, parentId: above(d.parentId) } : d)))
  const at = state.docs.slice(0, state.docs.findIndex((d) => ids.has(d.id))).length
  return showSome({ ...state, docs }, rather, at)
}

/** Sees to it that what's shown is there, and something is */
export function showSome(state: State, rather: string[] = [], at = 0): State {
  const { docs } = state
  let shown = docs.filter((d) => state.shown.has(d.id))
  if (!shown.length) shown = docs.filter((d) => rather.includes(d.id))
  if (!shown.length && docs.length) shown = [docs[at] ?? docs.at(-1)!]
  const activeId = shown.some((d) => d.id === state.activeId) ? state.activeId : (shown[0]?.id ?? null)
  return { ...state, shown: new Set(shown.map((d) => d.id)), activeId }
}

/** With only pages that are there selected */
const selectionThere = (d: OpenDocument): OpenDocument =>
  (d.selected.size ? { ...d, selected: new Set(d.pages.filter((p) => d.selected.has(p.id)).map((p) => p.id)) } : d)

function at(doc: OpenDocument, { name, pages, info }: Content): OpenDocument {
  const there = new Set(pages.map((p) => p.id))
  return { ...doc, name, pages, info, selected: new Set([...doc.selected].filter((id) => there.has(id))) }
}
function back(doc: OpenDocument): OpenDocument {
  const to = doc.past.at(-1)!
  return { ...at(doc, to), past: doc.past.slice(0, -1), future: [{ name: doc.name, pages: doc.pages, info: doc.info, step: to.step }, ...doc.future] }
}
function forth(doc: OpenDocument, step: number): OpenDocument {
  const to = doc.future[0]!
  return { ...at(doc, to), past: [...doc.past, { name: doc.name, pages: doc.pages, info: doc.info, step }], future: doc.future.slice(1) }
}
