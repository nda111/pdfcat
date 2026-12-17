// The first connect, as every CSW Studio app asks it (corecat's askFirst and FirstConnectHost; account.ts's onFirst asks): this browser
// has pipelines or signatures of its own, and the account has some too; what to do with this browser's. Put off ("Decide later"), the
// sync waits ('waiting') and the account's dialog asks again ("Choose now"). In pdfcat's words: nothing is kept aside in Settings, as
// this browser's own stay here as they were, seen again once it's disconnected.
import { FirstConnectHost as Host } from '@corecat/ui/first-connect'
import type { AccountDoc } from './account'
import { useDrive } from './drive'
import { currentLang, t, useLang } from './i18n'

const sizeOf = (d: AccountDoc) => t('firstSize', { p: String(d.pipelines.length), s: String(d.signatures.length) })

/** Where the question is shown (mounted once) */
export function FirstConnectHost() {
  useLang()
  const shelf = useDrive() === false
  return (
    <Host<AccountDoc>
      lang={currentLang() === 'ko' ? 'ko' : 'en'} nouns={{ root: t('firstRoot'), roots: t('firstRoots') }} size={sizeOf}
      words={{ title: t('firstTitle'), intro: t('firstIntro'), importText: t('firstImportText'), keepText: t('firstKeepText'), mergeText: t('firstMergeText'), replaceText: t('firstReplaceText'), sureText: t(shelf ? 'firstSureTextShelf' : 'firstSureText') }}
    />
  )
}
