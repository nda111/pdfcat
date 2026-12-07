import { Toaster as Sonner } from 'sonner'

/** Short messages at the bottom: put one in the app, then call toast() from 'sonner' anywhere. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-center"
      style={{
        '--normal-bg': 'var(--popover)', '--normal-text': 'var(--popover-foreground)',
        '--normal-border': 'var(--border)', '--border-radius': 'var(--radius)',
      } as React.CSSProperties}
    />
  )
}
