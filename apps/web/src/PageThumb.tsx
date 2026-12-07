import { cn } from 'cn'
import { memo } from 'react'
import type { Page } from './documents'
import { PageView } from './PageView'
import type { Source } from './pdf/source'

/** What's below the page in its cell, and around it (px): the cell is `size` wide and this much taller */
export const LABEL = 24
const PADDING = 12

type Props = { page: Page; /** its place in the document now, from 1 */ number: number; source: Source; size: number; selected: boolean; /** a menu is open for it */ pointed: boolean; /** it doesn't lift under the pointer (something stands close beside it) */ still: boolean }

/** A page in the workspace. (memo: scrolling brings in others, not this one again. The cell it's in is GlideList's; `group` there tells of the pointer.) */
export const PageThumb = memo(function PageThumb({ page, number, source, size, selected, pointed, still }: Props) {
  const { width, height } = source.sizes[page.index]!
  const longer = Math.max(width, height)
  return (
    <div
      className={cn('ease-out-soft group-focus-visible:ring-ring flex size-full flex-col gap-2 rounded-lg transition-colors duration-300 group-hover:duration-100 group-focus-visible:ring-2', selected ? 'bg-selected' : pointed ? 'bg-accent inset-ring-2 inset-ring-primary/50' : 'group-hover:bg-accent')}
      style={{ padding: PADDING }}
    >
      {/* a square, so a page turned on its side fits as it did; the lift is here, as the sheet itself turns */}
      <div className={cn('ease-out-soft grid aspect-square w-full place-items-center transition-transform duration-300', selected ? 'scale-95' : !still && 'group-hover:scale-[1.03]')}>
        <PageView
          page={page} source={source} width={((size - 2 * PADDING) * width) / longer}
          // (in parts of the cell, which grows and shrinks gliding)
          style={{ width: `${(width / longer) * 100}%`, height: `${(height / longer) * 100}%` }}
          className={cn('ease-out-soft transition-shadow duration-300 group-hover:shadow-lg', selected && 'ring-primary ring-[3px]')}
        />
      </div>
      <span className={cn('text-center text-xs leading-4 tabular-nums transition-colors duration-300', selected ? 'text-primary font-semibold' : 'text-muted-foreground')}>{number}</span>
    </div>
  )
})
