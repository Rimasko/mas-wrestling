import { defineConfig, devices } from '@playwright/test'

// В средах без установленных браузеров путь к Chromium можно передать через CHROMIUM_PATH.
const executablePath = process.env.CHROMIUM_PATH

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://localhost:5199', viewport: { width: 844, height: 390 }, hasTouch: true },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: { executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    },
    { name: 'webkit', use: { ...devices['iPhone 15 landscape'] } },
  ],
  webServer: { command: 'pnpm vite --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
})
