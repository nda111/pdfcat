// The state, the same in every tab pdfcat is open in. What's done to documents in one tab is told to the others, which do
// it too; what is looked at and selected is each tab's own.
//
// Every change has a clock (one more than any its tab has seen) and its tab's name, which put all changes in one order.
// Should two cross on the way, the tab that did the later one first goes back and does both in order: the reducer is
// pure, so every tab comes to the same.
import { allDocs, initialState, reduce, showSome, usedSources, type Action, type State } from './documents'
import { addSource, getSource, type Source } from './pdf/source'
import { keepState, loadSession, type Loaded } from './session'
import { SPACE } from './windows'

/** What each tab has for itself */
type View = Pick<State, 'shown' | 'activeId' | 'anchor' | 'cursor'> & { selected: Map<string, ReadonlySet<string>> }
type Change = { clock: number; tab: string; action: Action; view: View }
type Message =
  | { type: 'change'; change: Change; sources: Source[] }
  | { type: 'hello'; tab: string }
  | { type: 'state'; to: string; clock: number; state: State; sources: Source[] }

const OWN = new Set<Action['type']>(['show', 'select', 'selectThese', 'selectAll', 'restore'])
const tab = crypto.randomUUID()
const channel = new BroadcastChannel(SPACE)
const send = (message: Message) => channel.postMessage(message)

let state = initialState
let clock = 0
let ready = false
let recent: { change: Change; before: State }[] = [] // the last changes, to go back by
const early: Extract<Message, { type: 'change' }>[] = [] // (come before this tab knew what they're changes to)
const listeners = new Set<() => void>()

function set(next: State) {
  if (next === state) return
  state = next
  listeners.forEach((tell) => tell())
}

const viewOf = ({ shown, activeId, anchor, cursor, docs }: State): View => ({
  shown, activeId, anchor, cursor, selected: new Map(docs.filter((d) => d.selected.size).map((d) => [d.id, d.selected])),
})
function withView(to: State, { selected, ...view }: View): State {
  const docs = to.docs.map((d) => {
    const ids = selected.get(d.id)
    return { ...d, selected: new Set(ids ? d.pages.filter((p) => ids.has(p.id)).map((p) => p.id) : []) }
  })
  return showSome({ ...to, ...view, docs })
}

/** The files that come with a change, which other tabs don't have yet */
const broughtBy = (action: Action): Source[] =>
  (action.type === 'open' ? [action.doc.baseId] : action.type === 'retake' ? [action.sourceId] : action.type === 'replace' ? [...new Set([...action.pages.values()].flatMap((p) => [p.sourceId, ...(p.over ? [p.over.sourceId] : [])]))] : action.type === 'lay' ? [...new Set([...action.over.values()].map((o) => o.sourceId))] : []).flatMap((id) => getSource(id) ?? [])

const later = (a: Change, b: Change) => a.clock - b.clock || (a.tab < b.tab ? -1 : 1)
const remember = (change: Change, before: State) => { recent = [...recent.slice(-49), { change, before }] }

function receive({ change, sources }: Extract<Message, { type: 'change' }>) {
  for (const source of sources) if (!getSource(source.id)) addSource(source)
  clock = Math.max(clock, change.clock)
  const own = viewOf(state)
  const crossed = recent.findIndex((r) => later(r.change, change) > 0)
  let now = crossed < 0 ? state : recent[crossed]!.before
  const todo = crossed < 0 ? [change] : [change, ...recent.slice(crossed).map((r) => r.change)]
  if (crossed >= 0) recent = recent.slice(0, crossed)
  for (const each of todo) {
    remember(each, now)
    now = reduce(withView(now, each.view), each.action)
  }
  set(withView(now, own))
}

export const store = {
  get: () => state,
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  },
  dispatch(action: Action) {
    const before = state
    const next = reduce(before, action)
    if (next === before) return
    if (!OWN.has(action.type)) {
      const change: Change = { clock: ++clock, tab, action, view: viewOf(before) }
      remember(change, before)
      send({ type: 'change', change, sources: broughtBy(action) })
    }
    set(next)
    changed()
  },
}

channel.onmessage = ({ data }: MessageEvent<Message>) => {
  if (data.type === 'change') {
    if (ready) receive(data)
    else early.push(data)
  } else if (data.type === 'hello' && ready) {
    const sources = [...usedSources(allDocs(state))].flatMap((id) => getSource(id) ?? [])
    send({ type: 'state', to: data.tab, clock, state, sources })
  }
}

// Kept in the browser by the tab a change is made in, a moment after it (see session.ts)
let timer = 0
let failed: ((e: unknown) => void) | null = null
/** Whether there's something not kept yet */
export let writing = false
function changed() {
  if (!ready || !failed) return
  writing = true
  clearTimeout(timer)
  timer = window.setTimeout(() => keepState(state, clock).then(() => { writing = false }, failed!), 200)
}

/** Another tab's state, if there's one to ask */
async function askOthers() {
  const { held } = await navigator.locks.query()
  if (!held?.some((l) => l.name === `${SPACE}-open`)) return null
  return new Promise<Extract<Message, { type: 'state' }> | null>((resolve) => {
    const answer = ({ data }: MessageEvent<Message>) => { if (data.type === 'state' && data.to === tab) resolve(data) }
    channel.addEventListener('message', answer)
    setTimeout(() => resolve(null), 3000) // (it may be asleep: then as last kept)
    send({ type: 'hello', tab })
  })
}

async function begin(onFailed: (e: unknown) => void): Promise<boolean> {
  const others = await askOthers().catch(() => null)
  const loaded: Loaded = await loadSession(!others)
  if (others) {
    others.sources.forEach(addSource)
    clock = others.clock
    set(others.state)
  } else if (loaded.state) {
    clock = loaded.clock
    set({ ...initialState, ...loaded.state })
  }
  if (loaded.kept) failed = onFailed
  ready = true
  const from = clock
  for (const message of early.splice(0)) if (message.change.clock > from) receive(message)
  void navigator.locks.request(`${SPACE}-open`, { mode: 'shared' }, () => new Promise(() => {})) // (held while this tab is open)
  return loaded.kept
}

let begun: Promise<boolean> | undefined
/** Takes up what's open, in another tab or on the last visit (once, however often it's asked); whether work is kept */
export const start = (onFailed: (e: unknown) => void) => (begun ??= begin(onFailed))
