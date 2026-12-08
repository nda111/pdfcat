import { cn } from 'cn'
import { Award, CircleHelp, SearchX, ShieldX, TriangleAlert } from 'lucide-react'
import type { ComponentType } from 'react'
import { t } from '../i18n'
import type { Verdict } from './check'

/** How each looks: confirmed, it's a medal */
export const LOOKS: Record<Verdict, { icon: ComponentType<{ className?: string }>; ink: string; soft: string }> = {
  retracted: { icon: ShieldX, ink: 'text-[light-dark(#b42318,#ff8a7d)]', soft: 'bg-[light-dark(#b42318,#ff8a7d)]/12' }, differs: { icon: TriangleAlert, ink: 'text-[light-dark(#a35405,#f5b458)]', soft: 'bg-[light-dark(#a35405,#f5b458)]/12' },
  missing: { icon: SearchX, ink: 'text-[light-dark(#6941c6,#bda4f5)]', soft: 'bg-[light-dark(#6941c6,#bda4f5)]/12' }, unsure: { icon: CircleHelp, ink: 'text-muted-foreground', soft: 'bg-muted-foreground/12' },
  confirmed: { icon: Award, ink: 'text-[light-dark(#1e7b45,#6fce95)]', soft: 'bg-[light-dark(#1e7b45,#6fce95)]/12' },
}
export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  const { icon: Icon, ink, soft } = LOOKS[verdict]
  return <span data-verdict={verdict} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', ink, soft, className)}><Icon className="size-3.5" /> {t(`ref_${verdict}`)}</span>
}
