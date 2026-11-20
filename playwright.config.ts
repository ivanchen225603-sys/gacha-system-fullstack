import { defineConfig } from '@playwright/test'

/**
 * 用户端 H5 交互套件，对着已启动的 api-server（PG+Redis）和 vite dev。
 * 两个视口串行跑同一条账号，避免并行抽卡互相改余额。
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'h5-*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE ?? 'http://127.0.0.1:5173',
    launchOptions: process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {},
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile',
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
})
