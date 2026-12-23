// What can be done to pages and documents, once for all the places it's offered: the tools, the menu, the keyboard.
import type { MenuItem } from '@corecat/ui/components/action-menu'
import { isKey, type Key } from '@corecat/ui/lib/keys'
import { Images, BookCheck, Quote, BookOpenText, CheckCheck, Combine, Crop, DraftingCompass, FileDown, FileOutput, FileUp, GitCompareArrows, Globe, Hash, Highlighter, Image, Layers2, Minimize2, PencilRuler, Printer, RotateCcw, RotateCw, ScanEye, ScanLine, SpellCheck, Scissors, Share, ShieldCheck, Signature, Stamp, Trash2, Workflow, Wrench, ScrollText } from 'lucide-react'
import type { ComponentType } from 'react'
import { t, type TextKey } from './i18n'
import { AskIcon, BibcatIcon, OcrIcon } from './icons'

type Icon = ComponentType<{ className?: string }>
export type CommandId = 'images' | 'ask' | 'askPanel' | 'toView' | 'toEdit' | 'rotateLeft' | 'rotateRight' | 'tilt' | 'scan' | 'ocrReview' | 'crop' | 'markup' | 'watermark' | 'numbering' | 'extract' | 'split' | 'merge' | 'makePdf' | 'exportAs' | 'ocr' | 'sign' | 'protect' | 'compress' | 'flatten' | 'pipeline' | 'web' | 'references' | 'bibtex' | 'bibcat' | 'related' | 'hidden' | 'compare' | 'print' | 'copyImage' | 'saveAsFile' | 'selectAll' | 'remove'
type Command = {
  label: TextKey
  icon: Icon
  /** as shown, and as told from a key pressed */
  shortcut?: string
  key?: Key
}

export const COMMANDS: Record<CommandId, Command> = {
  toView: { label: 'toView', icon: BookOpenText },
  toEdit: { label: 'toEdit', icon: PencilRuler },
  rotateLeft: { label: 'rotateLeft', icon: RotateCcw, shortcut: '[', key: { key: '[' } },
  rotateRight: { label: 'rotateRight', icon: RotateCw, shortcut: ']', key: { key: ']' } },
  tilt: { label: 'tilt', icon: DraftingCompass, shortcut: 'T', key: { key: 't' } },
  scan: { label: 'scanFix', icon: ScanLine, shortcut: 'J', key: { key: 'j' } },
  ocrReview: { label: 'ocrReview', icon: SpellCheck, shortcut: 'Shift+O', key: { key: 'o', shift: true } },
  crop: { label: 'crop', icon: Crop, shortcut: 'C', key: { key: 'c' } },
  markup: { label: 'markup', icon: Highlighter, shortcut: 'H', key: { key: 'h' } },
  watermark: { label: 'watermark', icon: Stamp, shortcut: 'W', key: { key: 'w' } },
  numbering: { label: 'numbering', icon: Hash, shortcut: 'N', key: { key: 'n' } },
  extract: { label: 'extract', icon: FileOutput, shortcut: 'E', key: { key: 'e' } },
  split: { label: 'split', icon: Scissors, shortcut: 'S', key: { key: 's' } },
  merge: { label: 'merge', icon: Combine, shortcut: 'M', key: { key: 'm' } },
  makePdf: { label: 'makePdf', icon: FileUp, shortcut: 'I', key: { key: 'i' } },
  exportAs: { label: 'exportAs', icon: Share, shortcut: 'P', key: { key: 'p' } },
  ocr: { label: 'ocrPages', icon: OcrIcon, shortcut: 'O', key: { key: 'o' } },
  references: { label: 'references', icon: BookCheck, shortcut: 'R', key: { key: 'r' } },
  bibtex: { label: 'bibtex', icon: Quote, shortcut: 'Shift+R', key: { key: 'r', shift: true } },
  bibcat: { label: 'bibcatAdd', icon: BibcatIcon },
  related: { label: 'bibcatRelated', icon: BibcatIcon },
  hidden: { label: 'hidden', icon: ScanEye, shortcut: 'A', key: { key: 'a' } },
  images: { label: 'images', icon: Images, shortcut: 'X', key: { key: 'x' } },
  ask: { label: 'ask', icon: AskIcon },
  askPanel: { label: 'askPanel', icon: AskIcon },
  compare: { label: 'compare', icon: GitCompareArrows, shortcut: 'B', key: { key: 'b' } },
  sign: { label: 'sign', icon: Signature, shortcut: 'G', key: { key: 'g' } },
  protect: { label: 'protect', icon: ShieldCheck, shortcut: 'K', key: { key: 'k' } },
  compress: { label: 'compress', icon: Minimize2, shortcut: 'Z', key: { key: 'z' } },
  flatten: { label: 'flatten', icon: Layers2, shortcut: 'L', key: { key: 'l' } },
  web: { label: 'web', icon: Globe, shortcut: 'U', key: { key: 'u' } },
  pipeline: { label: 'pipeline', icon: Workflow, shortcut: 'Q', key: { key: 'q' } },
  print: { label: 'print', icon: Printer, shortcut: 'Ctrl+P', key: { key: 'p', ctrl: true } },
  copyImage: { label: 'copyImage', icon: Image, shortcut: 'Ctrl+C', key: { key: 'c', ctrl: true } },
  saveAsFile: { label: 'saveAsFile', icon: FileDown, shortcut: 'Ctrl+Shift+S', key: { key: 's', ctrl: true, shift: true } },
  selectAll: { label: 'selectAll', icon: CheckCheck, shortcut: 'Ctrl+A', key: { key: 'a', ctrl: true } },
  remove: { label: 'remove', icon: Trash2, shortcut: 'Delete', key: { key: 'delete' } },
}

/** Those there are now; one that can't be used (nothing selected, say) is left out */
export type Actions = Partial<Record<CommandId, () => void>>

export const commandFor = (e: KeyboardEvent) =>
  (Object.keys(COMMANDS) as CommandId[]).find((id) => COMMANDS[id].key && isKey(e, COMMANDS[id].key))
/** What's offered to who reads a document */
export const FOR_READING: ReadonlySet<CommandId> = new Set(['toEdit', 'markup', 'sign', 'ocr', 'ocrReview', 'scan', 'tilt', 'references', 'bibtex', 'bibcat', 'related', 'hidden', 'images', 'ask', 'askPanel', 'compare', 'print', 'copyImage', 'saveAsFile'])

/** Commands as items of a menu; those in `hide` aren't there at all when they can't be used */
export const commandItems = (ids: CommandId[], actions: Actions, hide: CommandId[] = []): MenuItem[] => ids
  .filter((id) => actions[id] || !hide.includes(id))
  .map((id) => ({ ...COMMANDS[id], label: t(COMMANDS[id].label), destructive: id === 'remove', run: actions[id] }))

// The menus (csw-studio task 07, pdfcat task 100): at most about 10 rows in 4 groups, the rest in submenus one level deep. A row
// that can't be used here isn't shown; a submenu with one row left is that row; with none, it's not there.
/** A submenu */
export const sub = (label: TextKey, icon: Icon, items: MenuItem[]): MenuItem => ({ label: t(label), icon, items })
/** What's shown of the menu: the rows that can be used */
export const usable = (groups: MenuItem[][]): MenuItem[][] => groups
  .map((g) => g.flatMap((i): MenuItem[] => {
    if (!i.items) return i.run ? [i] : []
    const left = i.items.filter((x) => x.run)
    return left.length > 1 ? [{ ...i, items: left }] : left
  }))
  .filter((g) => g.length)
/** Every row, those in submenus too: for their keys, pressed without the menu */
export const everyRow = (groups: MenuItem[][]): MenuItem[] => groups.flat().flatMap((i) => i.items ?? [i])

/** Commands' rows, those that can be used */
const rows = (ids: CommandId[], actions: Actions) => commandItems(ids, actions, ids)
/** Paper ▸: what's in the paper (its references, checked) and itself (to cite, in bibcat) */
export const paperMenu = (actions: Actions) => sub('menuPaper', ScrollText, rows(['references', 'bibtex', 'bibcat', 'related'], actions))
/** More tools ▸: the page tools used less often (all also in the tool panel) */
export const moreTools = (ids: CommandId[], actions: Actions) => sub('menuMoreTools', Wrench, rows(ids, actions))
/** The page grid's menu */
export const gridMenu = (actions: Actions): MenuItem[][] => [
  [...rows(['rotateRight', 'rotateLeft', 'markup', 'crop'], actions), paperMenu(actions), moreTools(['tilt', 'watermark', 'numbering', 'ocr', 'scan', 'images'], actions)],
  rows(['copyImage', 'saveAsFile', 'exportAs', 'extract'], actions),
  rows(['split', 'selectAll'], actions),
  rows(['remove'], actions),
]
