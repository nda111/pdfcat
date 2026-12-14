import { cn } from 'cn'
import { memo } from 'react'
import { sizeOf } from './crop'
import type { Page } from './documents'
import { PageView } from './PageView'
import type { Source } from './pdf/source'

/** What's below the page in its cell, and around it (px): the cell is `size` wide and this much taller */
export const LABEL = 24
const PADDING = 12

type Props = { page: Page; /** its place in the document now, from 1 */ number: number; /** the number written on it, and the last one's */ n?: number; of?: number; source: Source; size: number; selected: boolean; /** a menu is open for it */ pointed: boolean }

/** A page in the workspace. (memo: scrolling brings in others, not this one again. The cell it's in is GlideList's; `group` there tells of the pointer.) */
export const PageThumb = memo(function PageThumb({ page, number, n, of, source, size, selected, pointed }: Props) {
  const { width, height } = sizeOf(page, source)
  const longer = Math.max(width, height)
  // (selected, it shows so quickly but not at once, as it's pressed (a fifth of a second: a tenth was too quick to see, the user said); let go
  // of, it fades more slowly. The pointer's over it as it's pressed: the quicker hover doesn't hurry the selection)
  return (
    <div
      className={cn('ease-out-soft flex size-full flex-col gap-2 rounded-lg transition-colors', selected ? 'bg-selected duration-200' : cn('duration-300 group-hover:duration-100', pointed ? 'bg-accent inset-ring-2 inset-ring-primary/50' : 'group-hover:bg-accent group-focus-visible:bg-accent'))}
      style={{ padding: PADDING }}
    >
      {/* a square, so a page turned on its side fits as it did; the lift is here, as the sheet itself turns */}
      <div className={cn('ease-out-soft grid aspect-square w-full place-items-center transition-transform', selected ? 'scale-95 duration-200' : 'duration-300 group-hover:scale-[1.03]')}>
        <PageView
          page={page} source={source} counted={n === undefined ? undefined : { n, of: of! }} width={((size - 2 * PADDING) * width) / longer}
          // (in parts of the cell, which grows and shrinks gliding)
          style={{ width: `${(width / longer) * 100}%`, height: `${(height / longer) * 100}%` }}
          sizeFor={(crop) => {
            const { width: w, height: h } = sizeOf({ ...page, crop }, source), most = Math.max(w, h)
            return { width: `${(w / most) * 100}%`, height: `${(h / most) * 100}%` }
          }}
          className={cn('ease-out-soft transition-shadow group-hover:shadow-lg', selected ? 'ring-primary ring-[3px] duration-200' : 'duration-300')}
        />
      </div>
      <span data-caption className={cn('text-center text-xs leading-4 tabular-nums transition-colors', selected ? 'text-primary font-semibold duration-200' : 'text-muted-foreground duration-300')}>{number}</span>
    </div>
  )
})
