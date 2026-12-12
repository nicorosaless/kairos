import { defineConfig } from '@playwright/test'
const origin = 'http://127.0.0.1:18766'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 45000,
  expect: { timeout: 12000 },
  use: {
    baseURL: origin,
    viewport: { width: 1440, height: 940 },
    launchOptions: { executablePath: process.env.KAIROS_CHROMIUM },
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'cd ../.. && KAIROS_DB=sqlite:// .venv/bin/python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 18766',
    url: origin + '/api/state',
    timeout: 30000,
  },
})
