// Translation by askcat (task 109, 3): which language a text is in, which it goes into, and what askcat is asked. Only pdfcat's two
// languages, English and Korean: into the person's own (pdfcat's language), or, a text already in it, into the other one.
import type { Lang } from './i18n'

export const LANG_NAMES: Record<Lang, string> = { en: 'English', ko: 'Korean (한국어)' }
export const MOST = 30_000 // (characters of a page's text sent, at most: a page has far fewer, and askcat takes 100,000 in all)

/** The language a text is mostly in (null: neither, or nothing to tell by) */
export function langOf(text: string): Lang | null {
  const hangul = (text.match(/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  if (!hangul && !latin) return null
  // (a Korean syllable is a word's part; an English word is several letters: English words in a Korean text don't make it English)
  return hangul * 3 >= latin ? 'ko' : 'en'
}

export const other = (lang: Lang): Lang => (lang === 'ko' ? 'en' : 'ko')

/** Into the person's language, or, already in it, the other */
export function targetFor(text: string, mine: Lang): Lang {
  return langOf(text) === mine ? other(mine) : mine
}

/** What askcat is asked: a translation alone, in Markdown, as the original is laid out */
export function promptFor(to: Lang, from: 'text' | 'picture'): string {
  const what = from === 'picture' ? 'the text in the picture given' : 'the text given'
  return [
    `Translate ${what} into ${LANG_NAMES[to]}.`,
    'Write only the translation, in plain Markdown: keep its paragraphs, headings and lists, and join lines the page broke in the middle of a sentence.',
    'Keep names, numbers, formulas, citations such as [12] and web addresses as they are.',
    'No preface, no notes, no quotation marks around it.',
    ...(from === 'picture' ? ['If there is no text in it, say so in one short sentence.'] : []),
  ].join(' ')
}
