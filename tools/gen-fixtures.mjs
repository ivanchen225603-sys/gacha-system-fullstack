/**
 * 一次性转换脚本：prototype/js/data.js → packages/api-mock/src/fixtures/*.json
 *
 * 为什么用脚本而不是手抄：38 张卡 + 5 个卡池 + 公告/任务/商店的文案量很大，手抄必然出错。
 * 脚本把"原型的事实数据"转成"接口字段口径"（数值枚举、毫秒时间戳、结构化正文），
 * 产物是**静态 JSON 入库**，之后手改 JSON 即可，不需要再跑本脚本。
 *
 * 转换规则（与 01 §3 的字段口径对齐）：
 *  - 卡池 type: limited→2 / permanent→1 / beginner→3；status=2（上线），展示态由时间窗派生
 *  - 卡池 pityGroup: limited→limited_s1（01 §4.3 的 pity_share_group 首版取值）
 *  - 卡牌 image → imageUrl: ''（D12：首版卡面由 style+color 渲染，包内 0 字节图片）
 *  - 卡牌 tagline：取 desc 首句（≤18 字），补足 01 §3.2 的 tagline 字段
 *
 * 用法：node tools/gen-fixtures.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)

// 原型是浏览器脚本，用一个假的 window 接住 global.DATA
globalThis.window = {}
require(path.join(ROOT, 'prototype/js/data.js'))
const DATA = globalThis.window.DATA

const OUT = path.join(ROOT, 'packages/api-mock/src/fixtures')
fs.mkdirSync(OUT, { recursive: true })

const write = (name, payload) => {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(payload, null, 2) + '\n', 'utf8')
}

const ts = (iso) => (iso ? Date.parse(iso) : null)

/* ---------------- cards.json ---------------- */
const firstSentence = (text) => {
  const [head] = String(text).split('。')
  const clipped = head.length > 18 ? head.slice(0, 18) : head
  return clipped
}

const rarityEffect = { 5: 900, 4: 550, 3: 320 }

const cards = DATA.CARDS.map((card) => ({
  id: card.id,
  code: card.id.toUpperCase(),
  name: card.name,
  title: card.title,
  rarity: card.rarity,
  series: card.series,
  attr: card.attr,
  color: card.color,
  style: card.style,
  tagline: firstSentence(card.desc),
  description: card.desc,
  imageUrl: '',
  thumbUrl: '',
  rarityEffect: rarityEffect[card.rarity],
  isLimited: false,
  totalStock: 0,
}))
write('cards.json', cards)

/* ---------------- pools.json ---------------- */
const poolType = { permanent: 1, limited: 2, beginner: 3, event: 4 }
const pityGroupMap = { limited: 'limited_s1', permanent: 'permanent', beginner: 'beginner' }

const pools = DATA.POOLS.map((pool) => ({
  id: pool.id,
  code: pool.id,
  name: pool.name,
  type: poolType[pool.type] ?? 2,
  status: 2,
  startAt: ts(pool.start),
  endAt: ts(pool.end),
  pityGroup: pityGroupMap[pool.pityGroup] ?? pool.pityGroup,
  shareWith: pool.shareWith,
  hasUp: pool.hasUp,
  up5: pool.up5,
  up4: pool.up4,
  off5: pool.off5,
  pool5: pool.pool5,
  pool4: pool.pool4,
  pool3: pool.pool3,
  costType: 1,
  costSingle: pool.cost,
  costTen: pool.cost * 10,
  dailyLimit: pool.dailyLimit ?? 0,
  totalLimit: pool.totalLimit ?? 0,
  hasFree: pool.hasFree,
  ruleVersion: pool.ruleVersion,
  tagline: pool.tagline,
  desc: pool.desc,
  sortWeight: 100 - DATA.POOLS.indexOf(pool),
  coverUrl: '',
}))
write('pools.json', pools)

/* ---------------- rules.json ---------------- */
const rules = {
  ruleVersion: DATA.RULE.version,
  algorithmVersion: 'draw-rule-ts-port-v1.2',
  effectiveAt: Date.parse('2026-11-01T04:00:00+08:00'),
  timezone: DATA.RULE.timezone,
  scope: DATA.RULE.scope,
  hardPity: { rarity: 5, atDraw: 90 },
  softPity: { rarity: 5, startAt: 74, stepPerDraw: 0.06 },
  upGuarantee: { enabled: true, upRarity: 5, afterMissCount: 1 },
  tenPullRule: { minRarity: 4, count: 1 },
  upRate: 0.5,
  baseRate5: 0.006,
  baseRate4: 0.051,
  rarityRates: [
    {
      rarity: 5,
      label: 'SSR · 5 星',
      baseRate: 0.006,
      comprehensiveRate: 0.016,
      pityNote: '最多 90 次必出',
    },
    {
      rarity: 4,
      label: 'SR · 4 星',
      baseRate: 0.051,
      comprehensiveRate: 0.13,
      pityNote: '每 10 次必出 SR 及以上',
    },
    {
      rarity: 3,
      label: 'R · 3 星',
      baseRate: 0.943,
      comprehensiveRate: 0.854,
      pityNote: '—',
    },
  ],
  convertTable: DATA.CONVERT,
  guaranteeText: [
    'SSR（5 星）基础概率 0.600%，含保底综合概率 1.600%，最多 90 次必出。',
    '自第 74 抽起，SSR 出率逐抽提升（每抽 +6%），直至第 90 抽必出。',
    '限定池出 SSR 时，有 50% 概率为当期 UP；若未获得 UP，则下一次 SSR 必为当期 UP（大保底）。',
    'SR（4 星）基础概率 5.100%，每 10 次必出 SR 及以上；4 星 UP 无大保底。',
    '每个卡池最多抽取 10 次为一组，十连内至少出现 1 张 SR 及以上。',
  ],
  inheritanceNote:
    '「黄金十二宫 · 射手座UP」与后续「海皇波塞冬篇」等角色级限定池共享未出 SSR 计数与大保底状态。常驻「圣域常驻」、新手「启程圣衣」独立计数。',
  softText: DATA.RULE.soft,
  upShareText: DATA.RULE.upShare,
  shareText: DATA.RULE.share,
  simulation: {
    sampleSize: 1000000,
    simulatedAt: Date.parse('2026-11-01T04:00:00+08:00'),
    ci95: '±0.08pp',
  },
  warnThresholds: [50, 100],
  warnCopy: {
    '50': {
      level: 1,
      title: '理性消费提示',
      desc: '本会话已抽取 50 次。可以看看近期消耗，或先休息一会儿。',
      actions: [
        { key: 'stats', label: '查看统计', type: 'ghost' },
        { key: 'rest', label: '先休息', type: 'ghost' },
        { key: 'continue', label: '继续抽取', type: 'primary' },
      ],
    },
    '100': {
      level: 2,
      title: '理性消费提示',
      desc: '本会话已抽取 100 次。建议先查看累计消耗，合理安排时间与支出。',
      actions: [
        { key: 'stats', label: '查看统计', type: 'ghost' },
        { key: 'rest', label: '先休息', type: 'ghost' },
        { key: 'continue', label: '继续抽取', type: 'primary' },
      ],
    },
  },
}
write('rules.json', rules)

/* ---------------- tasks.json ---------------- */
const rewardType = { ticket: 1, dust: 2, diamond: 3 }
const groupMap = { 每日: 'daily', 成长: 'growth' }

const tasks = DATA.TASKS.map((task, index) => ({
  id: task.id,
  code: task.id.toUpperCase(),
  group: groupMap[task.group] ?? 'daily',
  groupLabel: task.group,
  name: task.name,
  desc: task.desc,
  rewardType: rewardType[task.type] ?? 2,
  rewardAmount: task.amount,
  rewardText: task.reward,
  triggerType: task.action === 'claim' ? 1 : 2,
  targetValue: 1,
  action: task.action,
  resetCycle: (groupMap[task.group] ?? 'daily') === 'daily' ? 1 : 0,
  sortWeight: 100 - index,
  enabled: true,
}))
write('tasks.json', tasks)

/* ---------------- shop.json ---------------- */
const shopType = { ticket: 1, badge: 2, selector: 3, skin: 4 }
const stockTypeMap = { 不限: 1, '每账号 1': 2, 未开放: 3 }

const shop = DATA.SHOP.map((item, index) => ({
  id: item.id,
  code: item.id.toUpperCase(),
  name: item.name,
  desc: item.desc,
  type: shopType[item.type] ?? 1,
  typeName: { 1: '抽卡券', 2: '徽章', 3: '自选卡', 4: '头像框皮肤' }[shopType[item.type] ?? 1],
  amount: item.amount,
  priceDust: item.price,
  stockType: stockTypeMap[item.stock] ?? 1,
  stockText: item.stock,
  perUserLimit: item.stock === '每账号 1' ? 1 : 0,
  enabled: item.enabled,
  sortWeight: 100 - index,
}))
write('shop.json', shop)

/* ---------------- announcements.json ---------------- */
const announcementType = { version: 1, notice: 2, event: 3, compliance: 4 }
const typeName = { 1: '版本', 2: '公告', 3: '活动', 4: '合规' }

const toBlocks = (body, type) => {
  const paragraphs = String(body)
    .split('。')
    .map((s) => s.trim())
    .filter(Boolean)
  const blocks = [{ type: 'h', text: '公告正文' }]
  for (const p of paragraphs) blocks.push({ type: 'p', text: `${p}。` })
  if (type === 4) {
    blocks.push({
      type: 'kv',
      rows: [
        { k: '实名状态', v: '完成实名后未成年人限制生效' },
        { k: '提示阈值', v: '会话累计 50 抽 / 100 抽各提示一次' },
        { k: '客服入口', v: '我的 → 帮助与客服' },
      ],
    })
  }
  return blocks
}

const announcements = DATA.ANNOUNCEMENTS.map((item) => {
  const type = announcementType[item.type] ?? 2
  return {
    id: item.id,
    type,
    typeName: typeName[type],
    title: item.title,
    summary: item.summary,
    body: toBlocks(item.body, type),
    pin: item.pin,
    publishAt: ts(item.time.replace(' ', 'T') + ':00+08:00'),
    expireAt: null,
    version: 'v1.2',
    status: 1,
  }
})
write('announcements.json', announcements)

/* ---------------- faq.json ---------------- */
const faq = DATA.FAQ.map((item, index) => ({
  id: `faq-${index + 1}`,
  q: item.q,
  a: item.a,
  order: index + 1,
  category: 'general',
}))
write('faq.json', faq)

/* ---------------- themes.json ---------------- */
const themes = DATA.THEMES.map((theme) => ({
  id: theme.id,
  name: theme.name,
  desc: theme.desc,
  swatches: theme.swatches,
}))
write('themes.json', themes)

console.log('✅ fixtures 生成完成：')
for (const f of fs.readdirSync(OUT)) {
  const size = fs.statSync(path.join(OUT, f)).size
  console.log(`   ${f.padEnd(22)} ${(size / 1024).toFixed(1)} KB`)
}
