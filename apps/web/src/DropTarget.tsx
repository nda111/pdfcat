import { fade, pop } from '@corecat/ui/motion'
import { cn } from 'cn'
import { FileUp, FileX, FolderX } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { dropped, isOpenable, type Dragged, type Opened } from './files'
import { t } from './i18n'

/** Files dragged in from outside, anywhere on the page: what's over it now, if anything. `takes`: what can be dropped, if anything. */
export function useFileDrop(takes: 'any' | 'images' | 'pdf' | null, onDrop: (files: Opened[], folders: boolean) => void): Dragged | null {
  const [over, setOver] = useState<Dragged | null>(null)
  const latest = useRef({ takes, onDrop })
  useEffect(() => { latest.current = { takes, onDrop } })
  useEffect(() => {
    const listening = new AbortController(), on = { signal: listening.signal }
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    window.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      // (what they are is told, not their names: a folder is of no kind)
      const { takes } = latest.current
      if (!takes) {
        e.dataTransfer!.dropEffect = 'none'
        return
      }
      const types = [...e.dataTransfer!.items].map((i) => i.type)
      const fits = (type: string) => isOpenable(type) && (takes === 'any' || (takes === 'pdf' ? type === 'application/pdf' : type.startsWith('image/')))
      const what: Dragged = !types.length || types.some(fits) ? 'usable' : types.every((type) => !type) ? 'folder' : 'other'
      e.dataTransfer!.dropEffect = what === 'other' ? 'none' : 'copy'
      setOver(what)
    }, on)
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) setOver(null) }, on) // (out of the window)
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setOver(null)
      const { takes } = latest.current
      if (takes) void dropped(e.dataTransfer!).then(({ files, folders }) => latest.current.onDrop(files, folders))
    }, on)
    return () => listening.abort()
  }, [])
  return over
}

const SAYS = {
  usable: { icon: FileUp, title: 'dropHere', text: 'dropText' },
  other: { icon: FileX, title: 'dropNot', text: null },
  folder: { icon: FolderX, title: 'dropFolder', text: 'dropFolderText' },
} as const

/** Says what dropping what's over the page does */
export function DropTarget({ over }: { over: Dragged | null }) {
  const { icon: Icon, title, text } = SAYS[over ?? 'usable'], usable = over === 'usable'
  return (
    <AnimatePresence>
      {over && (
        <motion.div
          key="drop" data-drop-target variants={fade} initial="hidden" animate="shown" exit="gone"
          className="bg-background/45 pointer-events-none fixed inset-0 z-50 p-4"
        >
          <div className={cn('grid size-full place-items-center rounded-2xl border-2 border-dashed transition-colors duration-200', usable ? 'border-primary bg-primary/5' : 'border-input')}>
            <motion.div variants={pop} className="bg-card flex flex-col items-center gap-2 rounded-2xl px-10 py-8 text-center shadow-lg">
              <motion.span
                animate={usable ? { y: [0, -6, 0] } : { y: 0 }} transition={usable ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' } : undefined}
                className={cn('mb-2 grid size-16 place-items-center rounded-full', usable ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground')}
              >
                <Icon className="size-7" />
              </motion.span>
              <p className="text-lg font-semibold">{t(title)}</p>
              {text && <p className="text-muted-foreground">{t(text)}</p>}
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
