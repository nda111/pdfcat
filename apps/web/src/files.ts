// Files from outside: chosen or dragged in, with where they are on disk if the browser tells (so saving can start there)
import { t } from './i18n'
import type { FileHandle } from './pdf/source'
import { FRAMED } from './windows'

/** What's dragged over the page: files that can be opened, others, or what may be a folder (which is told only once dropped) */
export type Dragged = 'usable' | 'other' | 'folder'

export type Opened = { file: File; handle?: FileHandle }

const IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif']
export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
export const isImage = (file: File) => IMAGES.includes(file.type)
/** Pages of writing, which are laid out and made into a PDF (see sheets.ts) */
export const isWriting = (file: File) => /\.(md|markdown|html?|docx|pptx|xlsx)$/i.test(file.name) || file.type === 'text/markdown' || file.type === 'text/html'
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', POWERPOINT = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const isOpenable = (type: string) => ['application/pdf', 'text/markdown', 'text/html', WORD, POWERPOINT, EXCEL, ...IMAGES].includes(type)

type Kind = { name: () => string; accept: Record<string, string[]> }
const KINDS = {
  pdf: { name: () => 'PDF', accept: { 'application/pdf': ['.pdf'] } },
  word: { name: () => 'Word', accept: { [WORD]: ['.docx'] } },
  powerpoint: { name: () => 'PowerPoint', accept: { [POWERPOINT]: ['.pptx'] } },
  excel: { name: () => 'Excel', accept: { [EXCEL]: ['.xlsx'] } },
  images: { name: () => t('fromImages'), accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'] } },
  markdown: { name: () => 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } },
  html: { name: () => 'HTML', accept: { 'text/html': ['.html', '.htm'] } },
} satisfies Record<string, Kind>
// What's asked for: to be opened, or made into a PDF. All of it to begin with, or one kind alone.
const ASKED = { any: Object.values(KINDS), make: Object.values(KINDS).slice(1), images: [KINDS.images], pdf: [KINDS.pdf] }
const typesOf = (kinds: Kind[]) => [...(kinds.length > 1 ? [{ description: t('allFormats'), accept: Object.assign({}, ...kinds.map((k) => k.accept)) as Kind['accept'] }] : []), ...kinds.map((k) => ({ description: k.name(), accept: k.accept }))]

type Picker = { showOpenFilePicker?: (o: object) => Promise<FileHandle[]> }

/** Asks for files; none if the user changed their mind. `input` is for browsers that can't ask by themselves. */
export async function chooseFiles(what: keyof typeof ASKED, input: HTMLInputElement): Promise<Opened[]> {
  const { showOpenFilePicker } = (FRAMED ? {} : window) as Picker
  if (!showOpenFilePicker) {
    input.accept = ASKED[what].flatMap((k: Kind) => Object.values(k.accept).flat()).join()
    input.click() // (its change event brings them)
    return []
  }
  try {
    const handles = await showOpenFilePicker.call(window, { id: 'pdfcat', multiple: true, types: typesOf(ASKED[what]) })
    return await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })))
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return []
    throw e
  }
}

/** One file that isn't to be opened, but used for something. The dialog says which kinds it may be; `input` is for browsers that can't ask by themselves (its change event brings it). */
export async function chooseOne(what: 'certificate', input: HTMLInputElement): Promise<File | null> {
  const { showOpenFilePicker } = (FRAMED ? {} : window) as Picker, kind: Kind = { certificate: { name: () => t('certificateFiles'), accept: { 'application/x-pkcs12': ['.p12', '.pfx'] } } }[what]
  if (!showOpenFilePicker) {
    input.accept = Object.values(kind.accept).flat().join()
    input.click()
    return null
  }
  try {
    const [handle] = await showOpenFilePicker.call(window, { id: `pdfcat-${what}`, types: [{ description: kind.name(), accept: kind.accept }], excludeAcceptAllOption: true })
    return (await handle?.getFile()) ?? null
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

/** The files in a drop, and whether there were folders among them */
export async function dropped(data: DataTransfer): Promise<{ files: Opened[]; folders: boolean }> {
  type Item = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }
  // (all asked for at once: the drop's data is gone a moment later)
  const items = [...data.items].filter((i) => i.kind === 'file').map((item: Item) => ({ file: item.getAsFile(), handle: item.getAsFileSystemHandle?.().catch(() => null) }))
  const entries = [...data.items].filter((i) => i.kind === 'file').map((i) => !!i.webkitGetAsEntry()?.isDirectory)
  let folders = false
  const files = await Promise.all(items.map(async ({ file, handle }, i) => {
    const there = await handle
    if (there?.kind === 'directory' || entries[i]) {
      folders = true
      return []
    }
    return file ? [{ file, handle: (there as FileHandle | null | undefined) ?? undefined }] : []
  }))
  return { files: files.flat(), folders }
}
