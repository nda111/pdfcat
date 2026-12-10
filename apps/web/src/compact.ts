import { useSyncExternalStore } from 'react'

const media = (query: string) => (typeof matchMedia === 'function' ? matchMedia(query) : null)
const watched = (query: string) => {
  const m = media(query)
  const listen = (changed: () => void) => {
    m?.addEventListener('change', changed)
    return () => m?.removeEventListener('change', changed)
  }
  const now = () => m?.matches ?? false
  return { now, use: () => useSyncExternalStore(listen, now) }
}

// A phone or a tablet: its browser takes no extensions, so they aren't offered (nothing hovers there; or it says it's one)
const agent = typeof navigator === 'object' ? navigator : null
export const NO_EXTENSIONS = !!(media('(hover: none)')?.matches || (agent as { userAgentData?: { mobile?: boolean } } | null)?.userAgentData?.mobile || /Android|iPhone|iPad|Mobile|SamsungBrowser/.test(agent?.userAgent ?? ''))

// A phone's screen (either way round), or a window as small: some of what's for a bigger one isn't offered there
const PHONE = watched('(max-width: 599px), (max-height: 499px)')
export const isPhone = PHONE.now
export const usePhone = PHONE.use

// That, or a tablet held upright, or one on its side that isn't high (a foldable opened, turned): the panels beside the pages lie over
// them instead, when asked for. (The last only where fingers are what's used: a computer's window as low has a mouse, and room beside.)
const SMALL = watched('(max-width: 599px), (max-height: 499px), (orientation: portrait) and (max-width: 1023px)')
const LOW = watched('(max-height: 700px)')
export const isCompact = () => SMALL.now() || (NO_EXTENSIONS && LOW.now())
export function useCompact() {
  const small = SMALL.use(), low = LOW.use()
  return small || (NO_EXTENSIONS && low)
}

// Fingers rather than a mouse
export const isCoarse = () => media('(pointer: coarse)')?.matches ?? false

