import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Builds the Content-Security-Policy and injects it into index.html.
 * The allow-list is deliberately tiny: our own origin and this project's
 * Supabase host. Type is self-hosted, and Google sign-in is a redirect, not a
 * request, so nothing else needs to be reached.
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
    // Inline styles are needed: CSS custom properties, bar widths and chart
    // sizes are set per element as style attributes.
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

/**
 * Writes version.json, which the running app polls so it can offer "Reload".
 * The same id is built into the bundle (__ANCHOR_BUILD__), so an app opened
 * offline still knows which build it is, and the first reading after it is
 * back online can already be news. Emitted as an asset, so it lands in
 * whatever --outDir says.
 */
function versionPlugin(build: string): Plugin {
  return {
    name: 'anchor-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ build, at: new Date().toISOString() }),
      })
    },
  }
}

/**
 * The same page under a second name, /connect: where Supabase sends someone
 * whose AI app is asking to be let in. GitHub Pages serves files, not routes,
 * so the address has to be a file.
 */
function connectPagePlugin(): Plugin {
  return {
    name: 'anchor-connect-page',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const page = bundle['index.html']
        if (page?.type !== 'asset') return this.error('index.html was not built, so connect.html cannot be.')
        this.emitFile({ type: 'asset', fileName: 'connect.html', source: page.source })
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  // From the .env files, not process.env: Vite does not put them there, and
  // reading the wrong one silently widened the policy to the Supabase
  // wildcard instead of this project's own host.
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const supabaseUrl = env.VITE_SUPABASE_URL ?? ''
  const build = Date.now().toString(36)
  return {
    base: './',
    define: { __ANCHOR_BUILD__: JSON.stringify(build) },
    plugins: [react(), cspPlugin(supabaseUrl), versionPlugin(build), connectPagePlugin()],
    build: {
      target: 'es2022',
      sourcemap: mode !== 'production',
    },
  }
})
