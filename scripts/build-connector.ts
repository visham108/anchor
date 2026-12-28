import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Makes supabase/functions/mcp/anchor.js, the connector as one file: the
 * app's own counting rules and the protocol kit together, so that what an AI
 * is told and what the app shows come from the same code.
 *
 *   npm run connector            writes the file
 *   npm run connector -- --check fails if the file is out of date
 */
const at = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const env = Object.fromEntries(
  readFileSync(at('.env.production'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => {
    const i = l.indexOf('=')
    return [l.slice(0, i), l.slice(i + 1).trim()]
  }),
)

const { outputFiles } = await build({
  entryPoints: [at('src/connector/deno.ts')],
  bundle: true, write: false, minify: true, format: 'esm', target: 'es2022', platform: 'neutral',
  mainFields: ['module', 'main'], conditions: ['deno', 'worker', 'import'], external: ['node:*'],
  // The schema library brings its messages in fifty languages; one is used.
  plugins: [{
    name: 'english-only',
    setup: (b) => b.onLoad({ filter: /zod\/v4\/locales\/index\.js$/ }, () => ({ contents: 'export { default as en } from "./en.js"', loader: 'js', resolveDir: at('node_modules/zod/v4/locales') })),
  }],
  charset: 'utf8', legalComments: 'none', absWorkingDir: at('.'),
  define: { ANCHOR_URL: JSON.stringify(env.VITE_SUPABASE_URL), ANCHOR_KEY: JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY) },
  banner: { js: '// Made by scripts/build-connector.ts from src/connector. Do not edit.' },
})
const made = outputFiles[0]!.text
const file = at('supabase/functions/mcp/anchor.js')
if (process.argv.includes('--check')) {
  let held = ''
  try {
    held = readFileSync(file, 'utf8')
  } catch { /* not made yet */ }
  if (held !== made) {
    console.error('supabase/functions/mcp/anchor.js is out of date. Run: npm run connector')
    process.exit(1)
  }
  console.log('The connector file is up to date.')
} else {
  writeFileSync(file, made)
  console.log(`Wrote ${file} (${Math.round(made.length / 1024)} KB)`)
}
