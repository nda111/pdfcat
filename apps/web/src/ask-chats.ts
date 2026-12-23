// The askcat panel's chats (pdfcat task 109): one for each PDF, kept in this browser for each account, so the PDF opened again goes
// on in the same chat. Kept by the file: its node in the person's files (the same file in any window), else the document's own id.
// With it, its last few exchanges, to be shown again as they were (askcat keeps the chat itself: "Continue in askcat" opens it there).
// Signed out: the account's go from this browser with its data (CSW Studio's rule). Never for a locked PDF (nothing of it is sent).
import { dataKey, onSignedOut } from './account'
import { accountKey } from './hub'

const KEY = 'pdfcat:ask-chats'
const MOST = 200 // (files kept, the oldest let go first)
const SAID = 8 // (exchanges kept with each)
const LONG = 12_000 // (characters of an answer kept)

export type Said = { run: string; asked: string; answer: string; at: number }
export type Kept = { chat: string; said: Said[]; at: number }
type All = Record<string, Kept & { whose: string }>

const all = (): All => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v as All : {} } catch { return {} } }
const put = (v: All) => { try { if (Object.keys(v).length) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY) } catch { /* full, or not allowed: not kept */ } }
const keyOf = (whose: string, file: string) => `${whose}\n${file}`

/** What's kept for this file, for the account signed in now */
export function keptChat(file: string): Kept | null {
  const whose = accountKey()
  if (!whose) return null
  const k = all()[keyOf(whose, file)]
  return k && typeof k.chat === 'string' ? { chat: k.chat, said: Array.isArray(k.said) ? k.said : [], at: k.at } : null
}

/** Kept (null: forgotten, to start a new chat) */
export function keepChat(file: string, kept: Kept | null) {
  const whose = accountKey()
  if (!whose) return
  const now = all(), key = keyOf(whose, file)
  if (!kept) { delete now[key]; return put(now) }
  now[key] = { whose, chat: kept.chat, at: Date.now(), said: kept.said.slice(-SAID).map((s) => ({ ...s, answer: s.answer.slice(0, LONG) })) }
  const order = Object.entries(now).sort((a, b) => b[1].at - a[1].at)
  put(Object.fromEntries(order.slice(0, MOST)))
}

onSignedOut(() => {
  const whose = dataKey() || accountKey()
  put(Object.fromEntries(Object.entries(all()).filter(([, k]) => k.whose !== whose)))
})
