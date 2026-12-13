import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Input } from '@corecat/ui/components/input'
import { useState } from 'react'
import { useExtensionVersion } from './extension'
import { t } from './i18n'

/** An address as it's typed, or null if it's none of the web's */
const addressOf = (text: string) => {
  const given = text.trim(), url = /^[a-z][a-z\d+.-]*:/i.test(given) && !/^[\w.-]+:\d/.test(given) ? given : `https://${given}`
  if (!given || !URL.canParse(url)) return null
  const { protocol, hostname, href } = new URL(url)
  return /^https?:$/.test(protocol) && (hostname.includes('.') || hostname === 'localhost') ? href : null
}

/** (a paper's own page at arXiv: what's wanted is the paper) */
const paperAt = (url: string) => url.replace(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|html)\/([^?#]+).*$/i, 'https://arxiv.org/pdf/$1')

/** A web page as a PDF, by its address, or (`pdf`) a PDF that's there: the extension reads it, as a page itself may not */
export function WebDialog({ pdf, open, onClose, onRead }: { pdf?: boolean; open: boolean; onClose: () => void; onRead: (url: string) => void }) {
  const [text, setText] = useState(''), there = !!useExtensionVersion(), url = addressOf(text)
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug">{t(pdf ? 'address' : 'web')}</DialogTitle><DialogDescription className="break-keep">{t(pdf ? (there ? 'addressText' : 'addressNeeds') : there ? 'webText' : 'webNeeds')}</DialogDescription></DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (url && there) { onRead(pdf ? paperAt(url) : url); setText('') } }}>
          <Input autoFocus aria-label={t('webAddress')} placeholder="https://" inputMode="url" spellCheck={false} value={text} disabled={!there} onChange={(e) => setText(e.target.value)} />
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!url || !there}>{t(pdf ? 'addressDo' : 'webDo')}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
