import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests run against the production build, on this device only —
 * the same path a signed-out visitor takes, and the one that needs no network.
 */
const PORT = 4318

/**
 * The browser: whichever one is actually here. The development container has
 * one at a fixed path and no matching download; CI installs its own and has
 * nothing at that path. Naming a browser that does not exist fails every test
 * with the same unhelpful error, so the path is only used when it is real and
 * Playwright chooses for itself otherwise.
 */
const named = process.env.ANCHOR_CHROMIUM
const bundled = '/opt/pw-browsers/chromium'
const EXECUTABLE = named ?? (existsSync(bundled) ? bundled : undefined)

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    launchOptions: { executablePath: EXECUTABLE, args: ['--no-sandbox'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    /**
     * `--host 127.0.0.1` is not decoration. Vite preview listens on
     * `localhost` by default, and on a machine where that name resolves to
     * `::1` first it binds only the IPv6 loopback — so the probe below, which
     * must name an address rather than a name, waits out the full timeout
     * against a port nothing is listening on. Binding the same address the
     * tests dial removes the question.
     */
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
