import { cn } from 'cn'
import type { LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useId } from 'react'
import { transitions } from '../motion'

type Props<T extends string> = { label: string; value: T; options: { value: T; label: string; icon: LucideIcon }[]; className?: string; style?: React.CSSProperties; onChange: (value: T) => void }

/** One of a few, as icons side by side in a pill; what each is, its tooltip says */
export function Segmented<T extends string>({ label, value, options, className, style, onChange }: Props<T>) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} style={style} className={cn('bg-secondary flex h-7 shrink-0 items-stretch rounded-full p-0.5', className)}>
      {options.map(({ value: each, label: text, icon: Icon }, i) => (
        <button
          key={each} type="button" role="radio" aria-checked={each === value} aria-label={text} title={text} tabIndex={each === value ? 0 : -1}
          onClick={() => onChange(each)}
          onKeyDown={(e) => {
            const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!way) return
            e.preventDefault()
            const next = (i + way + options.length) % options.length
            onChange(options[next]!.value)
            ;(e.currentTarget.parentElement!.children[next] as HTMLElement).focus()
          }}
          className={cn('focus-visible:ring-ring relative grid w-8 place-items-center rounded-full transition-colors duration-200 outline-none focus-visible:ring-2', each === value ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
        >
          {each === value && <motion.span layoutId={id} transition={transitions.move} className="bg-card absolute inset-0 shadow-sm" style={{ borderRadius: 999 }} />}
          <Icon className="relative size-3.5" />
        </button>
      ))}
    </div>
  )
}
