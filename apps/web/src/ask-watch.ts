// What askcat does from pdfcat's pages, watched: a change the person allowed in one of askcat's boxes (the Ask askcat tool's popover, a
// side panel: whichever asks through askcat.ts's `ask`), told as it's allowed and again as its run moves on past it, for the open
// documents to follow the new version askcat's tool saved (AskChanges.tsx). Only what was allowed here: a file changed elsewhere is
// asked about as it's saved, as before (the clash dialog).
import type { AskRun, AskState, createAsk } from '@corecat/client'

type Ask = ReturnType<typeof createAsk>
type Told = (what: 'allowed' | 'moved' | 'done') => void
const listeners = new Set<Told>()
const tell = (what: Parameters<Told>[0]) => listeners.forEach((l) => l(what))
let allowedAt = 0

/** Told when a change was allowed in a box here, when its run moved on past the card, and when that run is done */
export const onAskChange = (fn: Told) => { listeners.add(fn); return () => { listeners.delete(fn) } }
/** A change was allowed here lately (the last few minutes): what's changed now is likely askcat's */
export const allowedLately = (within = 5 * 60_000) => Date.now() - allowedAt < within

function watchedRun(r: AskRun): AskRun {
  // (the card allowed; told again once the run's past it: its tool has run, or is running, and once more as it's done)
  let allowed: string | null = null, any = false
  return {
    get state() { return r.state },
    run: r.run, chat: r.chat, stop: r.stop,
    async approve(card, say, words) {
      await r.approve(card, say, words)
      if (say !== 'once') return
      allowed = card; any = true; allowedAt = Date.now()
      tell('allowed')
    },
    async *[Symbol.asyncIterator]() {
      for await (const s of r as AsyncIterable<AskState>) {
        if (allowed && s.card?.id !== allowed) { allowed = null; tell('moved') }
        if (any && (s.done || s.error)) tell('done')
        yield s
      }
    },
  }
}

/** `ask`, each run watched */
export function watched(a: Ask): Ask {
  return { ...a, start: (o) => watchedRun(a.start(o)), follow: (run, chat) => watchedRun(a.follow(run, chat)) }
}
