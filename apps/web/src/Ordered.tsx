// A short list put in order by hand (the documents to merge, the images to make a PDF of), as every list is (corecat's useList:
// 52_v2_lists_rule.md): a click, Ctrl and Shift pick, a box on its empty space too; what's picked is dragged (the rows themselves,
// see-through, the others making room) or moved by Alt+↑↓; Escape while dragging puts them back. In place of corecat's SortableList.
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { createDrag } from '@corecat/ui/lib/drag'
import { useList } from '@corecat/ui/lib/list'
import { createSelection } from '@corecat/ui/lib/selection'
import { useEffect, useId, useMemo, type ReactNode } from 'react'

type Props<T> = {
  items: readonly T[]
  keyOf: (item: T) => string
  onChange: (items: T[]) => void
  /** what the list is, for a screen reader */
  label: string
  /** what in a row is a control of its own (a press there is its, not the row's) */
  controls?: string
  className?: string
  children: (item: T) => ReactNode
}

export function Ordered<T>({ items, keyOf, onChange, label, controls = 'button, a[href], input, [role=checkbox]', className, children }: Props<T>) {
  const id = useId(), pick = useMemo(() => createSelection(`ordered${id}`), [id]), drag = useMemo(() => createDrag<{ keys: string[] }>(), [])
  useEffect(() => () => pick.clear(), [pick])
  const keys = items.map(keyOf)
  const list = useList({
    drag, pick, id, keys, controls, payload: (moved) => ({ keys: moved }),
    onMove: ({ keys: moved }, to) => {
      const rest = items.filter((i) => !moved.includes(keyOf(i)))
      onChange(rest.toSpliced(to.index, 0, ...moved.map((k) => items.find((i) => keyOf(i) === k)!)))
    },
  })
  return (
    <ScrollArea slim className={className}>
      <div {...list.props} aria-label={label} className="flex flex-col gap-1 p-0.5 outline-none">
        {items.map((item) => (
          <div key={keyOf(item)} {...list.item(keyOf(item))} className="bg-card flex min-w-0 cursor-default items-center gap-2 rounded-md border px-2.5 py-1 text-sm select-none">
            {children(item)}
          </div>
        ))}
      </div>
    </ScrollArea>
  )
}
