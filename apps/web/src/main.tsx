import { transitions } from '@pdfcat/ui/motion'
import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import icon from '../../assets/icons/cat-32.svg'
import { App } from './App'
import './app.css'
import './install' // (the browser may say at once that it can be)

document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = icon

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user" transition={transitions.base}>
      <App />
    </MotionConfig>
  </StrictMode>,
)

// (the published one works without a network once it has been here: see offline.js)
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => void navigator.serviceWorker.register('./offline.js').catch(console.error))
