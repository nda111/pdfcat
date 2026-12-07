import { useEffect, useState } from 'react'

/** A setting kept in this browser (a zoom, say) */
export function useKept<T extends string | number>(name: string, initial: T) {
  const key = `pdfcat:${name}`
  const [value, setValue] = useState<T>(() => {
    try {
      const kept = localStorage.getItem(key)
      return (typeof initial === 'number' ? Number(kept) || initial : kept || initial) as T
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, String(value))
    } catch { /* not allowed: it isn't kept */ }
  }, [key, value])
  return [value, setValue] as const
}
