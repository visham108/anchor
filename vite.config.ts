import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Builds the Content-Security-Policy and injects it into index.html.
 * The allow-list is deliberately tiny: our own origin, Supabase, Google
 * Fonts, and Google's OAuth endpoint. Nothing else can be reached.
 */
function cspPlugin(supabaseUrl: string): Plugin {
  let host = 'https://*.supabase.co'
  let wsHost = 'wss://*.supabase.co'
  try {
    if (supabaseUrl) {
      const u = new URL(supabaseUrl)
      host = u.origin
      wsHost = `wss://${u.host}`
    }
  } catch {
    /* fall back to the wildcard */
  }

  const csp = [
    `default-src 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    // frame-ancestors is deliberately absent: a browser ignores it in a meta
    // tag, and GitHub Pages cannot send response headers. main.tsx refuses to
    // mount inside a frame instead, which is the defence that actually works
    // here. Move it back into the policy if Anchor ever serves its own headers.
    `form-action 'self'`,
    // Inline styles are needed: CSS custom properties set per element and
    // framer-motion's animated transforms are written as style attributes.
    `style-src 'self' 'unsafe-inline'`,
    // Type is self-hosted, so no font CDN is reachable from this page at all.
    `font-src 'self'`,
    `script-src 'self'`,
    `img-src 'self' data: blob:`,
    `connect-src 'self' ${host} ${wsHost}`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
  ].join('; ')

  return {
    name: 'anchor-csp',
    transformIndexHtml(html) {
      return html.replace(
        '<!--CSP-->',
        `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
      )
    },
  }
}

/** Writes a build id the running app polls, so it can offer "Reload". */
function versionPlugin(): Plugin {
  return {
    name: 'anchor-version',
    apply: 'build',
    closeBundle() {
      const dir = resolve(process.cwd(), 'dist')
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        resolve(dir, 'version.json'),
        JSON.stringify({ build: Date.now().toString(36), at: new Date().toISOString() }),
      )
    },
  }
}

export default defineConfig(({ mode }) => {
  // From the .env files, not process.env: Vite does not put them there, and
  // reading the wrong one silently widened the policy to the Supabase
  // wildcard instead of this project's own host.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const supabaseUrl = env.VITE_SUPABASE_URL ?? ''
  return {
    base: './',
    plugins: [react(), cspPlugin(supabaseUrl), versionPlugin()],
    build: {
      target: 'es2022',
      sourcemap: mode !== 'production',
    },
  }
})
