import { Button } from '@corecat/ui/components/button'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { ChevronUp, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState, useSyncExternalStore } from 'react'
import { t } from './i18n'
import { JOB_NAMES, jobStore, type Job } from './jobs'

const ROW = 36, MOST = 5

/** What's going on in the background: the first, and with more than one a list of all that opens upwards */
export function Jobs() {
  const jobs = useSyncExternalStore(jobStore.subscribe, jobStore.get)
  const [open, setOpen] = useState(false)
  const several = jobs.length > 1
  if (!several && open) setOpen(false)
  return (
    <AnimatePresence initial={false}>
      {jobs[0] && (
        <motion.section
          key="jobs" aria-label={t('jobs')} data-jobs initial={{ height: 0, opacity: 0 }} animate={{ height: ROW, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base}
          className="bg-card relative z-20 w-full shrink-0 border-t"
        >
          <AnimatePresence>
            {open && (
              <motion.div
                key="all" initial={{ height: 0, opacity: 0 }} animate={{ height: Math.min(MOST, jobs.length) * ROW, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base}
                className="bg-card absolute inset-x-0 bottom-full flex flex-col overflow-hidden border-t shadow-[0_-8px_20px_rgb(0_0_0/.08)]"
              >
                <ScrollArea className="flex-1"><ul>{jobs.map((job) => <li key={job.id}><Row job={job} /></li>)}</ul></ScrollArea>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex items-center overflow-hidden" style={{ height: ROW }}>
            {open ? <span className="text-muted-foreground flex-1 px-4 text-xs">{t('jobCount', { n: String(jobs.length) })}</span> : <Row job={jobs[0]} />}
            {several && (
              <Button variant="ghost" size="xs" aria-expanded={open} aria-label={t(open ? 'collapse' : 'expand')} className="text-muted-foreground mr-2 tabular-nums" onClick={() => setOpen(!open)}>
                {!open && `+${jobs.length - 1}`} <ChevronUp className={cn('ease-out-soft transition-transform duration-200', open && 'rotate-180')} />
              </Button>
            )}
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}

function Row({ job: { kind, name, progress, cancel } }: { job: Job }) {
  const percent = Math.round(progress * 100)
  return (
    <div data-job={kind} className="flex min-w-0 flex-1 items-center gap-3 px-4 text-xs" style={{ height: ROW }}>
      <span className="bg-selected text-primary w-14 shrink-0 rounded-full py-0.5 text-center text-[11px] font-medium">{t(JOB_NAMES[kind])}</span>
      <span className="max-w-[40%] shrink-0 truncate">{name}</span>
      <div role="progressbar" aria-label={name} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="bg-secondary h-1.5 min-w-10 flex-1 overflow-hidden rounded-full">
        <motion.div className="bg-primary h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${percent}%` }} transition={transitions.base} />
      </div>
      <span className="text-muted-foreground w-8 shrink-0 text-right tabular-nums">{percent}%</span>
      <Button variant="ghost" size="icon-xs" aria-label={t('jobCancel', { name })} title={t('cancel')} className="text-muted-foreground hover:bg-primary/15 hover:text-primary" onClick={cancel}><X /></Button>
    </div>
  )
}
