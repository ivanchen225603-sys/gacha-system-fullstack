/** Backoffice E2E against the real local PostgreSQL-backed API. No route.fulfill/mocks. */
import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

const API = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3000'
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(API).hostname)) {
  throw new Error('Admin E2E may only mutate an isolated local demo API')
}

async function envelope<T>(request: APIRequestContext, path: string, token: string, data?: unknown): Promise<T> {
  const response = await request.fetch(`${API}${path}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    data,
  })
  const body = await response.json() as { code: number; message: string; data: T }
  expect(response.ok(), `${path}: ${body.message}`).toBeTruthy()
  expect(body.code, `${path}: ${body.message}`).toBe(0)
  return body.data
}

async function login(page: Page) {
  await page.goto('/#/pools')
  await page.getByTestId('login-username').fill('admin')
  await page.getByTestId('login-password').fill('admin123')
  await page.getByTestId('login-submit').click()
  await expect(page.getByRole('heading', { name: '卡池配置', exact: true })).toBeVisible()
}

interface Pool { id: string; name: string; version: number; status: number }

test('后台登录过期后原地恢复审计页面', async ({ page }) => {
  await page.goto('/#/audit')
  await page.evaluate(() => sessionStorage.setItem('gacha-admin-session', JSON.stringify({
    accessToken: 'expired', expiresAt: Date.now() + 60000, username: 'admin',
  })))
  const rejected = page.waitForResponse(r => r.url().includes('/admin/v1/audit-logs') && r.status() === 401)
  await page.reload()
  await rejected
  await page.getByTestId('login-password').fill('admin123')
  await page.getByTestId('login-submit').click()
  await expect(page.getByTestId('audit-results')).toBeVisible()
  await expect(page).toHaveURL(/#\/audit$/)
})

test.describe('真实 API 后台交互', () => {
  test.describe.configure({ mode: 'serial' })
  let page: Page
  let adminToken: string
  let pool: Pool
  let requestId: string
  const unique = randomUUID().slice(0, 8)

  test.beforeAll(async ({ browser, request }) => {
    const admin = await envelope<{ accessToken: string }>(request, '/admin/v1/auth/login', '', { username: 'admin', password: 'admin123' })
    adminToken = admin.accessToken
    pool = await envelope<Pool>(request, '/admin/v1/pools', adminToken, {
      code: `pool_ui_${unique}`, name: `后台验收 ${unique}`, type: 1, pityGroup: `ui_${unique}`,
      pool5: ['c5_01'], pool4: ['c4_01'], pool3: ['c3_01'], pool2: ['c2_01'],
    })
    // 独立演示用户获得种子赠券，产生一条真实可重放流水，不重置或花费旧演示账户余额。
    const phone = `199${Date.now().toString().slice(-8)}`
    const user = await envelope<{ accessToken: string }>(request, '/api/v1/auth/login', '', { type: 'sms', phone, code: '123456' })
    requestId = `admin-ui-${randomUUID()}`
    const quote = await envelope<{ poolVersion: number }>(request, '/api/v1/pools/pool_perm', user.accessToken)
    await envelope(request, '/api/v1/draw/execute', user.accessToken, { poolId: 'pool_perm', times: 1, requestId, expectedPoolVersion: quote.poolVersion })
    page = await browser.newPage()
  })
  test.afterAll(async () => { await page?.context().close() })

  test('未登录不能查看后台，错误密码不进入工作台', async () => {
    await page.goto('/#/pools')
    await expect(page.getByTestId('login-submit')).toBeVisible()
    await page.getByTestId('login-password').fill('wrong-password')
    await page.getByTestId('login-submit').click()
    await expect(page.getByRole('alert').filter({ hasText: '账号或密码错误' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '卡池配置', exact: true })).toHaveCount(0)
  })

  test('正确登录读取真实草稿卡池', async () => {
    await login(page)
    await expect(page.getByTestId(`pool-edit-${pool.id}`)).toBeVisible()
    await expect(page.getByText(pool.name, { exact: true })).toBeVisible()
  })

  test('取消编辑不会保存，重新打开保留服务器原值', async ({ request }) => {
    await page.getByTestId(`pool-edit-${pool.id}`).click()
    await page.getByTestId('pool-name').fill('此改动应被丢弃')
    await page.getByTestId('pool-edit-cancel').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const stored = await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)
    expect(stored.name).toBe(pool.name)
    await page.getByTestId(`pool-edit-${pool.id}`).click()
    await expect(page.getByTestId('pool-name')).toHaveValue(pool.name)
    await page.getByTestId('pool-edit-cancel').click()
  })

  test('保存快速重复点击只发送一次写请求', async ({ request }) => {
    await page.getByTestId(`pool-edit-${pool.id}`).click()
    const name = `已验证 ${unique}`
    await page.getByTestId('pool-name').fill(name)
    let writes = 0
    const onRequest = (req: import('@playwright/test').Request) => {
      if (req.method() === 'PUT' && req.url().endsWith(`/admin/v1/pools/${pool.id}`)) writes++
    }
    page.on('request', onRequest)
    try {
      // 两次原生点击同一事件周期，覆盖 Vue 尚未更新 disabled 前的重复提交。
      await page.getByTestId('pool-save').evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByText(name, { exact: true })).toBeVisible()
      expect(writes).toBe(1)
      expect((await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)).name).toBe(name)
    } finally { page.off('request', onRequest) }
  })

  test('取消发布不改变状态和版本，未填原因不能确认', async ({ request }) => {
    const before = await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)
    await page.getByTestId(`pool-publish-${pool.id}`).click()
    await expect(page.getByTestId('pool-confirm')).toBeDisabled()
    await page.getByTestId('pool-reason').fill('取消发布测试')
    await page.getByTestId('pool-publish-cancel').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const after = await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)
    expect(after.version).toBe(before.version)
    expect(after.status).toBe(before.status)
  })

  test('发布快速重复点击只提交一次且真实版本加一', async ({ request }) => {
    const before = await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)
    await page.getByTestId(`pool-publish-${pool.id}`).click()
    await page.getByTestId('pool-reason').fill(`UI发布验收 ${unique}`)
    let writes = 0
    const onRequest = (req: import('@playwright/test').Request) => {
      if (req.method() === 'POST' && req.url().endsWith(`/admin/v1/pools/${pool.id}/publish`)) writes++
    }
    page.on('request', onRequest)
    try {
      await page.getByTestId('pool-confirm').evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
      await expect(page.getByRole('dialog')).toHaveCount(0)
      const after = await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)
      expect(after.version).toBe(before.version + 1)
      expect(after.status).toBe(2)
      expect(writes).toBe(1)
    } finally { page.off('request', onRequest) }
  })

  test('取消导航保留编辑，确认离开丢弃编辑，前进不复活对话框', async ({ request }) => {
    // 先建立 pools → draws → pools 历史，模态打开后通过浏览器导航触发守卫，
    // 不穿透遮罩点击背景菜单。
    await page.getByRole('menuitem', { name: '抽卡流水', exact: true }).click()
    await expect(page).toHaveURL(/#\/draws$/)
    await page.getByRole('menuitem', { name: '卡池配置', exact: true }).click()
    await expect(page).toHaveURL(/#\/pools$/)
    await page.getByTestId(`pool-edit-${pool.id}`).click()
    await page.getByTestId('pool-name').fill('导航未保存')
    page.once('dialog', dialog => dialog.dismiss())
    await page.goBack()
    await expect(page).toHaveURL(/#\/pools$/)
    await expect(page.getByRole('dialog')).toBeVisible()
    page.once('dialog', dialog => dialog.accept())
    await page.goBack()
    await expect(page).toHaveURL(/#\/draws$/)
    await page.goForward()
    await expect(page).toHaveURL(/#\/pools$/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await envelope<Pool>(request, `/admin/v1/pools/${pool.id}`, adminToken)).name).not.toBe('导航未保存')
    await page.goBack()
    await expect(page).toHaveURL(/#\/draws$/)
  })

  test('按请求号查询真实流水并重放一致，关闭后仍可查询', async () => {
    await page.getByTestId('record-request').fill(requestId)
    await page.getByTestId('record-search').click()
    await expect(page.getByTestId('record-results')).toContainText(requestId)
    await page.getByRole('button', { name: '重放校验', exact: true }).first().click()
    await expect(page.getByTestId('replay-result')).toContainText('"consistent": true')
    await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByTestId('record-request').fill(`not-found-${unique}`)
    await page.getByTestId('record-search').click()
    await expect(page.getByTestId('record-results')).not.toContainText(requestId)
  })

  test('规则模拟请求真实后端，显示样本数与seed', async () => {
    await page.getByRole('menuitem', { name: '规则实验室', exact: true }).click()
    const response = page.waitForResponse(res => res.url().includes('/simulate') && res.request().method() === 'POST')
    await page.getByTestId('simulation-run').click()
    const result = await (await response).json()
    expect(result.code).toBe(0)
    expect(result.data.sampleSize).toBeGreaterThanOrEqual(10000)
    await expect(page.getByTestId('simulation-result')).toContainText(result.data.sampleSize.toLocaleString())
    await expect(page.getByTestId('simulation-result')).toContainText(`seed ${result.data.seed}`)
  })

  test('发布与重放审计可查询，查看详情后可关闭', async () => {
    await page.getByRole('menuitem', { name: '操作审计', exact: true }).click()
    await page.getByTestId('audit-operator').fill('admin')
    await page.getByTestId('audit-search').click()
    await expect(page.getByTestId('audit-results')).toContainText(`UI发布验收 ${unique}`)
    await expect(page.getByTestId('audit-results')).toContainText('replay')
    await page.getByRole('button', { name: '查看前后值', exact: true }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('退出当前浏览器会话后刷新仍要求登录', async () => {
    await page.getByRole('button', { name: '退出当前浏览器会话', exact: true }).click()
    await expect(page.getByTestId('login-submit')).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('login-submit')).toBeVisible()
  })
})
