/**
 * 用户端 H5 交互（桌面 1440 + 手机 390），对着真实 api-server。
 * 同一视口内串行：登录一次，后续用例沿同一条演示账号往下走。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const PHONE = '13800008888'
const ARTIFACTS = resolve(process.env.E2E_ARTIFACTS ?? 'test-results/artifacts')

function visibleText(page: Page, text: string | RegExp) {
  const locator = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)
  return locator.locator('visible=true').first()
}

async function bodyText(page: Page): Promise<string> {
  return page.locator('body').innerText()
}

function amountAfter(text: string, label: string): number {
  const matched = text.match(new RegExp(`${label}\\s*([\\d,]+)`))
  if (!matched?.[1]) throw new Error(`页面上没有「${label}」金额：${text.slice(0, 240)}`)
  return Number(matched[1].replace(/,/g, ''))
}

async function login(page: Page): Promise<void> {
  await page.goto('/#/pages/login/index')
  await page.locator('input').nth(0).fill(PHONE)
  await page.locator('input').nth(1).fill('123456')
  // 移动端顶栏标题也是「登录」，必须点 role=button，否则点到标题不会提交
  await page.getByRole('button', { name: '登录', exact: true }).click()
  try {
    await expect(visibleText(page, '进行中')).toBeVisible()
  } catch (error) {
    const text = await page.locator('body').innerText()
    throw new Error(`登录后未进入卡池：${text.slice(0, 300)}\n${(error as Error).message}`)
  }
}

test.describe('未登录', () => {
  test('卡片详情登录过期后重新登录并回到原卡', async ({ page }) => {
    await page.goto('/#/pages/login/index')
    await page.evaluate(() => {
      localStorage.setItem('accessToken', JSON.stringify('expired-demo-access'))
      localStorage.setItem('refreshToken', JSON.stringify('expired-demo-refresh'))
    })
    await page.goto('/#/pages/collection/detail?cardId=c5_02')
    await expect(page).toHaveURL(/\/pages\/login\/index\?returnTo=/)
    await page.getByText('填入体验号', { exact: true }).click()
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page).toHaveURL(/\/pages\/collection\/detail\?cardId=c5_02$/)
    await expect(visibleText(page, '艾奥里亚')).toBeVisible()
  })

  test('启动页把游客送到登录', async ({ browser }) => {
    const page = await browser.newPage()
    try {
      await page.goto('/#/pages/splash/index')
      await page.waitForURL('**/pages/login/index')
      await expect(page.getByText('欢迎回到圣域')).toBeVisible()
      await expect(page.getByText('开发联调阶段：任意 4~6 位验证码均可通过')).toBeVisible()
    } finally {
      await page.close()
    }
  })

  test('手机号不合法时登录按钮不可用', async ({ browser }) => {
    const page = await browser.newPage()
    try {
      await page.goto('/#/pages/login/index')
      await page.locator('input').nth(0).fill('123')
      await page.locator('input').nth(1).fill('123456')
      await expect(page.getByRole('button', { name: '登录', exact: true })).toHaveAttribute('aria-disabled', 'true')
    } finally {
      await page.close()
    }
  })
})

test.describe('已登录主流程', () => {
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

  test('卡池三组都在', async () => {
    await expect(visibleText(page, '即将开放')).toBeVisible()
    await expect(visibleText(page, '已结束')).toBeVisible()
    await expect(page.getByText('黄金十二宫 · 射手座UP').first()).toBeVisible()
    await expect(page.getByText('圣域常驻').first()).toBeVisible()
    await expect(page.getByText('海皇波塞冬篇').first()).toBeVisible()
  })

  test('列表写明常驻池与限定池的保底共享关系', async () => {
    await expect(page.getByText(/常驻池独立保底/).first()).toBeVisible()
    await expect(page.getByText(/与后续限定池共享保底进度/).first()).toBeVisible()
  })

  test('进行中的限定池展示剩余时间', async () => {
    await expect(page.getByText(/剩余 \d+天/).first()).toBeVisible()
  })

  test('钱包是演示种子：1200 钻 / 12 券 / 1 次免费', async () => {
    const text = await bodyText(page)
    expect(amountAfter(text, '钻石')).toBe(1200)
    expect(amountAfter(text, '抽卡券')).toBe(12)
    await expect(page.getByText('1 次').first()).toBeVisible()
  })

  test('进入限定池详情', async () => {
    await visibleText(page, '查看本期卡池 ›').click()
    await page.waitForURL('**/pages/pool/detail?code=pool_star')
    await expect(page.getByText('黄金十二宫 · 射手座UP').first()).toBeVisible()
    await expect(page.getByText('距 5 星硬保底 90 抽').first()).toBeVisible()
    await expect(page.getByText('距 SR 间隔保底 10 抽').first()).toBeVisible()
    await expect(page.getByText('艾奥罗斯').first()).toBeVisible()
  })

  test('详情里能看到卡池内容', async () => {
    await expect(page.getByText(/卡池内容/)).toBeVisible()
    await expect(page.getByText(/已获得/)).toBeVisible()
  })

  test('概率公示打开并带综合概率', async () => {
    await page.goto('/#/pages/compliance/odds?code=pool_star')
    await expect(page.getByText('综合概率').first()).toBeVisible()
    // Published configurations use the current rule's deterministic simulation, not a fixture's 1.600%.
    const response = await page.request.get(`${process.env.E2E_API_BASE ?? 'http://127.0.0.1:3000'}/api/v1/pools/pool_star/rates`)
    const rates = await response.json()
    expect(response.ok()).toBeTruthy()
    expect(rates.code).toBe(0)
    const ssr = rates.data.rarityRates.find((row: { rarity: number }) => row.rarity === 5)
    expect(ssr.comprehensiveRate).toBeGreaterThan(0)
    expect(ssr.comprehensiveRate).toBeLessThan(1)
    await expect(page.getByText(`${(ssr.comprehensiveRate * 100).toFixed(3)}%`, { exact: true }).first()).toBeVisible()
  })

  test('单抽走免费次数', async () => {
    await page.goto('/#/pages/pool/detail?code=pool_star')
    await expect(page.getByRole('button', { name: '前往抽卡' })).toBeVisible()
    await page.getByRole('button', { name: '前往抽卡' }).click()
    await page.waitForURL('**/pages/draw/index**')
    await page.getByRole('button', { name: /确认单抽/ }).click()
    await page.waitForURL('**/pages/draw/result**')
    await expect(page.getByText(/单抽 · 免费次数/)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/距 5 星硬保底 89 抽/).first()).toBeVisible()
  })

  test('十连用券，演出可跳过', async () => {
    await page.goto('/#/pages/pool/detail?code=pool_perm')
    await expect(page.getByText('长期开放').first()).toBeVisible()
    await page.getByRole('button', { name: '前往抽卡' }).click()
    await page.waitForURL('**/pages/draw/index**')
    await page.getByRole('button', { name: '十连', exact: true }).click()
    await page.getByRole('button', { name: /确认十连/ }).click()
    await expect(visibleText(page, '跳过演出')).toBeVisible()
    await page.waitForTimeout(400)
    await visibleText(page, '跳过演出').click()
    await expect(page.getByText(/十连 · 抽卡券/)).toBeVisible()
    await expect(page.getByText('再看一次演出')).toBeVisible()
  })

  test('再看一次演出后仍可跳过', async () => {
    await visibleText(page, '再看一次演出').click()
    await expect(page.getByText(/揭示 \d+\/10/)).toBeVisible()
    await page.waitForTimeout(400)
    await visibleText(page, '跳过演出').click()
    await expect(page.getByText(/十连 · 抽卡券/)).toBeVisible()
    if (test.info().project.name === 'desktop') {
      mkdirSync(ARTIFACTS, { recursive: true })
      await page.screenshot({ path: `${ARTIFACTS}/h5-draw-result-desktop.png` })
    }
  })

  test('抽卡记录列出本批', async () => {
    await page.locator('.result__side').getByText('记录', { exact: true }).click()
    await expect(page).toHaveURL(/history\/index/)
    await expect(page.getByText('圣域常驻').first()).toBeVisible()
    await expect(page.getByText('黄金十二宫 · 射手座UP').first()).toBeVisible()
    await expect(visibleText(page, '抽卡统计')).toBeVisible()
  })

  test('点进批次详情', async () => {
    await page.getByText('该批第 1 抽').first().click()
    await page.waitForURL('**/pages/history/batch**')
    await expect(page.getByText(/十连|单抽/).first()).toBeVisible()
    await page.goto('/#/pages/history/index')
  })

  test('稀有度筛选不会把页面打崩', async () => {
    await visibleText(page, 'SSR').click()
    await expect(page.locator('body')).toContainText(/SSR|还没有|清除筛选|已加载/)
    await visibleText(page, '全部').click()
  })

  test('统计页累计 11 抽', async () => {
    await visibleText(page, '抽卡统计').click()
    await page.waitForURL('**/pages/history/stats')
    await expect(page.getByText('累计 11 抽')).toBeVisible()
    await expect(page.getByText('SSR 数量')).toBeVisible()
    await expect(page.getByText('公示综合概率').first()).toBeVisible()
  })

  test('图鉴能看到种子卡艾奥罗斯', async () => {
    await page.goto('/#/pages/collection/index')
    await expect(page.locator('.album__progress')).toContainText('已收录')
    await expect(page.locator('#slot-c5_01.current')).toBeVisible()
  })

  test('图鉴可按 SSR 筛选', async () => {
    await page.getByRole('button', { name: '收藏管理', exact: true }).click()
    await page.locator('.gallery__rarity').getByText('SSR', { exact: true }).click()
    await expect(page.getByText('艾奥罗斯').first()).toBeVisible()
    await page.locator('.gallery__rarity').getByText('全部', { exact: true }).click()
    await page.getByText('‹ 返回角色图鉴', { exact: true }).click()
  })

  test('卡牌详情可打开', async () => {
    await page.getByRole('button', { name: '查看角色详情', exact: true }).click()
    await page.waitForURL('**/pages/collection/detail**')
    await expect(page.getByText('艾奥罗斯').first()).toBeVisible()
    await expect(page.getByText(/重复转化|持有/).first()).toBeVisible()
  })

  test('转化页列出重复卡', async () => {
    await page.goto('/#/pages/collection/convert')
    await expect(page.getByText(/可转化/).first()).toBeVisible()
    await expect(page.getByText('确认转化').first()).toBeVisible()
  })

  test('全选转化后钻石增加且没有剩余重复卡', async () => {
    const before = amountAfter(await bodyText(page), '当前钻石')
    await visibleText(page, '全选').click()
    await page.getByText('确认转化').first().click()
    await expect(page.getByText('确认转化').last()).toBeVisible()
    await page.getByText('确认转化').last().click()
    await expect(page.getByText('没有多余的重复卡牌可以转化')).toBeVisible()
    const after = amountAfter(await bodyText(page), '当前钻石')
    expect(after).toBeGreaterThan(before)
    if (test.info().project.name === 'desktop') {
      mkdirSync(ARTIFACTS, { recursive: true })
      await page.screenshot({ path: `${ARTIFACTS}/h5-convert-desktop.png` })
    }
  })

  test('商店列出抽卡券', async () => {
    await page.goto('/#/pages/resource/shop')
    await expect(page.getByText('兑换只消耗星尘')).toBeVisible()
    await expect(page.getByText('抽卡券 ×10').first()).toBeVisible()
    await expect(page.getByText('兑换').first()).toBeVisible()
  })

  test('兑换一张券，星尘减少', async () => {
    const before = amountAfter(await bodyText(page), '星尘')
    await page.getByRole('button', { name: '兑换', exact: true }).first().click()
    await page.getByRole('button', { name: '确认兑换', exact: true }).click()
    await expect(page.getByText(/已兑换/)).toBeVisible()
    await expect.poll(async () => before - amountAfter(await bodyText(page), '星尘')).toBe(20)
  })

  test('任务中心有每日登录且可领取', async () => {
    await page.goto('/#/pages/resource/tasks')
    await expect(page.getByText('每日登录')).toBeVisible()
    await expect(page.getByText('完成一次十连')).toBeVisible()
    await expect(page.getByText('浏览概率公示')).toBeVisible()
    await page.getByText('领取', { exact: true }).first().click()
    await expect(page.getByText('已领取').first()).toBeVisible()
  })

  test('公告列表可打开', async () => {
    await page.goto('/#/pages/resource/news')
    await expect(page.locator('body')).not.toContainText('加载公告失败')
    await expect(page.locator('body')).toContainText(/公告|暂无/)
  })

  test('帮助页有常见问题', async () => {
    await page.goto('/#/pages/compliance/help')
    await expect(page.locator('body')).not.toContainText('加载失败')
    await expect(page.locator('body')).toContainText(/问题|帮助|客服/)
  })

  test('钱包页没有充值入口', async () => {
    await page.goto('/#/pages/resource/wallet')
    await expect(page.getByText('首版不支持真实货币充值')).toBeVisible()
    await expect(page.getByText('充值', { exact: true })).toHaveCount(0)
  })

  test('流水页能看到变动', async () => {
    await page.goto('/#/pages/resource/ledger')
    await expect(page.locator('body')).toContainText(/流水|钻石|星尘|抽卡/)
  })

  test('我的页展示演示昵称', async () => {
    await page.goto('/#/pages/mine/index')
    await expect(page.getByText('圣域新兵').first()).toBeVisible()
    await expect(page.getByText(/UID/).first()).toBeVisible()
  })

  test('背包页可打开', async () => {
    await page.goto('/#/pages/collection/bag')
    await expect(page.locator('body')).not.toContainText('加载失败')
    await expect(page.getByText(/背包|道具|暂无/).first()).toBeVisible()
  })

  test('抽卡券页可打开', async () => {
    await page.goto('/#/pages/resource/tickets')
    await expect(page.locator('body')).toContainText(/券|抽卡券/)
  })

  test('合规页可打开', async () => {
    await page.goto('/#/pages/compliance/compliance')
    await expect(page.locator('body')).toContainText(/合规|实名|防沉迷|健康/)
  })

  test('实名页有提交入口', async () => {
    await page.goto('/#/pages/compliance/realname')
    await expect(page.getByText(/实名/).first()).toBeVisible()
    await expect(page.locator('input, uni-input').first()).toBeVisible()
  })

  test('切换主题立刻改根节点 class', async () => {
    await page.goto('/#/pages/mine/themes')
    await expect(page.getByText('黄金圣衣').first()).toBeVisible()
    await page.getByText('星穹暗夜').first().click()
    await expect(page.locator('.page-root').first()).toHaveClass(/theme-star/)
    await expect(page.locator('.themes__card.is-active')).toContainText('星穹暗夜')
  })

  test('主题刷新后仍是星穹暗夜', async () => {
    await page.reload()
    await expect(page.locator('.page-root').first()).toHaveClass(/theme-star/, { timeout: 15_000 })
    await expect(page.getByText('星穹暗夜').first()).toBeVisible()
    if (test.info().project.name === 'mobile') {
      mkdirSync(ARTIFACTS, { recursive: true })
      await page.screenshot({ path: `${ARTIFACTS}/h5-theme-mobile.png` })
    }
  })

  test('设置页读到服务端主题', async () => {
    await page.goto('/#/pages/mine/settings')
    await expect(page.getByText('星穹暗夜').first()).toBeVisible()
    await expect(page.getByText('跳过默认演出')).toBeVisible()
    await expect(page.getByText('设置已是最新')).toBeVisible()
  })

  test('保存减少动效后刷新仍开启', async () => {
    await page.getByRole('switch', { name: /减少动效/ }).click()
    await visibleText(page, '保存设置').click()
    await expect(page.getByText('设置已是最新')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('switch', { name: /减少动效/ })).toHaveAttribute('aria-checked', 'true')
  })

  test('保底文案仍指向 90 抽硬保底', async () => {
    await page.goto('/#/pages/pool/detail?code=pool_perm')
    await expect(page.getByText(/距 5 星硬保底/).first()).toBeVisible()
    await expect(page.getByText(/距 SR 间隔保底/).first()).toBeVisible()
  })

  test('分享入口不会 403 空白', async () => {
    await page.goto('/#/pages/resource/share?cardId=c5_01')
    await expect(page.locator('body')).not.toContainText('无权')
    await expect(page.locator('body')).toContainText(/分享|艾奥罗斯|圣域/)
  })

  test('已结束卡池仍可从列表进入', async () => {
    await page.goto('/#/pages/pool/index')
    await expect(page.getByText('查看详情 ›').first()).toBeVisible()
    await page.getByText('查看详情 ›').first().click()
    await page.waitForURL('**/pages/pool/detail**')
    await expect(page.getByText(/已结束|处女座/).first()).toBeVisible()
  })

  test('新手池显示 50 次上限', async () => {
    await page.goto('/#/pages/pool/index')
    await expect(page.getByText('已抽 0/50').first()).toBeVisible()
    await expect(page.getByText('启程圣衣').first()).toBeVisible()
  })

  test('登录态刷新后仍停在业务页', async () => {
    await page.goto('/#/pages/pool/index')
    await page.reload()
    await expect(page).toHaveURL(/pool\/index/)
    await expect(page.getByText('进行中').first()).toBeVisible()
    if (test.info().project.name === 'desktop') {
      mkdirSync(ARTIFACTS, { recursive: true })
      await page.screenshot({ path: `${ARTIFACTS}/h5-pool-desktop.png` })
    }
  })
})
