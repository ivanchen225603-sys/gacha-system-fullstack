/** Record only the local seeded demo. No DB reset, no API stubs, no credentials in video. */
import { mkdir, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'

const base = process.env.E2E_ADMIN_BASE ?? 'http://127.0.0.1:5174'
const api = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3000'
for (const url of [base, api]) {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Recording is restricted to local isolated demo services')
  }
}
const out = resolve(process.env.ADMIN_DEMO_ARTIFACTS ?? 'test-results/admin-demo')
await mkdir(out, { recursive: true })
const response = await fetch(`${api}/admin/v1/auth/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'admin123' }),
})
const result = await response.json()
if (!response.ok || result.code !== 0) throw new Error('Local demo admin login failed')
const session = { accessToken: result.data.accessToken, expiresAt: Date.now() + result.data.expiresIn * 1000, username: 'admin' }
const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : {})
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } } })
  await context.addInitScript(({ value, origin }) => {
    if (location.origin === origin) sessionStorage.setItem('gacha-admin-session', JSON.stringify(value))
  }, { value: session, origin: new URL(base).origin })
  const page = await context.newPage()
  const video = page.video()
  for (const [route, title] of [['pools', '卡池配置'], ['simulate', '规则实验室'], ['draws', '抽卡流水'], ['audit', '操作审计']]) {
    await page.goto(`${base}/#/${route}`)
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    await page.waitForTimeout(1000)
    if (route === 'simulate') {
      await page.getByTestId('simulation-run').click()
      await page.getByTestId('simulation-result').waitFor()
    }
    await page.screenshot({ path: resolve(out, `admin-${route}-desktop.png`), fullPage: true })
    await page.waitForTimeout(2000)
  }
  await context.close()
  if (video) await rename(await video.path(), resolve(out, 'admin-demo.webm'))
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await mobile.addInitScript(({ value, origin }) => {
    if (location.origin === origin) sessionStorage.setItem('gacha-admin-session', JSON.stringify(value))
  }, { value: session, origin: new URL(base).origin })
  const mobilePage = await mobile.newPage()
  await mobilePage.goto(`${base}/#/pools`)
  await mobilePage.getByRole('heading', { name: '卡池配置', exact: true }).waitFor()
  await mobilePage.waitForTimeout(1000)
  await mobilePage.screenshot({ path: resolve(out, 'admin-pools-mobile.png'), fullPage: true })
  await mobile.close()
  console.info(`Demo artifacts saved to ${out}`)
} finally {
  await browser.close()
}
