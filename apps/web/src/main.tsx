import { setApp } from '@corecat/ui/lib/app'
import { setMotion, transitions, useReducedMotion } from '@corecat/ui/motion'
import { MotionConfig } from 'motion/react'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import icon from '../../assets/icons/cat-32.svg'
import { App } from './App'
import { NO_EXTENSIONS, useCompact } from './compact'
import './app.css'
import './install' // (the browser may say at once that it can be)

// (corecat's: the side panels' widths kept under pdfcat:side:*; motion as the system asks, as pdfcat 1.x had it)
setApp('pdfcat')
setMotion('system')
document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = icon
// (a phone or a tablet: see hover in @corecat/ui/styles.css, and what's always shown there instead, in app.css)
if (NO_EXTENSIONS) document.documentElement.dataset.touch = ''
// Two fingers never zoom the browser's page, wherever they are (pdfcat zooms its own pages: see wheel-zoom.ts); nor does Safari's gesture
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault() }, { passive: false })
document.addEventListener('gesturestart', (e) => e.preventDefault())

/** On a small screen, things only fade: what would slide or grow there (the page view coming and going, all its pages laid out again) would stutter */
function Motion({ children }: { children: ReactNode }) {
  const compact = useCompact(), asked = useReducedMotion()
  return <MotionConfig reducedMotion={compact ? 'always' : asked} transition={transitions.base}>{children}</MotionConfig>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Motion>
      <App />
    </Motion>
  </StrictMode>,
)

// (the published one works without a network once it has been here: see offline.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => void navigator.serviceWorker.register('./offline.js').catch(console.error))
