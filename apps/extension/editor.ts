// Where the editor is: the published one, or for development this computer's (npm run dev:extension, build:local)
export const EDITOR_URL: string = import.meta.env.WXT_EDITOR_URL || (import.meta.env.DEV ? 'http://localhost:5173/' : 'https://pdfcat.ghyeok.com/')
/** (a match pattern has no port: any on this computer) */
export const EDITOR_MATCH = `${new URL(EDITOR_URL).protocol}//${new URL(EDITOR_URL).hostname}${new URL(EDITOR_URL).pathname}*`

/** Which of the two it's opened in: to be read, or changed */
export type Mode = 'view' | 'edit'
/** What goes wrong, said in the editor */
export type Trouble = 'failed' | 'notPdf' | 'fileAccess'
/** From the background to the editor's page, through its content script. A file comes in pieces (messages have a size limit). */
export type ToEditor =
  | { type: 'there?' }
  | { type: 'start'; id: string; name: string; mode: Mode }
  | { type: 'piece'; id: string; data: string }
  | { type: 'end'; id: string }
  | { type: 'trouble'; trouble: Trouble; name: string }
