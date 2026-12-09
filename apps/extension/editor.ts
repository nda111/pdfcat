// Where the editor is: the published one, or for development this computer's (npm run dev:extension, build:local)
export const EDITOR_URL: string = import.meta.env.WXT_EDITOR_URL || (import.meta.env.DEV ? 'http://localhost:5173/' : 'https://pdfcat.ghyeok.com/')
/** (a match pattern has no port: any on this computer) */
export const EDITOR_MATCH = `${new URL(EDITOR_URL).protocol}//${new URL(EDITOR_URL).hostname}${new URL(EDITOR_URL).pathname}*`

/** Which of the two it's opened in: to be read, or changed */
export type Mode = 'view' | 'edit'
/** What goes wrong, said in the editor */
export type Trouble = 'failed' | 'notPdf' | 'fileAccess' | 'web'
/** From the background to the editor's page, through its content script. A file comes in pieces (messages have a size limit). */
export type ToEditor =
  | { type: 'there?' }
  | { type: 'start'; id: string; name: string; mode: Mode; /** it's a web page, not a PDF */ page?: boolean; /** it's one more of those there, not instead of them */ moved?: Moved }
  | { type: 'piece'; id: string; data: string }
  | { type: 'end'; id: string }
  | { type: 'trouble'; trouble: Trouble; name: string }

/** A file of a viewer that goes on at pdfcat's own address: not saved yet, and where it was being read */
export type Moved = { unsaved?: boolean; place?: { page: number; down: number }; /** how many come together */ of?: number }
export const PIECE = 3 * 2 ** 20 // (bytes; a multiple of three, so the pieces' base64 needs no padding in between)
/** What a file at an address is called */
export function nameOf(url: string) {
  let name = ''
  try {
    name = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '')
  } catch { /* not an address, or oddly written */ }
  return /\.pdf$/i.test(name) ? name : `${name || 'document'}.pdf`
}
