import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const channel = process.env.FREECELL_BROWSER_CHANNEL

export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  use: {
    baseURL,
    browserName: 'chromium',
    ...(channel ? { channel } : {}),
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
      grepInvert: /@touch/,
    },
    {
      name: 'chromium-touch',
      use: { ...devices['Pixel 5'], viewport: { width: 320, height: 720 } },
      grep: /@touch/,
    },
  ],
  webServer: {
    command: 'node tests/serve.mjs',
    url: `${baseURL}/ps-web-games/freecell/`,
    reuseExistingServer: !process.env.CI,
  },
})
