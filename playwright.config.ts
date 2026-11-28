import { defineConfig, devices } from '@playwright/test'

const external = process.env.JAMAA_E2E_URL
export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: external || 'http://localhost:5173', trace: 'retain-on-failure' },
  webServer: external ? undefined : {
    command: process.env.CI ? 'npm run preview -- --host 127.0.0.1 --port 5173' : 'npm run dev -- --host 127.0.0.1',
    url: 'http://localhost:5173', reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
})
