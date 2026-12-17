// The vault (corecat's: @corecat/client/vault, @corecat/ui/components/vault-dialog; 72_corecat_1_1_0_lists_and_vault.md) in pdfcat's
// words, and the way out when its password is forgotten: the account's vault taken away with the account's own sign-in password, to be
// made anew. What was locked with it (bookshelf files, signatures) can never be opened again: deleted too, if the user says so (it is
// by default). Asked for from where locked things are shown: `forgotVault()`; the dialog once in the page.
import { resetVault, VaultError } from '@corecat/client/vault'
import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { PasswordInput } from '@corecat/ui/components/password-input'
import { Spinner } from '@corecat/ui/components/spinner'
import type { VaultWords } from '@corecat/ui/components/vault-dialog'
import { KeyRound } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { tIn, t, type Lang } from './i18n'
import { driveNow, shelfOnly } from './drive'
import { shelf } from './shelf'
import { remove as removeSignature, useSignatures } from './signatures'

/** pdfcat's own words over corecat's: what it locks (`sign`: the field in the signing dialog) */
export const vaultWords = (lang: Lang, where?: 'sign'): VaultWords => ({
  makeText: tIn(lang, shelfOnly() ? 'vaultMakeTextShelf' : 'vaultMakeText'),
  openText: tIn(lang, 'vaultOpenText'),
  ...(where === 'sign' ? { here: tIn(lang, 'signVaultHere') } : {}),
})

let on = false
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
/** The dialog for a forgotten vault password, opened */
export const forgotVault = () => { on = true; tell() }

/** "Forgot your vault password?", where locked things are shown */
export function ForgotLink({ className }: { className?: string }) {
  return <button type="button" data-vault-forgot onClick={forgotVault} className={`text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline ${className ?? ''}`}>{t('vaultForgot')}</button>
}

export function VaultForgotDialog({ onDeleteShelf }: { onDeleteShelf: (ids: string[]) => Promise<void> }) {
  const open = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => on)
  const signatures = useSignatures().list
  const [password, setPassword] = useState(''), [deletes, setDeletes] = useState(true), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false)
  const close = () => { on = false; tell(); setPassword(''); setWrong(''); setBusy(false); setDeletes(true) }
  async function go() {
    if (!password) return setWrong(t('vaultForgotEmpty'))
    setBusy(true)
    // (what's locked, as it was before: after, none of it can be opened)
    // (those in My files are the person's, maybe another app's too: deleted in dbcat, not from here)
    const files = driveNow() ? [] : shelf().filter((i) => i.locked && !i.coming).map((i) => i.id), signs = signatures.filter((s) => s.locked).map((s) => s.id)
    try { await resetVault(password) } catch (e) { setBusy(false); return setWrong(e instanceof VaultError ? t('vaultForgotWrong') : t('vaultFailed')) }
    if (deletes) {
      signs.forEach(removeSignature)
      if (files.length) await onDeleteShelf(files).catch(console.error)
    }
    close(); toast.success(t('vaultForgotDone'))
  }
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) close() }}>
      <DialogContent id="vault-forgot" showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5"><KeyRound className="text-destructive size-5" /> {t('vaultForgotTitle')}</DialogTitle>
          <DialogDescription className="leading-relaxed break-keep">{t(shelfOnly() ? 'vaultForgotTextShelf' : 'vaultForgotText')}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void go() }}>
          <PasswordInput text={{ show: t('passwordShow'), hide: t('passwordHide') }} id="vault-forgot-password" autoFocus autoComplete="current-password" aria-label={t('vaultForgotPassword')} placeholder={t('vaultForgotPassword')} value={password} onChange={(e) => { setPassword(e.target.value); setWrong('') }} />
          <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox id="vault-forgot-delete" checked={deletes} onCheckedChange={(v) => setDeletes(v === true)} /> {t(driveNow() ? 'vaultForgotDeleteSigns' : 'vaultForgotDelete')}</label>
          {wrong && <p id="vault-forgot-wrong" role="alert" className="text-destructive text-sm">{wrong}</p>}
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={close}>{t('cancel')}</Button>
            <Button id="vault-forgot-go" type="submit" variant="destructive" disabled={busy}>{busy && <Spinner className="size-4" />}{t('vaultForgotGo')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
