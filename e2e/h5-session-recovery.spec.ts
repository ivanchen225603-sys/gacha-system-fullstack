import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page) {
  await page.getByText('填入体验号', { exact: true }).click()
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

const loginRoute = /\/pages\/login\/index\?returnTo=/

test('受保护页面统一进入登录页并记录原地址', async ({ page }) => {
  test.setTimeout(150_000)
  const paths = [
    'collection/index', 'collection/bag', 'collection/convert?cardId=c5_02',
    'mine/index', 'mine/settings', 'resource/wallet', 'resource/ledger', 'resource/tickets',
    'resource/tasks', 'resource/shop', 'resource/share?cardId=c5_02',
    'history/index', 'history/stats', 'history/batch?batchId=previous',
    'draw/result?batchId=previous&overview=1', 'draw/retry?requestId=existing&times=10',
    'compliance/compliance', 'compliance/realname',
  ]
  for (const path of paths) {
    await test.step(path, async () => {
      const target = '/pages/' + path
      await page.goto('/#' + target)
      await expect(page).toHaveURL(loginRoute)
      const value = new URLSearchParams(page.url().split('?')[1]).get('returnTo') ?? ''
      expect(value.startsWith('/') ? value : decodeURIComponent(value)).toBe(target)
      await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    })
  }
})

test('底部导航页重新登录后重新加载账号数据', async ({ page }) => {
  await page.goto('/#/pages/collection/bag')
  await expect(page).toHaveURL(loginRoute)
  const items = page.waitForResponse(r => r.url().includes('/api/v1/items/mine') && r.ok())
  await signIn(page)
  await items
  await expect(page).toHaveURL(/\/pages\/collection\/bag$/)
})

test('登录页刷新后仍能恢复带转义参数的详情地址', async ({ page }) => {
  const target = '/pages/collection/detail?cardId=c5_02&from=result&entry=a%26b'
  await page.goto('/#' + target)
  await expect(page).toHaveURL(loginRoute)
  await page.reload()
  await signIn(page)
  await expect.poll(() => new URL(page.url()).hash).toBe('#' + target)
  await expect(page.getByText('艾奥里亚', { exact: true }).first()).toBeVisible()
})

test('离开钱包后才返回的过期响应不会打断游客浏览公告', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/user/wallet', async route => {
    await pending
    await route.fulfill({ status: 401, json: {} })
  })
  const started = page.waitForRequest(r => r.url().endsWith('/api/v1/user/wallet'))
  await page.goto('/#/pages/resource/wallet')
  await started
  await page.goto('/#/pages/resource/news')
  const ended = page.waitForResponse(r => r.url().endsWith('/api/v1/user/wallet'))
  release()
  await ended
  await expect(page.getByText('已加载', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/pages\/resource\/news$/)
})

test('抽卡确认时过期，重新登录保留卡池和次数，等待再次确认', async ({ page }) => {
  const target = '/pages/draw/index?code=pool_perm&times=10'
  // Keep this interaction independent of how many tickets the shared demo account has.
  await page.route('**/api/v1/user/wallet', async route => {
    const response = await route.fetch()
    const body = await response.json()
    if (response.ok()) body.data.ticket = 10
    await route.fulfill({ response, json: body })
  })
  await page.goto('/#/pages/login/index')
  await signIn(page)
  await expect(page).toHaveURL(/\/pages\/pool\/index$/)
  await page.goto('/#' + target)
  let submissions = 0
  await page.route('**/api/v1/draw/execute', route => {
    submissions++
    return route.fulfill({ status: 401, json: {} })
  })
  await page.route('**/api/v1/auth/refresh', route => route.fulfill({ status: 401, json: {} }))
  const confirm = page.getByRole('button', { name: /确认十连/ })
  await confirm.click()
  await expect(page).toHaveURL(loginRoute)
  await signIn(page)
  await expect.poll(() => new URL(page.url()).hash).toBe('#' + target)
  await expect(confirm).toBeEnabled()
  expect(submissions).toBe(1)
})

test('续期服务暂不可用时保留会话，重试成功后留在钱包', async ({ page }) => {
  await page.goto('/#/pages/login/index')
  await signIn(page)
  await expect(page).toHaveURL(/\/pages\/pool\/index$/)
  await page.evaluate(() => localStorage.setItem('accessToken', JSON.stringify('expired')))
  await page.route('**/api/v1/auth/refresh', route => route.fulfill({
    status: 503, json: { code: 50000, message: '服务暂不可用' },
  }))
  await page.goto('/#/pages/resource/wallet')
  await expect(page.getByText('服务暂不可用', { exact: true }).first()).toBeVisible()
  await page.unroute('**/api/v1/auth/refresh')
  await page.getByText('重试', { exact: true }).first().click()
  await expect(page.getByText('今日免费', { exact: true }).first()).toBeVisible()
  await expect(page).toHaveURL(/\/pages\/resource\/wallet$/)
})
