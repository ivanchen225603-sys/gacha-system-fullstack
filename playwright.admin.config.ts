import { defineConfig } from '@playwright/test'

/** 真 API 后台验收，独立于用户端 84 项；不负责启动或重置数据库。 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'admin-interaction.spec.ts',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results/admin',
  use: {
    actionTimeout: 15_000,
    baseURL: process.env.E2E_ADMIN_BASE ?? 'http://127.0.0.1:5174',
    launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {},
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'admin-desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'admin-mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
})
