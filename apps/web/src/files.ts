// Files from outside: chosen or dragged in, with where they are on disk if the browser tells (so saving can start there)
import type { FileHandle } from './pdf/source'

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

const ACCEPT = {
  any: {
    description: 'PDF, images, Word, PowerPoint, Excel, Markdown, HTML',
    accept: { 'application/pdf': ['.pdf'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'], 'text/markdown': ['.md', '.markdown'], 'text/html': ['.html', '.htm'], [WORD]: ['.docx'], [POWERPOINT]: ['.pptx'], [EXCEL]: ['.xlsx'] },
  },
  word: { description: 'Word', accept: { [WORD]: ['.docx'] } },
  powerpoint: { description: 'PowerPoint', accept: { [POWERPOINT]: ['.pptx'] } },
  excel: { description: 'Excel', accept: { [EXCEL]: ['.xlsx'] } },
  markdown: { description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } },
  html: { description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } },
  images: { description: 'Images', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'] } },
}

type Picker = { showOpenFilePicker?: (o: object) => Promise<FileHandle[]> }

/** Asks for files; none if the user changed their mind. `input` is for browsers that can't ask by themselves. */
export async function chooseFiles(what: keyof typeof ACCEPT, input: HTMLInputElement): Promise<Opened[]> {
  const { showOpenFilePicker } = window as Picker
  if (!showOpenFilePicker) {
    input.accept = Object.values(ACCEPT[what].accept).flat().join()
    input.click() // (its change event brings them)
    return []
  }
  try {
    const handles = await showOpenFilePicker.call(window, { id: 'pdfcat', multiple: true, types: [ACCEPT[what]] })
    return await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })))
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return []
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
