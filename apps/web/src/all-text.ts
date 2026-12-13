// Ctrl+A where pages are read: all the text of what's shown there, and nothing else of the window. Only pages in sight have their text in the page, so it
// isn't the browser's own selecting: it's marked as selected wherever it comes into sight, and copied from the files.
import { isTyping } from '@corecat/ui/lib/keys'
import { useEffect, useRef, type RefObject } from 'react'
import { toast } from 'sonner'
import type { Page } from './documents'
import { t } from './i18n'
import { plainText } from './pdf/save'
import { VIEWING } from './windows'

let chosen: { text: string | null; coming: Promise<string> } | null = null
/** The text chosen like that, once it's known */
export const allText = () => chosen?.text ?? ''

export function useAllText(frame: RefObject<HTMLElement | null>, pages: Page[], on: boolean) {
  const latest = useRef({ pages, on }), key = pages.map((p) => `${p.id} ${p.sourceId} ${p.over?.sourceId ?? ''}`).join()
  useEffect(() => { latest.current = { pages, on } })
  useEffect(() => {
    const listening = new AbortController(), early = { signal: listening.signal, capture: true }
    let here = VIEWING // (in the editor: what was pressed last is in there)
    const drop = () => { chosen = null; frame.current?.removeAttribute('data-all-text') }
    window.addEventListener('pointerdown', (e) => {
      const target = e.target as Element
      if (target.closest?.('[role=menu], [data-sonner-toaster]')) return
      here = VIEWING || !!frame.current?.contains(target)
      if (e.button === 0 || !here) drop()
    }, early)
    window.addEventListener('keydown', (e) => {
      const target = e.target as Element
      if (e.key === 'Escape') return drop()
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyA' || !latest.current.on || isTyping(target) || target.closest?.('[role=dialog], [role=menu]')) return
      if (!here && frame.current?.dataset.alone === undefined) return
      e.preventDefault()
      e.stopPropagation()
      getSelection()?.empty()
      frame.current?.setAttribute('data-all-text', '')
      const mine = { text: null as string | null, coming: plainText(latest.current.pages) }
      chosen = mine
      mine.coming.then((text) => { mine.text = text }, console.error)
    }, early)
    document.addEventListener('copy', (e) => {
      if (!chosen || !getSelection()?.isCollapsed) return
      e.preventDefault()
      e.stopPropagation()
      const { text, coming } = chosen
      if (text !== null) return e.clipboardData!.setData('text/plain', text)
      // (a long one, not read to its end yet)
      void navigator.clipboard.write([new ClipboardItem({ 'text/plain': coming.then((s) => new Blob([s], { type: 'text/plain' })) })]).catch((error) => { console.error(error); toast.error(t('copyFailed')) })
    }, early)
    return () => { listening.abort(); drop() }
  }, [key])
}
