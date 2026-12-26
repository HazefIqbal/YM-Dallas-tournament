import { defineConfig } from '@playwright/test'

// Each test run has its own server and database, so runs with different E2E_SLOT values can go side by side.
const slot = Number(process.env.E2E_SLOT ?? 0)
const api = 54330 + slot
const web = 4174 + slot
// Served from a subfolder with no fallback page, exactly like GitHub Pages.
const site = `http://localhost:${web}/ym-dallas-tournament-hub/`
const dist = `node_modules/.e2e-dist-${slot}`
const env = { VITE_SUPABASE_URL: `http://localhost:${api}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'local', PORT: String(api) }

export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one in-memory database.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  outputDir: `test-results/${slot}`,
  use: {
    baseURL: site,
    actionTimeout: 8_000,
    // Uses installed Chrome on a laptop; CI installs Chromium.
    channel: process.env.CI ? undefined : 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: 'node tests/support/server.mjs', url: `http://localhost:${api}/health`, env, reuseExistingServer: false },
    { command: `${process.env.E2E_BUILT ? '' : `npx vite build --outDir ${dist} && `}node tests/support/pages-server.mjs ${dist} ${web}`, url: site, env, reuseExistingServer: false },
  ],
})
