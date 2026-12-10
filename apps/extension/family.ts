// What the CSW Studio family's apps (bibcat, tabcat, …) can ask this extension, without it being updated for each of them:
// pages at *.ghyeok.com send messages straight to it (externally_connectable); a page anywhere else can only read hello.json,
// to know it's there. What's handed between the apps goes between their pages; this does only what a page can't.
export const PROTOCOL = 1
/** What it does, besides saying hello: see background.ts */
export const CAPS = ['hello', 'open'] as const
/** Who may send messages to it */
export const FAMILY = ['https://*.ghyeok.com/*']
export const isFamily = (origin = '') => /^https:\/\/([a-z0-9-]+\.)*ghyeok\.com$/.test(origin)
/** What a page anywhere may read (nothing of the user's: no settings) */
export const hello = (version: string) => ({ app: 'pdfcat', version, protocol: PROTOCOL, caps: [...CAPS] })
