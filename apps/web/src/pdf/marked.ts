// What's marked up in the files themselves: found out for the pages in sight, and told once it's known
import { useEffect, useSyncExternalStore } from 'react'
import type { Page } from '../documents'
import type { Markup } from '../markup'
import { getPage, type Source } from './source'
import { annotationsIn } from './write'

const KINDS = /^(Highlight|Underline|StrikeOut|Square|Circle|Polygon|PolyLine|Line|Ink|Text|FreeText|Stamp|Squiggly|Caret|Widget)$/
const known = new Map<string, ReadonlyMap<number, Markup[]>>(), asked = new Set<string>(), reading = new Set<string>(), listeners = new Set<() => void>()
const NONE: Markup[] = []
let version = 0

async function look(source: Source, index: number) {
  if (known.has(source.id) || reading.has(source.id) || asked.has(`${source.id} ${index}`)) return
  asked.add(`${source.id} ${index}`)
  const there = (await (await getPage(source, index)).getAnnotations()) as { subtype?: string }[]
  if (!there.some((a) => KINDS.test(a.subtype ?? '')) || reading.has(source.id)) return
  await readMarks(source)
}
const files = new Map<string, Promise<void>>()
/** All there are in a file (it's read once, as a whole) */
export function readMarks(source: Source) {
  reading.add(source.id)
  if (!files.has(source.id)) files.set(source.id, annotationsIn(source.blob).then((marks) => {
    known.set(source.id, marks)
    version++
    listeners.forEach((tell) => tell())
  }))
  return files.get(source.id)!
}

/** Finds out about a page while it's in sight */
export function useLookForMarks(source: Source | undefined, index: number) {
  useEffect(() => {
    if (!source) return
    const timer = setTimeout(() => look(source, index).catch(console.error), 120)
    return () => clearTimeout(timer)
  }, [source, index])
}
/** Its file's own marks on a page, as they are in that: those changed or taken away since too */
export const marksInFile = (page: Pick<Page, 'sourceId' | 'index'>) => known.get(page.sourceId)?.get(page.index) ?? NONE
export const useMarksInFiles = () => void useSyncExternalStore((tell) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}, () => version)

/** The picture, made here or its file's, that's in a place for a signature; its file's is told by its name there */
export function signedIn(page: Page, { left, top, width, height }: { left: number; top: number; width: number; height: number }): Markup | undefined {
  const there = [...marksInFile(page).filter((m) => !page.without?.includes(m.annot!)), ...(page.markups ?? [])]
  return there.findLast((m) => (m.kind === 'picture' || (m.kind === 'other' && !m.form)) && Math.abs(m.box.left + m.box.width / 2 - left - width / 2) < width / 2 && Math.abs(m.box.top + m.box.height / 2 - top - height / 2) < height / 2)
}
