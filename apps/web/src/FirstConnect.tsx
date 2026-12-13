// The first connect, as every CSW Studio app asks it (corecat's FirstConnectDialog, tabcat's FirstConnect.tsx): this browser has pipelines
// or signatures of its own, and the account has some too; what to do with this browser's (account.ts's onFirst waits for the answer).
// In pdfcat's words: nothing is kept aside in Settings, as this browser's own stay here as they were, seen again once it's disconnected.
import { useSyncExternalStore } from 'react'
import { FirstConnectDialog } from '@corecat/ui/first-connect'
import { toast } from 'sonner'
import { setFirstAsker, type AccountDoc, type FirstChoice, type FirstInfo } from './account'
import { currentLang, t } from './i18n'

let asking: { info: FirstInfo; done: (c: FirstChoice | null) => void } | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
setFirstAsker((info) => new Promise((done) => { asking = { info, done }; tell() }))

const sizeOf = (d: AccountDoc) => t('firstSize', { p: String(d.pipelines.length), s: String(d.signatures.length) })
const said: Record<FirstChoice, Parameters<typeof t>[0]> = { import: 'firstDoneImport', merge: 'firstDoneMerge', replace: 'firstDoneReplace', keep: 'firstDoneKeep' }

/** The question, when the account's sync asks it (mounted once) */
export function FirstConnectHost() {
  const a = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => asking)
  const answer = (c: FirstChoice | null) => { const x = asking; asking = null; tell(); x?.done(c); if (c) toast.success(t(said[c])) }
  if (!a) return null
  const lang = currentLang() === 'ko' ? 'ko' : 'en'
  return (
    <FirstConnectDialog
      open lang={lang} nouns={{ root: t('firstRoot'), roots: t('firstRoots') }}
      words={{ title: t('firstTitle'), intro: t('firstIntro'), importText: t('firstImportText'), keepText: t('firstKeepText'), mergeText: t('firstMergeText'), replaceText: t('firstReplaceText'), sureText: t('firstSureText') }}
      mine={sizeOf(a.info.mine)} theirs={sizeOf(a.info.theirs)} server={a.info.server}
      onChoose={(k) => answer(k)} onLater={() => answer(null)}
    />
  )
}
