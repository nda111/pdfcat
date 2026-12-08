// What an earlier version kept, as it's kept now
import type { OpenDocument, Page, State } from './documents'
import { around, type Box, type Markup, type Point } from './markup'
import { shapeIn } from './shapes'

type Old = { kind: 'rect' | 'ellipse'; box: Box; width: number } | { kind: 'text'; at: Point; turn: number }

function markup(m: Markup | Old): Markup {
  if (m.kind === 'rect' || m.kind === 'ellipse') {
    const { box, ...rest } = m
    return { ...rest, kind: 'shape', shape: m.kind, contours: shapeIn(m.kind, box, 1) } as unknown as Markup
  }
  if (m.kind === 'text' && 'at' in m) {
    // (it had no width of its own)
    const { at: [x, y], ...rest } = m, far = 0.4, end = ([[x + far, y], [x, y - far], [x - far, y], [x, y + far]] as Point[])[m.turn]!
    return { ...rest, box: around([[x, y], end]), align: 'top left' } as unknown as Markup
  }
  return m as Markup
}
const pages = (list: Page[]) => (list.some((p) => p.markups?.length) ? list.map((p) => (p.markups ? { ...p, markups: p.markups.map(markup) } : p)) : list)
const document = (d: OpenDocument): OpenDocument => {
  const now = pages(d.pages), steps = (list: OpenDocument['past']) => list.map((s) => ({ ...s, pages: pages(s.pages) }))
  return { ...d, pages: now, saved: d.saved === d.pages ? now : d.saved, original: d.original === d.pages ? now : d.original, past: steps(d.past), future: steps(d.future) }
}
export const asNow = (state: State): State => ({ ...state, docs: state.docs.map(document), unmade: (state.unmade ?? []).map((u) => ({ ...u, docs: u.docs.map(document) })) })
