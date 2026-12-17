// An address that comes from someone else: in a document, or from a service
/** Only a site or a mail is ever opened from one: nothing that would run (javascript:, data:), or start another program */
export const mayOpen = (url: string) => { try { return ['http:', 'https:', 'mailto:'].includes(new URL(url).protocol) } catch { return false } }
/** In a tab of its own, which can't reach this one */
export const openAddress = (url: string) => { if (mayOpen(url)) window.open(url, '_blank', 'noopener,noreferrer') }
