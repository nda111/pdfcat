// Citations by name and year, where the paper has no link for them (csw-studio task 109, 5): "(Marrow et al., 2019)", "(Marrow and
// Fennel, 2019a; Quill, 2021)", "Quill (2021)". Each leads to the entry of the list of references whose first author and year they are,
// as "[12]" leads to the twelfth (made-links.ts, named.ts). Only those the list has are made: words that only look like one lead nowhere.
import { namesIn } from '../references/bibtex'
import type { Reference } from '../references/list'
import { familyOf } from '../references/names'

const OF = String.raw`(?:(?:van|von|de|der|den|da|del|della|di|du|la|le|ten|ter)\s+)*`
const NAME = String.raw`${OF}\p{Lu}[\p{L}'’-]+`
const WHO = String.raw`${NAME}(?:\s+et\s+al\.?|\s+(?:and|&)\s+${NAME})?`
const YEAR = String.raw`(?:19|20)\d\d[a-z]?`
/** In brackets, each of those there ("(e.g., Marrow et al., 2019; Quill, 2021)"); or a name with its year after it in brackets ("Quill (2021)") */
export const BY_NAME = new RegExp(String.raw`(?<=[(;]\s*(?:e\.g\.,?\s*|see\s+|cf\.\s*)?)(${WHO}),?\s+(${YEAR})(?![\p{L}\d])|(${WHO})\s+\((${YEAR})\)`, 'gu')

/** A family name as it's matched: its last word, without accents, in small letters */
const plain = (name: string) => (name.trim().split(/\s+/).at(-1) ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** The place a citation by name is known as in made-links.ts: 'cite marrow 2019a' */
export const keyOf = (who: string, year: string) => `cite ${plain(who.replace(/\s+et\s+al\.?$/i, '').split(/\s+(?:and|&)\s+/)[0]!)} ${year}`

/** The names an entry is cited by: its first author's family name and its year, with the letter after the year if it has one */
export function keysOf(ref: Reference): string[] {
  const first = namesIn(ref.authors)[0], year = ref.year
  if (!first || !/^(?:19|20)\d\d$/.test(year)) return []
  const family = first.includes(',') ? first.split(',')[0]! : familyOf(first), letter = new RegExp(`\\b${year}([a-z])\\b`).exec(ref.text)?.[1]
  if (!plain(family)) return []
  return [...(letter ? [keyOf(family, year + letter)] : []), keyOf(family, year)]
}

/** The citations by name in a line: where each is in it, and the place it's known as */
export function byNameIn(text: string): { from: number; to: number; key: string }[] {
  return [...text.matchAll(BY_NAME)].map((m) => ({ from: m.index, to: m.index + m[0].length, key: keyOf(m[1] ?? m[3]!, m[2] ?? m[4]!) }))
}
