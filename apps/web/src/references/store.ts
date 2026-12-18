// The references checked since the page was opened, document by document: they stay while the dialog is closed, and go on being checked
import { useSyncExternalStore } from 'react'
import type { OpenDocument } from '../documents'
import { isAbort, job } from '../jobs'
import { textOfPage } from '../pdf/save'
import { getSource } from '../pdf/source'
import { check, recall, remember, type Checked, type Verdict } from './check'
import { mendedBy } from './lookup'
import { referencesIn, type Cited, type Reference } from './list'

export type Item = {
  ref: Reference
  /** where it is in the document */
  pageId: string; down: number
  /** it's to be checked */
  on: boolean
  result?: Checked
  /** what a person made of it */
  own?: Verdict
  note?: string
}
export type Review = { docId: string; name: string; items: Item[]; /** there's none: why */ none?: 'noText' | 'noList'; /** when it was checked last */ when?: number; running?: boolean; /** what's shown */ step: 'list' | 'results' }

let reviews: ReadonlyMap<string, Review> = new Map()
const listeners = new Set<() => void>()
function set(review: Review) {
  reviews = new Map(reviews).set(review.docId, review)
  listeners.forEach((tell) => tell())
}
export const useReview = (docId: string | null) => useSyncExternalStore((tell) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}, () => (docId ? reviews.get(docId) : undefined))
const change = (docId: string, by: (r: Review) => Partial<Review>) => { const r = reviews.get(docId); if (r) set({ ...r, ...by(r) }) }
export const setItem = (docId: string, id: string, to: Partial<Item>) => change(docId, (r) => ({ items: r.items.map((i) => (i.ref.id === id ? { ...i, ...to } : i)) }))
export const correct = (docId: string, id: string, to: Partial<Cited>) => change(docId, (r) => ({ items: r.items.map((i) => (i.ref.id === id ? { ...i, ref: { ...i.ref, ...to }, result: undefined, own: undefined } : i)) }))
/** Several at once: whether they're to be checked */
export const setOn = (docId: string, on: ReadonlyMap<string, boolean>) => change(docId, (r) => ({ items: r.items.map((i) => (on.has(i.ref.id) && on.get(i.ref.id) !== i.on ? { ...i, on: on.get(i.ref.id)! } : i)) }))
export const setAll = (docId: string, on: boolean) => change(docId, (r) => ({ items: r.items.map((i) => ({ ...i, on })) }))
export const setStep = (docId: string, step: Review['step']) => change(docId, () => ({ step }))

/** Reads a document's list, if that isn't known yet (`again`: whether or not) */
export async function readList(doc: OpenDocument, again = false): Promise<Review> {
  const known = reviews.get(doc.id)
  if (known && !known.none && !again) return known
  const pages: { pieces: Awaited<ReturnType<typeof textOfPage>>; height: number }[] = []
  for (const page of doc.pages) pages.push({ pieces: await textOfPage(page), height: getSource(page.sourceId)!.sizes[page.index]![page.rotation % 180 ? 'width' : 'height'] })
  const items = referencesIn(pages).map((ref): Item => {
    const page = doc.pages[ref.at.page]!, { top, height } = page.crop && page.rotation % 360 === 0 ? page.crop : { top: 0, height: 1 }
    const result = recall(ref.text)
    return { ref: mendedBy(ref, result?.found), pageId: page.id, down: Math.max(0, Math.min(1, (ref.at.down - top) / height)), on: true, result }
  })
  const written = pages.reduce((n, p) => n + p.pieces.reduce((m, piece) => m + piece.text.trim().length, 0), 0)
  const review: Review = { docId: doc.id, name: doc.name, items, step: 'list', ...(items.length < 2 ? { none: written < 40 * doc.pages.length ? 'noText' : 'noList' } : {}) }
  set(review)
  return review
}
/** Whether most of them are of kinds that aren't kept where they're looked up */
export const mostlyElse = (items: Item[]) => items.filter((i) => i.ref.kind === 'web' || i.ref.kind === 'software').length > items.length * 0.6

/** Looks up those that are to be, and aren't yet. Rejects if it's called off; what's known by then stays. */
export async function start(docId: string) {
  const review = reviews.get(docId)
  if (!review || review.running) return
  const todo = review.items.filter((i) => i.on && (!i.result || i.result.why === 'failed'))
  change(docId, () => ({ running: true, step: 'results', when: Date.now() }))
  try {
    await job('references', review.name, async (progress, signal) => {
      let done = 0
      await Promise.all(todo.map(async ({ ref }) => {
        const result = await check(ref, signal)
        remember(ref.text, result)
        setItem(docId, ref.id, { result, ref: mendedBy(ref, result.found) })
        progress(++done / todo.length)
      }))
    })
  } catch (e) {
    if (!isAbort(e)) throw e
  } finally {
    change(docId, () => ({ running: false, when: Date.now() }))
  }
}
export const verdictOf = (i: Item): Verdict | undefined => i.own ?? i.result?.verdict
