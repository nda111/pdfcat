// The account, as every CSW Studio app has it (corecat's @corecat/ui/account): the tool panel's button (shown once the hub is there: the
// account's name and photo when connected, a dot when the sync or the server is in trouble; "Account" when not) and its dialog: who,
// which server, how the sync is going, the vault password, connecting, switching account or disconnecting (asked once more in the page's
// ConfirmHost). What's pdfcat's: its words for what connecting gives, its logo, and that its data stays (pipelines, signatures, the
// bookshelf: account.ts's and shelf.ts's).
import { AccountButton as Button, AccountDialog as Dialog } from '@corecat/ui/account'
import { askAgain, useSyncStatus } from './account'
import { connect, hubName, manageUrl, photo, useConn } from './hub'
import { currentLang, t, useLang } from './i18n'
import { Logo } from './icons'

const useWhole = () => { useLang(); const c = useConn(), sync = useSyncStatus(); return { ...c, sync } }
const lang = () => (currentLang() === 'ko' ? 'ko' : 'en') as 'ko' | 'en'

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const conn = useWhole()
  return (
    <Dialog
      open={open} onClose={onClose} conn={conn} lang={lang()} app="pdfcat" logo={<Logo className="text-primary size-8" />} intro={t('accountIntro')}
      photo={photo} onConnect={connect} hubName={hubName()} manageUrl={manageUrl()} onAskAgain={askAgain} sync
    >
      {conn.hub.server && <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('accountStays')}</p>}
    </Dialog>
  )
}

/** The tool panel's account button */
export function AccountButton({ className, fades, onOpen }: { className?: string; fades?: string; onOpen: () => void }) {
  const conn = useWhole()
  return <Button conn={conn} lang={lang()} photo={photo} onOpen={onOpen} className={className} labelClassName={fades} />
}
