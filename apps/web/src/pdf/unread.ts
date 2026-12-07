// Whether there may be text on a page that can't be selected yet. A page without text: yes. One with text: only in its pictures,
// and only in those without text over them (a scan that was read has that). What's drawn as shapes isn't looked at.
import { useSyncExternalStore } from 'react'
import type { Page } from '../documents'
import { getPage, getSource, pageText, type Source } from './source'
import { shapesOf } from './shapes'

export type Unread = 'page' | 'pictures' | null

const letters = (pieces: { text: string }[]) => pieces.reduce((n, p) => n + p.text.trim().length, 0)
const known = new WeakMap<Source, Map<number, Promise<Unread>>>()

export function unreadOn(source: Source, index: number): Promise<Unread> {
  let pages = known.get(source)
  if (!pages) known.set(source, (pages = new Map()))
  if (!pages.has(index)) pages.set(index, look(source, index))
  return pages.get(index)!
}

async function look(source: Source, index: number): Promise<Unread> {
  const pieces = await pageText(source, index)
  if (letters(pieces) < 10) return 'page'
  const { images } = await shapesOf(await getPage(source, index), 0)
  return images.some(({ x0, y0, x1, y1 }) => {
    // (too small for a line of writing: a logo, a rule, a bullet)
    if (x1 - x0 < 60 || y1 - y0 < 24) return false
    return letters(pieces.filter((p) => p.x >= x0 - 2 && p.x < x1 && p.y > y0 && p.y <= y1 + 2)) < 5
  }) ? 'pictures' : null
}

// What's known of the pages asked about, for a menu: told again when there's more
const answers = new Map<string, Unread>(), asked = new Set<string>(), listeners = new Set<() => void>()
let version = 0
const keyOf = (p: Page) => `${p.sourceId} ${p.index}`
const MOST = 12 // (more pages than that aren't looked through: there may be some)

/** Finds out about pages that a menu may soon be opened for */
export function askUnread(pages: Page[]) {
  for (const page of pages.slice(0, MOST)) {
    const key = keyOf(page), source = getSource(page.sourceId)
    if (asked.has(key) || !source) continue
    asked.add(key)
    unreadOn(source, page.index).catch((): Unread => 'page').then((answer) => {
      answers.set(key, answer)
      version++
      listeners.forEach((tell) => tell())
    })
  }
}
/** Whether any of them may have some (as far as it's known by now: not, until it is) */
export const mayBeUnread = (pages: Page[]) => pages.length > MOST || pages.some((p) => !p.over && answers.get(keyOf(p)))
export const useUnread = () => void useSyncExternalStore((tell) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}, () => version)
