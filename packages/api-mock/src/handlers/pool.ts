/**
 * 卡池与公示 handler：U01 ~ U05（01 §5.2.1）。
 * 每个返回值都过一遍 `Schema.parse()` —— 让"字段写错"在 mock 层就暴露（02 §5.1）。
 */
import {
  BootstrapSchema,
  PoolCardItemSchema,
  PoolDetailSchema,
  PoolListSchema,
  PoolRatesSchema,
  fail,
  ok,
} from '@aichar/shared/schema'
import { ERROR_CODE, type ApiResponse } from '@aichar/shared/schema'
import { scenarioIs } from '../scenario.js'
import { ANNOUNCEMENTS, POOLS, RULES, THEMES, findPool, requireCard, ALL_CARD_IDS } from '../fixtures/index.js'
import { getStore } from '../store.js'
import { paginate } from '../paginate.js'
import { RULE, now, poolDisplayStatus, toPoolDetail, toPoolSummary } from '../view.js'
import type { MockRequest } from '../handler-types.js'

const EMPTY_SCENARIO = (): boolean => scenarioIs('empty')

/** U01 启动聚合接口 */
export function bootstrap(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const summaries = POOLS.map((pool) => toPoolSummary(pool, at))
  const active = summaries.filter((item) => item.displayStatus === 'on')
  const data = BootstrapSchema.parse({
    themes: THEMES.map((theme) => ({ id: theme.id, name: theme.name, swatches: theme.swatches })),
    defaultTheme: getStore().settings.theme,
    announcements: [...ANNOUNCEMENTS]
      .filter((item) => item.pin)
      .map((item) => ({ id: item.id, type: item.type, title: item.title, pin: item.pin })),
    activePools: active.map((item) => ({ id: item.id, name: item.name })),
    compliance: {
      realnameRequired: false,
      warnThresholds: RULES.warnThresholds,
    },
    serverTime: at,
  })
  return ok(data, at)
}

/** U02 卡池列表（按 在售/预告/已结束/已关闭 分组） */
export function listPools(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const typeFilter = request.query.type ? Number(request.query.type) : null
  const statusFilter = request.query.status ?? null

  const summaries = POOLS.map((pool) => toPoolSummary(pool, at))
    .filter((item) => (typeFilter ? item.type === typeFilter : true))
    .filter((item) => (statusFilter ? item.displayStatus === statusFilter : true))

  const data = PoolListSchema.parse({
    on: EMPTY_SCENARIO() ? [] : summaries.filter((item) => item.displayStatus === 'on'),
    upcoming: EMPTY_SCENARIO() ? [] : summaries.filter((item) => item.displayStatus === 'upcoming'),
    ended: EMPTY_SCENARIO() ? [] : summaries.filter((item) => item.displayStatus === 'ended'),
    closed: EMPTY_SCENARIO() ? [] : summaries.filter((item) => item.displayStatus === 'closed'),
  })
  return ok(data, at)
}

/** U03 卡池详情 */
export function poolDetail(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const pool = findPool(request.params.code ?? '')
  if (!pool) return fail(ERROR_CODE.NOT_FOUND, at)
  return ok(PoolDetailSchema.parse(toPoolDetail(pool)), at)
}

/** U04 卡池内容一览（未获得展示剪影） */
export function poolCards(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const pool = findPool(request.params.code ?? '')
  if (!pool) return fail(ERROR_CODE.NOT_FOUND, at)

  const rarity = request.query.rarity ? Number(request.query.rarity) : null
  const store = getStore()
  const upIds = new Set([...pool.up5, ...pool.up4])
  const allIds = [...new Set([...pool.pool5, ...pool.pool4, ...pool.pool3, ...(pool.pool2 ?? [])])]

  const items = allIds
    .map((cardId) => requireCard(cardId))
    .filter((card) => (rarity ? card.rarity === rarity : true))
    .map((card) =>
      PoolCardItemSchema.parse({
        cardId: card.id,
        name: card.name,
        title: card.title,
        rarity: card.rarity,
        series: card.series,
        attr: card.attr,
        style: card.style,
        color: card.color,
        thumbUrl: card.thumbUrl,
        isUp: upIds.has(card.id),
        isOwned: Boolean(store.inventory[card.id]),
      }),
    )

  const paged = paginate(EMPTY_SCENARIO() ? [] : items, request.query.cursor, Number(request.query.size ?? 20))
  return ok(paged, at)
}

/** U05 概率公示（数据来自仿真基线，前端零计算） */
export function poolRates(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const pool = findPool(request.params.code ?? '')
  if (!pool) return fail(ERROR_CODE.NOT_FOUND, at)

  const data = PoolRatesSchema.parse({
    ruleVersion: pool.ruleVersion,
    effectiveAt: RULES.effectiveAt,
    scope: RULES.scope,
    rarityRates: RULES.rarityRates,
    up5: pool.up5.map((cardId) => {
      const card = requireCard(cardId)
      return {
        cardId,
        name: card.name,
        weight: 1,
        rate: RULE.baseRate5 * RULE.upRate,
        shareOfSsr: RULE.upRate / Math.max(1, pool.up5.length),
      }
    }),
    up4: pool.up4.map((cardId) => {
      const card = requireCard(cardId)
      return { cardId, name: card.name, share: RULE.upRate / Math.max(1, pool.up4.length) }
    }),
    guaranteeText: RULES.guaranteeText,
    inheritanceNote: RULES.inheritanceNote,
    simulated: RULES.simulation,
  })
  return ok(data, at)
}

/** 供 record/stat handler 复用的"全量卡"计数 */
export function totalCardCount(): number {
  return ALL_CARD_IDS.length
}

/** 供测试用：当前卡池展示态 */
export function currentDisplayStatus(poolId: string): string {
  const pool = findPool(poolId)
  if (!pool) return 'unknown'
  const pity = getStore().pity[pool.pityGroup]
  return poolDisplayStatus(pool, pity?.usedCount ?? 0, now())
}
