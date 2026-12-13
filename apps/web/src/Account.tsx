// The account, as every CSW Studio app has it (tabcat's Account.tsx): the tool panel's button (shown once the hub is there: the account's
// name and photo when connected, "Account" when not) and its dialog: who, which server, why the server can't be reached (and how to allow
// it), connecting, and switching account or disconnecting (the hub's, for every app at once). What pdfcat keeps on the account (pipelines,
// signatures, the bookshelf) is account.ts's and shelf.ts's.
import { useEffect, useState } from 'react'
import { AlertTriangle, KeyRound, LogOut, Server, Shield, User, UserRoundCog } from 'lucide-react'
import { Avatar as Circle } from '@corecat/ui/components/avatar'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Loading } from '@corecat/ui/components/loading'
import { cn } from 'cn'
import { accountPage } from '@corecat/client'
import { connect, hub, hubName, manageUrl, photo, useConn, type Me } from './hub'
import { t } from './i18n'
import { Logo } from './icons'

const hostOf = (server: string | null) => { try { return new URL(server ?? '').host } catch { return server ?? '' } }
const nameOf = (me: Me | null, user: { name: string; username: string } | null) => me?.name || me?.username || user?.name || user?.username || ''

/** The account's photo, else the first letter of its name in the account's colour (corecat's Avatar) */
function Avatar({ me, name, size, className }: { me: Me | null; name: string; size: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { let on = true; void photo(me).then((s) => on && setSrc(s)); return () => { on = false } }, [me?.avatar])
  return <Circle name={name} color={me?.color} src={src} size={size} className={className} />
}

// Switching account and disconnecting are the hub's (for every app at once). A hub from before it could do them doesn't answer them:
// then its own page, as before.
async function switchAccount() {
  try { await hub.switchAccount() } catch { window.open(manageUrl(), '_blank', 'noopener') }
}
async function disconnect() {
  try { await hub.disconnect() } catch { window.open(manageUrl(), '_blank', 'noopener') }
}

function Problem() {
  const { hub } = useConn()
  if (!hub.server || !hub.problem) return null
  const text = hub.problem === 'local-network' ? t('accountLocalNetwork') : hub.problem === 'unreachable' || hub.problem === 'timeout' ? t('accountUnreachable') : t('accountProblem', { why: hub.problem })
  return <p className="text-destructive flex items-start gap-2 text-sm leading-relaxed break-keep" role="alert" data-reason={hub.problem}><AlertTriangle className="mt-0.5 size-4 shrink-0" />{text}</p>
}

function AccountBody({ onClose }: { onClose: () => void }) {
  const c = useConn(), [sure, setSure] = useState(false)
  if (!c.loaded) return <Loading />
  if (!c.hub.hub) return <p id="account-nohub" className="text-muted-foreground text-sm leading-relaxed break-keep">{t('accountNoHub', { hub: hubName() })}</p>
  if (!c.hub.server) return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm leading-relaxed break-keep">{t('accountIntro')}</p>
      <Button id="account-connect" className="self-start" onClick={connect}><Server />{t('accountConnect')}</Button>
    </div>
  )
  const name = nameOf(c.me, c.hub.user), username = c.me?.username ?? c.hub.user?.username ?? '', server = c.hub.server
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <Avatar me={c.me} name={name} size={44} />
        <span className="flex min-w-0 grow flex-col">
          <span id="account-name" className="truncate font-medium">{name}</span>
          {username !== name && <span className="text-muted-foreground truncate text-xs">{username}</span>}
        </span>
        {/* (the server's pages open in a new tab) */}
        {c.me?.admin && <Button asChild variant="ghost" size="icon" title={t('accountAdmin')} aria-label={t('accountAdmin')}><a href={`${server}/admin`} target="_blank" rel="noopener" onClick={onClose}><Shield /></a></Button>}
        <Button asChild variant="ghost" size="icon" title={t('accountYours')} aria-label={t('accountYours')}><a href={`${server}/account`} target="_blank" rel="noopener" onClick={onClose}><User /></a></Button>
      </div>
      <div className="text-muted-foreground flex items-center gap-2 text-sm"><Server className="size-4" /><span>{t('accountServer')}</span><span id="account-server" className="text-foreground grow truncate text-right">{hostOf(server)}</span></div>
      <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('accountStays')}</p>
      {/* (the vault password, changed or started anew on the account's page: one vault for every app; corecat 1.2.0, 74) */}
      {accountPage('vault') && <Button asChild variant="outline" size="sm" className="self-start"><a id="vault-account" href={accountPage('vault')!} target="_blank" rel="noopener" onClick={onClose}><KeyRound />{t('vaultOnAccount')}</a></Button>}
      <Problem />
      {/* (disconnecting asked once more, in place: every app lets go) */}
      {sure ? (
        <div id="account-sure" role="alertdialog" aria-labelledby="account-sure-title" className="flex flex-col gap-2 rounded-lg border p-3">
          <p id="account-sure-title" className="text-sm font-medium">{t('accountDisconnectTitle', { server: hostOf(server) })}</p>
          <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('accountDisconnectText')}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setSure(false)}>{t('cancel')}</Button>
            <Button type="button" variant="destructive" size="sm" id="account-disconnect-sure" autoFocus onClick={() => { setSure(false); void disconnect() }}><LogOut />{t('accountDisconnect')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" id="account-switch" onClick={() => { onClose(); void switchAccount() }}><UserRoundCog />{t('accountSwitch')}</Button>
          <Button type="button" variant="ghost" size="sm" id="account-disconnect" className="text-destructive" onClick={() => setSure(true)}><LogOut />{t('accountDisconnect')}</Button>
        </div>
      )}
    </div>
  )
}

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      <DialogContent id="account" showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5"><Logo className="text-primary size-8" /> {t('account')}</DialogTitle>
          <DialogDescription className="sr-only">{t('accountIntro')}</DialogDescription>
        </DialogHeader>
        <AccountBody onClose={onClose} />
        <DialogFooter><Button onClick={onClose}>{t('accountClose')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The tool panel's account button: the account's name and photo when connected ("Account" when not); shown once the hub is there */
export function AccountButton({ className, fades, onOpen }: { className?: string; fades?: string; onOpen: () => void }) {
  const c = useConn()
  if (!c.loaded || !c.hub.hub) return null
  const name = c.hub.server ? nameOf(c.me, c.hub.user) : ''
  return (
    <Button id="btn-account" variant="ghost" className={className} data-connected={c.hub.server ? '' : undefined} aria-label={name || t('account')}
      title={c.hub.server ? [name, c.me?.username !== name ? c.me?.username : ''].filter(Boolean).join('\n') : t('account')} onClick={onOpen}>
      {c.hub.server ? <Avatar me={c.me} name={name} size={18} className="shrink-0" /> : <User />}
      <span className={cn(fades)}>{name || t('account')}</span>
      {!!c.hub.server && !!c.hub.problem && <AlertTriangle className="text-destructive ml-auto size-3.5" />}
    </Button>
  )
}
