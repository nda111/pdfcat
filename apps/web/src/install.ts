// pdfcat as an app of its own, which the system can open PDFs with: how, without the extension, files on this computer come here. The browser says
// whether it can be installed, and asks; here it's only offered.
import { useSyncExternalStore } from 'react'

type Offer = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let offer: Offer | null = null
const listeners = new Set<() => void>()
const set = (to: Offer | null) => { offer = to; listeners.forEach((l) => l()) }
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as Offer) })
window.addEventListener('appinstalled', () => set(null))

/** Whether it can be, and isn't yet */
export const useInstallable = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l) }, () => !!offer)
/** The browser asks; whether it's done */
export async function install(): Promise<boolean> {
  const mine = offer
  if (!mine) return false
  set(null) // (it can be asked once)
  await mine.prompt()
  return (await mine.userChoice).outcome === 'accepted'
}
