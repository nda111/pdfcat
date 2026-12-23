// askcat in pdfcat (corecat 1.11's AskBox): whether it's there to be asked, for the "Ask askcat" tool to be offered at all. Asked once
// for each account connected. Not on the server, turned off by its admin, or not for this account: the tool isn't shown (no button that
// does nothing). No model yet, or none that sees pictures: it is, and the box says so.
import { createAsk, type AskRun, type AskState } from '@corecat/client'
import { useSyncExternalStore } from 'react'
import { accountDoc, onAccount } from './account'
import { accountKey } from './hub'

export const ask = createAsk('pdfcat')

let shown = false, whose: string | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

function check() {
  const now = accountDoc() ? accountKey() : null
  if (now === whose) return
  whose = now
  if (shown) { shown = false; tell() }
  if (!now) return
  ask.status().then((s) => {
    if (whose !== now) return
    shown = s.ready || s.why === 'no-model' || s.why === 'no-sight'
    tell()
  }, () => {})
}
onAccount(check)
check()

/** Whether askcat may be asked here: the tool is offered */
export const useAskShown = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => shown)

/** `ask`, each answer told as it's written (what was asked, and the answer so far), for the box's answer to be kept */
export function heard(on: (prompt: string, s: AskState) => void): typeof ask {
  return {
    ...ask,
    start: (o) => {
      const r = ask.start(o)
      const run: AskRun = {
        get state() { return r.state },
        run: r.run, chat: r.chat, approve: r.approve, stop: r.stop,
        async *[Symbol.asyncIterator]() { for await (const s of r) { on(o.prompt, s); yield s } },
      }
      return run
    },
  }
}
