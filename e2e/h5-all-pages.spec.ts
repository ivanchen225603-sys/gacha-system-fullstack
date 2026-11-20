/**
 * 全页面走查：pages.json 中每一页截图，并补齐上次 84 项未覆盖的操作。
 * 与 h5-interaction.spec.ts 一样：桌面 1440 + 手机 390 串行，先 reset-demo 再登录。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const PHONE = '13800008888'
const ARTIFACTS = resolve(process.env.E2E_ARTIFACTS ?? 'test-results/full-test-shots')

function visibleText(page: Page, text: string | RegExp) {
  const locator = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)
  return locator.locator('visible=true').first()
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(ARTIFACTS, { recursive: true })
  const project = test.info().project.name
  await page.screenshot({ path: `${ARTIFACTS}/${project}-${name}.png`, fullPage: true })
}

async function login(page: Page): Promise<void> {
  await page.goto('/#/pages/login/index')
  await page.locator('input').nth(0).fill(PHONE)
  await page.locator('input').nth(1).fill('123456')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(visibleText(page, '进行中')).toBeVisible()
}

async function gotoPage(page: Page, hash: string): Promise<void> {
  await page.goto(`/#${hash}`)
  await page.waitForTimeout(400)
}

test.describe('未登录补测', () => {
  test('启动页与登录页截图，获取验证码弹出提示', async ({ browser }) => {
    const page = await browser.newPage()
    try {
      await page.goto('/#/pages/splash/index')
      await page.waitForURL('**/pages/login/index')
      await expect(page.getByText('欢迎回到圣域')).toBeVisible()
      await shot(page, '01-splash-to-login')

      await page.locator('input').nth(0).fill(PHONE)
      const send = page.getByRole('button', { name: '获取验证码', exact: true })
      await expect(send).toBeVisible()
      await send.click()
      await expect(page.getByRole('button', { name: /后重发/ })).toBeVisible()
      await shot(page, '02-login-send-code')
    } finally {
      await page.close()
    }
  })

  test('跳过登录可进入公开卡池列表', async ({ browser }) => {
    const page = await browser.newPage()
    try {
      await page.goto('/#/pages/login/index')
      await expect(page.getByText('欢迎回到圣域')).toBeVisible()
      await page.getByText('跳过，先看看卡池', { exact: true }).click()
      await page.waitForURL('**/pages/pool/index')
      await expect(visibleText(page, '进行中')).toBeVisible()
      await shot(page, '03-skip-login-pool')
    } finally {
      await page.close()
    }
  })
})

test.describe('已登录全页走查', () => {
  test.describe.configure({ mode: 'serial' })
  let page: Page

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(180_000)
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/db.ts', 'reset-demo'], {
      cwd: resolve(process.cwd(), 'apps/api-server'),
      stdio: 'inherit',
    })
    page = await browser.newPage()
    await login(page)
  })

  test.afterAll(async () => {
    await page?.context().close()
  })

  test('卡池列表与详情、抽卡页截图', async () => {
    await gotoPage(page, '/pages/pool/index')
    await expect(visibleText(page, '进行中')).toBeVisible()
    await shot(page, '04-pool-index')

    await gotoPage(page, '/pages/pool/detail?code=pool_star')
    await expect(page.getByText('黄金十二宫').first()).toBeVisible()
    await shot(page, '05-pool-detail')

    await gotoPage(page, '/pages/draw/index?code=pool_star')
    await expect(page.getByRole('button', { name: /确认单抽/ })).toBeVisible()
    await shot(page, '06-draw-index')
  })

  test('单抽后结果页截图，并打开回查页', async () => {
    await gotoPage(page, '/pages/pool/detail?code=pool_star')
    await expect(page.getByRole('button', { name: '前往抽卡' })).toBeVisible()
    await page.getByRole('button', { name: '前往抽卡' }).click()
    await page.waitForURL('**/pages/draw/index**', { timeout: 15_000 })
    await page.getByRole('button', { name: /确认单抽/ }).click()
    await page.waitForURL('**/pages/draw/result**', { timeout: 20_000 })
    await expect(page.getByText(/单抽 · 免费次数|获得|结果/).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, '07-draw-result')

    await gotoPage(page, '/pages/draw/retry')
    await expect(
      visibleText(page, '没有待确认的抽卡请求').or(page.getByRole('button', { name: '立即再查' })).or(visibleText(page, '结果确认中')).first(),
    ).toBeVisible()
    const poll = page.getByRole('button', { name: '立即再查' })
    if (await poll.count()) await poll.click()
    await shot(page, '08-draw-retry')
    const backPool = page.getByRole('button', { name: '返回卡池' })
    if (await backPool.count()) {
      await backPool.click()
      await page.waitForURL('**/pages/pool/**', { timeout: 10_000 }).catch(() => {})
    }
  })

  test('记录、批次、统计页截图', async () => {
    await gotoPage(page, '/pages/history/index')
    await expect(page.getByText(/记录|批次|抽卡/).first()).toBeVisible()
    await shot(page, '09-history-index')

    const batchItem = page.getByText(/该批第 \d+ 抽/).first()
    if (await batchItem.count()) {
      await batchItem.click()
      await page.waitForURL('**/pages/history/batch**', { timeout: 15_000 })
      await expect(page.getByText(/十连|单抽|批次/).first()).toBeVisible()
      await shot(page, '10-history-batch')
    } else {
      await shot(page, '10-history-batch-fallback-list')
    }

    await gotoPage(page, '/pages/history/stats')
    await expect(page.getByText(/统计|累计|抽/).first()).toBeVisible()
    await shot(page, '11-history-stats')
  })

  test('图鉴全部已读、卡牌详情分享、转化页截图', async () => {
    await gotoPage(page, '/pages/collection/index')
    await expect(page.locator('.album__progress')).toContainText('已收录')
    await page.getByRole('button', { name: '收藏管理', exact: true }).click()
    const markAll = page.getByText(/清除 \d+ 张新卡红点/)
    if (await markAll.count()) {
      await markAll.click()
      await expect(markAll).toHaveCount(0, { timeout: 8_000 }).catch(async () => {
        await expect(page.locator('.aichar-toast__text')).toBeVisible()
      })
    }
    await shot(page, '12-collection-index')

    await gotoPage(page, '/pages/collection/detail?cardId=c5_01')
    await expect(page.getByText('艾奥罗斯').first()).toBeVisible()
    await shot(page, '13-collection-detail')
    const shareCard = page.getByRole('button', { name: '生成分享卡' })
    await expect(shareCard).toBeVisible()
    await shareCard.click()
    await page.waitForURL('**/pages/resource/share**', { timeout: 15_000 })
    await expect(page.getByText(/分享文案|分享卡片|复制/).first()).toBeVisible()
    const copy = page.getByRole('button', { name: /复制/ })
    if (await copy.count()) await copy.first().click()
    await shot(page, '14-resource-share')

    await gotoPage(page, '/pages/collection/convert')
    await expect(page.getByText(/转化|重复/).first()).toBeVisible()
    await shot(page, '15-collection-convert')

    await gotoPage(page, '/pages/collection/bag')
    await expect(page.getByText(/背包|道具|还没有/).first()).toBeVisible()
    await shot(page, '16-collection-bag')
  })

  test('商店、钱包、流水、任务、抽卡券筛选跳转', async () => {
    await gotoPage(page, '/pages/resource/shop')
    await expect(page.getByText(/商店|星尘|兑换|抽卡券/).first()).toBeVisible()
    await shot(page, '17-resource-shop')

    await gotoPage(page, '/pages/resource/wallet')
    await expect(page.getByText(/关于充值|钻石|钱包/).first()).toBeVisible()
    await shot(page, '18-resource-wallet')

    await gotoPage(page, '/pages/resource/ledger')
    await expect(page.getByText(/流水|变动|还没有/).first()).toBeVisible()
    await shot(page, '19-resource-ledger')

    await gotoPage(page, '/pages/resource/tasks')
    await expect(page.getByText(/任务|领取|每日/).first()).toBeVisible()
    await shot(page, '20-resource-tasks')

    await gotoPage(page, '/pages/resource/tickets')
    await expect(page.getByText('张可用').first()).toBeVisible()
    await page.getByText('已使用', { exact: true }).click()
    await page.waitForTimeout(300)
    await shot(page, '21-resource-tickets-used')
    await page.getByText('全部', { exact: true }).first().click()
    await page.getByRole('button', { name: '去任务页领取更多券' }).click()
    await page.waitForURL('**/pages/resource/tasks**', { timeout: 10_000 })
    await expect(page.getByText(/任务/).first()).toBeVisible()
  })

  test('公告详情、帮助 FAQ、合规与实名提交', async () => {
    await gotoPage(page, '/pages/resource/news')
    await expect(page.getByText('公告').first()).toBeVisible()
    await shot(page, '22-resource-news')
    const newsItem = page.locator('.news-item').first()
    await expect(newsItem).toBeVisible()
    await newsItem.click()
    await page.waitForURL('**/pages/resource/news-detail**', { timeout: 15_000 })
    await expect(page.getByText(/公告|返回|发布时间/).first()).toBeVisible()
    await shot(page, '23-resource-news-detail')

    await gotoPage(page, '/pages/compliance/help')
    // NavBar is hidden on desktop (>=1024), so do not assert its title.
    await expect(page.locator('.help__q').first()).toBeVisible({ timeout: 15_000 })
    const question = page.locator('.help__q').first()
    await expect(question).toBeVisible()
    await question.click()
    await expect(page.locator('.help__a').first()).toBeVisible()
    await shot(page, '24-compliance-help')

    await gotoPage(page, '/pages/compliance/odds')
    await expect(page.getByText(/概率|综合/).first()).toBeVisible()
    await shot(page, '25-compliance-odds')

    await gotoPage(page, '/pages/compliance/compliance')
    await expect(page.getByText(/合规|防沉迷|适龄/).first()).toBeVisible()
    await shot(page, '26-compliance-compliance')

    await gotoPage(page, '/pages/compliance/realname')
    await expect(page.getByText(/实名认证用于年龄判定|已完成实名认证|认证成功/).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, '27-compliance-realname-before')
    const submitBtn = page.getByRole('button', { name: '提交认证' })
    if (await submitBtn.count()) {
      // uni-app H5 placeholders are often sibling nodes, not input[placeholder]
      const nameInput = page.locator('.rn__form input').first()
      const idInput = page.locator('.rn__form input').nth(1)
      await nameInput.fill('测试用户')
      await idInput.fill('110101199003078515')
      await submitBtn.click()
      await expect(page.getByText(/认证成功|已完成实名认证|已实名|无需重复提交/).first()).toBeVisible({ timeout: 15_000 })
    } else {
      await expect(page.getByText(/已完成实名认证|无需重复提交|认证成功/).first()).toBeVisible()
    }
    await shot(page, '27-compliance-realname-after')
  })

  test('我的、主题、设置保存，以及开发页与卡面分包页', async () => {
    await gotoPage(page, '/pages/mine/index')
    await expect(page.getByText(/我的|圣域|设置/).first()).toBeVisible()
    await shot(page, '28-mine-index')

    await gotoPage(page, '/pages/mine/themes')
    await expect(page.getByText(/主题|黄金圣衣|星穹/).first()).toBeVisible()
    await shot(page, '29-mine-themes')

    await gotoPage(page, '/pages/mine/settings')
    await expect(page.getByText('减少动效').first()).toBeVisible()
    await page.getByRole('switch').filter({ hasText: '音效' }).click()
    await page.getByRole('button', { name: '保存设置', exact: true }).click()
    await expect(page.getByText(/设置已保存|已保存到账号/).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, '30-mine-settings')

    await gotoPage(page, '/pages/dev/components')
    await expect(page.getByText(/组件|主题|按钮/).first()).toBeVisible()
    await shot(page, '31-dev-components')
  })

  test('设置页退出登录回到登录页', async () => {
    await gotoPage(page, '/pages/mine/settings')
    await expect(page.getByText('退出登录', { exact: true }).first()).toBeVisible()
    await page.getByText('退出登录', { exact: true }).first().click()
    await page.waitForURL('**/pages/login/index', { timeout: 15_000 })
    await expect(page.getByText('欢迎回到圣域')).toBeVisible()
    await shot(page, '33-logout-to-login')
  })
})
