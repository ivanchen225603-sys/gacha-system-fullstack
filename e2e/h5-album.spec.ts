import { expect, test } from '@playwright/test'

test('收藏册和底栏图鉴首尾循环，按钮在首屏内', async ({ page }, info) => {
  await page.goto('/#/pages/login/index')
  await page.getByText('填入体验号', { exact: true }).click()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.locator('.season__secondary')).toBeVisible()

  for (const route of ['pool/atlas?focus=c5_07', 'collection/index']) {
    await page.goto('/#/pages/' + route)
    await expect(page.locator('.album__progress')).toContainText('已收录')
    if (info.project.name === 'mobile') await page.setViewportSize({ width: 390, height: 667 })
    await page.getByRole('button', { name: '全部角色', exact: true }).click()
    const directory = page.getByRole('dialog', { name: '全部角色' })
    await directory.getByRole('button', { name: '穆 未收录', exact: true }).click()
    await expect(page.locator('.album__position')).toHaveText('第 1 位 / 共 46 位')
    await expect(page.locator('#slot-c2_08 uni-image')).toHaveCount(1)
    await page.getByRole('button', { name: '上一个角色', exact: true }).click()
    await expect(page.locator('.album__position')).toHaveText('第 46 位 / 共 46 位')
    await page.getByRole('button', { name: '下一个角色', exact: true }).click()
    await expect(page.locator('.album__position')).toHaveText('第 1 位 / 共 46 位')
    await expect(page.locator('.album__cta')).toBeInViewport({ ratio: 1 })
    const cta = await page.locator('.album__cta').boundingBox()
    const visibleTabBar = page.locator('.aichar-tabbar:visible')
    const tabBar = (await visibleTabBar.count()) ? await visibleTabBar.boundingBox() : null
    if (cta && tabBar) expect(cta.y + cta.height).toBeLessThanOrEqual(tabBar.y)
  }
  await page.getByRole('button', { name: '收藏管理', exact: true }).click()
  await expect(page.getByText('重复卡转化 ›', { exact: true })).toBeVisible()
})

test('全部角色索引覆盖卡面，未收录仍可看立绘，已收录进入正式档案', async ({ page }, info) => {
  await page.goto('/#/pages/login/index')
  await page.getByText('填入体验号', { exact: true }).click()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.locator('.season__secondary').click()
  await expect(page.locator('.album__progress')).toContainText('已收录')

  await page.getByRole('button', { name: '全部角色', exact: true }).click()
  const directory = page.getByRole('dialog', { name: '全部角色' })
  await expect(directory).toBeInViewport({ ratio: 1 })
  const dialogBox = (await directory.boundingBox())!
  expect(Math.abs(dialogBox.x + dialogBox.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  if (info.project.name === 'desktop') {
    expect(Math.abs(dialogBox.y + dialogBox.height / 2 - page.viewportSize()!.height / 2)).toBeLessThan(2)
    await directory.getByRole('button', { name: '已收录', exact: true }).click()
    await expect(directory.locator('.album-index__card:not(.is-owned)')).toHaveCount(0)
    await directory.getByRole('button', { name: '全部', exact: true }).click()
    await expect(directory.locator('.album-index__series-button')).toHaveCount(9)
  } else {
    const previous = directory.getByRole('button', { name: '上一组系列' })
    const next = directory.getByRole('button', { name: '下一组系列' })
    await next.click()
    await next.click()
    await directory.getByRole('button', { name: '神斗士', exact: true }).click()
    await expect(next).toBeDisabled()
    await previous.click()
    await previous.click()
    await directory.getByRole('button', { name: '黄金十二宫', exact: true }).click()
    await expect(previous).toBeDisabled()
  }
  await expect(directory.locator('.album-index__card uni-image')).toHaveCount(12)
  const search = directory.locator('input')
  await search.fill('蛇夫座')
  const unowned = directory.getByRole('button', { name: /莎尔娜 未收录/ })
  await expect(unowned).toBeVisible()
  await expect(unowned.locator('.album-index__art')).toHaveCSS('filter', 'grayscale(1) brightness(0.58)')
  await unowned.click()
  const unownedSlot = page.locator('#slot-c4_07')
  await expect(unownedSlot).toHaveClass(/current/)
  await expect(unownedSlot).not.toHaveClass(/lit/)
  await expect(unownedSlot.locator('uni-image')).toHaveCSS('filter', 'grayscale(1) brightness(0.53)')
  await expect(page.getByText(/第 \d+ 位 \/ 共 46 位/)).toBeVisible()
  await page.getByRole('button', { name: '下一个角色', exact: true }).click()
  await expect(unownedSlot).not.toHaveClass(/current/)

  await page.getByRole('button', { name: '全部角色', exact: true }).click()
  await search.fill('艾奥罗斯')
  await directory.getByRole('button', { name: /艾奥罗斯 已收录|艾奥罗斯 持有/ }).click()
  await expect(page).toHaveURL(/collection\/detail\?cardId=c5_01/)
  if (info.project.name === 'mobile')
    await page.getByRole('tab', { name: '获取记录' }).click()
  await expect(page.getByText('获取记录 ·', { exact: false }).last()).toBeVisible()
  await page.getByRole('button', { name: '返回', exact: true }).click()
  const ownedSlot = page.locator('#slot-c5_01')
  await expect(ownedSlot).toHaveClass(/current/)
  await expect(ownedSlot.locator('uni-image')).toHaveCSS('filter', 'none')
})

test('射手宫样册首次点亮、重复获得和重置都不写入账号', async ({ page }) => {
  const mutations: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/')) mutations.push(request.url())
  })
  await page.goto('/#/pages/pool/atlas?focus=c5_01&trial=0')
  for (const step of [1, 2]) {
    await page.getByText(step === 1 ? '体验首次收录' : '体验重复获得', {exact:true}).click()
    await page.getByText('直接揭晓', {exact:true}).click()
    await page.getByText('查看结果', {exact:true}).click()
    await expect(page.getByText(step === 1 ? '首次收录 · 艾奥罗斯' : '再次获得 · 艾奥罗斯')).toBeVisible()
    await page.getByText('查看射手宫 ›', {exact:true}).click()
    await expect(page.locator('.album__progress:visible')).toHaveText('已收录 1 / 12')
    await expect(page.locator('#slot-c5_01:visible')).toContainText(step === 1 ? '已收录' : '持有 ×2')
  }
  await page.getByText('重置样册', {exact:true}).click()
  await expect(page.locator('.album__progress:visible')).toHaveText('已收录 0 / 12')
  expect(mutations).toEqual([])
})
