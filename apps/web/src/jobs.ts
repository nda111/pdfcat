// What's going on in the background: files being opened, text being read. Shown by Jobs.tsx.
import type { TextKey } from './i18n'

export type JobKind = 'open' | 'ocr' | 'make' | 'export' | 'references' | 'pipeline' | 'fix'
export const JOB_NAMES: Record<JobKind, TextKey> = { open: 'jobOpen', ocr: 'jobOcr', make: 'jobMake', export: 'jobExport', references: 'jobReferences', pipeline: 'pipeline', fix: 'jobScan' }
export type Job = { id: string; kind: JobKind; name: string; /** 0 to 1 */ progress: number; cancel: () => void }

let jobs: Job[] = []
const listeners = new Set<() => void>()
function set(next: Job[]) {
  jobs = next
  listeners.forEach((tell) => tell())
}
export const jobStore = {
  get: () => jobs,
  subscribe(tell: () => void) {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  },
}

/** Does something in the background, seen while it lasts. Rejects with the signal's reason if it's called off there. */
export async function job<T>(kind: JobKind, name: string, work: (progress: (done: number) => void, signal: AbortSignal) => Promise<T>): Promise<T> {
  const id = crypto.randomUUID(), stop = new AbortController()
  set([...jobs, { id, kind, name, progress: 0, cancel: () => stop.abort() }])
  try {
    const off = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason)))
    // (gone at once, whatever it's waiting for)
    return await Promise.race([off, work((progress) => set(jobs.map((j) => (j.id === id ? { ...j, progress } : j))), stop.signal)])
  } finally {
    set(jobs.filter((j) => j.id !== id))
  }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

// Reading text takes all a processor has: one at a time
let reading: Promise<unknown> = Promise.resolve()
export function inTurn<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  const mine = reading.then(() => { signal.throwIfAborted(); return work() })
  reading = mine.catch(() => {})
  return mine
}
