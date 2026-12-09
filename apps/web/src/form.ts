// Forms: what's filled in is kept with the pages, by the fields' names, and written into the file's own fields when it's saved.
// (The worker that writes files uses this too: nothing of the window in it.)
import { LEADING, wrapped } from './markup'

/** Text, or what's chosen; a box that isn't ticked is 'Off' */
export type FieldValue = string | string[]
export type Look = { size: number; multiline: boolean; comb: boolean; maxLen: number }
export const PAD = 2 // (pt, within a field)
export const ROUND = 3 // (pt, its corners, where it's made here)
/** The app's red on paper: what fields made here are marked with, and all are outlined in while they're filled in */
export const FIELD_INK = '#d31510'

/** How text is set in a field that big (pt): its size, if the one it's to have doesn't fit or there's none, and its lines */
export function setIn(text: string, { size: wanted, multiline, comb, maxLen }: Look, width: number, height: number, widthOf: (text: string, size: number) => number): { size: number; lines: string[] } {
  const room = Math.max(4, width - 2 * PAD), high = Math.max(4, height - 2)
  const linesAt = (size: number) => (multiline ? wrapped(text, room, (t) => widthOf(t, size)) : [text.replace(/\s*\n\s*/g, ' ')])
  let size = wanted && wanted * 1.1 < high && !(multiline && wanted * LEADING * 2 > high && high > 30) ? wanted : multiline ? Math.min(12, high * 0.7) : Math.min(14, high * 0.72)
  if (comb && maxLen) return { size: Math.min(size, (width / maxLen) * 1.1), lines: [text.slice(0, maxLen)] }
  for (; size > 4; size -= 0.5) {
    const lines = linesAt(size)
    if (lines.length * size * (multiline ? LEADING : 1.1) <= high + 0.5 && (multiline || widthOf(lines[0]!, size) <= room)) break
    if (wanted && size === wanted && !multiline && widthOf(text, size) <= room) break
  }
  return { size, lines: linesAt(size) }
}

/** A button's value is a name in its file, which has bytes only: text beyond plain letters is in UTF-8 there */
export const asBytes = (text: string) => String.fromCharCode(...new TextEncoder().encode(text))
export const fromBytes = (name: string) => {
  if (!/[\x80-\xff]/.test(name) || /[^\x00-\xff]/.test(name)) return name
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (c) => c.charCodeAt(0))) } catch { return name }
}
