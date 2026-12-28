import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Boot } from './Boot'
import { SessionProvider } from './state/session'
import { registerWorker } from './lib/updates'
import { takeConnectRequest } from './lib/connect'
import './styles.css'

const host = document.getElementById('root')
if (!host) throw new Error('Anchor could not find its mount point.')

/**
 * Anchor refuses to run inside someone else's frame. GitHub Pages cannot send
 * response headers, and a browser ignores `frame-ancestors` in a meta tag, so
 * this is the clickjacking defence that actually holds. It does not touch the
 * parent page: it simply declines to draw the interface.
 */
if (window.self !== window.top) {
  host.innerHTML = ''
  const note = document.createElement('p')
  note.style.cssText = 'font:16px/1.6 system-ui;padding:24px;max-width:40em'
  note.textContent = 'Anchor does not run inside another page. Open it directly.'
  host.append(note)
  throw new Error('Anchor will not render in a frame.')
}

takeConnectRequest()
registerWorker()

createRoot(host).render(
  <StrictMode>
    <SessionProvider>
      <Boot />
    </SessionProvider>
  </StrictMode>,
)
