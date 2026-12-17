// The account, as every CSW Studio app has it (corecat's @corecat/ui/account): the tool panel's button (shown once the hub is there: the
// account's name and photo when connected, a dot when the sync or the server is in trouble; "Account" when not) and its dialog: who,
// which server, how the sync is going, the vault password, connecting, switching account or disconnecting (asked once more in the page's
// ConfirmHost). What's pdfcat's: its words for what connecting gives, its logo, and that its data stays (pipelines, signatures, the
// bookshelf: account.ts's and shelf.ts's).
import { AccountButton as Button, AccountDialog as Dialog } from '@corecat/ui/account'
import { askAgain, useSyncStatus } from './account'
import { useDrive } from './drive'
import { connect, hubName, manageUrl, photo, useConn } from './hub'
import { currentLang, t, useLang } from './i18n'
import { Logo } from './icons'

// What's to be done before the account's let go of here, while this page is still its own (App.tsx: changes not saved put aside for it);
// false: not all of it could be, and it stays
const before = new Set<() => Promise<boolean>>()
export const onLeaving = (fn: () => Promise<boolean>) => { before.add(fn); return () => { before.delete(fn) } }
const left = async () => { for (const f of before) if (!await f()) return false; return true }

const useWhole = () => { useLang(); const c = useConn(), sync = useSyncStatus(); return { ...c, sync } }
const lang = () => (currentLang() === 'ko' ? 'ko' : 'en') as 'ko' | 'en'

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const conn = useWhole(), shelf = useDrive() === false
  return (
    <Dialog
      open={open} onClose={onClose} conn={conn} lang={lang()} app="pdfcat" logo={<Logo className="text-primary size-8" />} intro={t(shelf ? 'accountIntroShelf' : 'accountIntro')}
      photo={photo} onConnect={connect} hubName={hubName()} manageUrl={manageUrl()} onAskAgain={askAgain} sync
      onSwitch={left} onDisconnect={left}
    >
      {conn.hub.server && <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t(shelf ? 'accountStaysShelf' : 'accountStays')}</p>}
    </Dialog>
  )
}

/** The tool panel's account button */
export function AccountButton({ className, fades, onOpen }: { className?: string; fades?: string; onOpen: () => void }) {
  const conn = useWhole()
  return <Button conn={conn} lang={lang()} photo={photo} onOpen={onOpen} className={className} labelClassName={fades} />
}
