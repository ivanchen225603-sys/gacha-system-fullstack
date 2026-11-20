/**
 * 收集与转化 handler：U12 / U13 / U14 / U15（01 §5.2.4）。
 * 转化硬约束：`count` 不能把唯一一张转掉（否则图鉴变黑）→ 30009。
 */
import {
  CardDetailSchema,
  ConvertRequestSchema,
  ConvertResultSchema,
  ERROR_CODE,
  MarkReadRequestSchema,
  MarkReadResultSchema,
  MyCardListSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { convertTotal } from '@aichar/shared/domain'
import { RARITY } from '@aichar/shared/types'
import { ALL_CARD_IDS, requireCard } from '../fixtures/index.js'
import { getStore, pushLedger } from '../store.js'
import { paginate } from '../paginate.js'
import { scenarioIs } from '../scenario.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

/** U12 图鉴（含收集率） */
export function listMyCards(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const rarity = request.query.rarity ? Number(request.query.rarity) : null
  const series = request.query.series ?? null
  const isNewFilter = request.query.isNew === '1'
  const sortBy = request.query.sortBy ?? 'obtainedAt'

  // 全量行（不筛选）：summary 的三个字段都按这个口径算，与后端
  // `collection.service.listMine` 保持一致 —— 摘要与筛选解耦，
  // 否则前端 `total - owned` 画剪影会在筛选态暴涨。
  const allRows = Object.values(store.inventory)
    .map((record) => {
      const card = requireCard(record.cardId)
      return {
        cardId: card.id,
        name: card.name,
        title: card.title,
        rarity: card.rarity,
        series: card.series,
        attr: card.attr,
        style: card.style,
        color: card.color,
        tagline: card.tagline,
        imageUrl: card.imageUrl ?? '',
        thumbUrl: card.thumbUrl ?? '',
        count: record.count,
        isNew: record.isNew,
        firstObtainedAt: record.firstObtainedAt,
        lastObtainedAt: record.lastObtainedAt,
      }
    })
  const rows = allRows
    .filter((item) => (rarity ? item.rarity === rarity : true))
    .filter((item) => (series ? item.series === series : true))
    .filter((item) => (isNewFilter ? item.isNew : true))

  rows.sort((a, b) => {
    if (sortBy === 'rarity') return b.rarity - a.rarity || b.lastObtainedAt - a.lastObtainedAt
    if (sortBy === 'count') return b.count - a.count || b.lastObtainedAt - a.lastObtainedAt
    return b.lastObtainedAt - a.lastObtainedAt
  })

  const paged = paginate(scenarioIs('empty') ? [] : rows, request.query.cursor, Number(request.query.size ?? 20))
  const byRarity = {
    r5: allRows.filter((item) => item.rarity === RARITY.SSR).length,
    r4: allRows.filter((item) => item.rarity === RARITY.SR).length,
    r3: allRows.filter((item) => item.rarity === RARITY.R).length,
    r2: allRows.filter((item) => item.rarity === RARITY.N).length,
  }

  const data = MyCardListSchema.parse({
    ...paged,
    summary: {
      total: ALL_CARD_IDS.length,
      owned: allRows.length,
      byRarity,
    },
  })
  return ok(data, at)
}

/** U13 卡牌详情（含转化预览，驱动按钮文案与置灰） */
export function cardDetail(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  let card
  try {
    card = requireCard(request.params.cardId ?? '')
  } catch {
    return fail(ERROR_CODE.NOT_FOUND, at)
  }
  const record = store.inventory[card.id]
  const owned = Boolean(record)
  const count = record?.count ?? 0
  const convertible = convertTotal(card.rarity, count, 1)

  const sources = store.records
    .filter((row) => row.cardId === card.id)
    .slice(0, 5)
    .map((row) => ({ poolId: row.poolId, poolName: row.poolName, obtainedAt: row.createdAt }))

  const data = CardDetailSchema.parse({
    card: {
      cardId: card.id,
      name: card.name,
      title: card.title,
      rarity: card.rarity,
      series: card.series,
      attr: card.attr,
      style: card.style,
      color: card.color,
      tagline: card.tagline,
      count,
      firstObtainedAt: record?.firstObtainedAt ?? 0,
      description: card.description,
      imageUrl: card.imageUrl ?? '',
      thumbUrl: card.thumbUrl ?? '',
      rarityEffect: card.rarityEffect,
    },
    owned,
    count,
    firstObtainedAt: record?.firstObtainedAt ?? null,
    sources,
    convertPreview: {
      diamond: convertible.diamond,
      dust: convertible.dust,
      convertibleCount: convertible.maxConvertible,
      disabledReason: owned
        ? convertible.maxConvertible === 0
          ? '仅有一张，不可转化'
          : null
        : '尚未获得该卡牌',
    },
  })
  return ok(data, at)
}

/** U14 重复转化（幂等：requestId + cardId） */
export function convertCards(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = ConvertRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  const { cardId, count } = parsed.data

  const record = store.inventory[cardId]
  if (!record) return fail(ERROR_CODE.CARD_COUNT_NOT_ENOUGH, at)
  if (record.count - count < 1) return fail(ERROR_CODE.CARD_COUNT_NOT_ENOUGH, at)

  const card = requireCard(cardId)
  const gain = convertTotal(card.rarity, record.count, count)
  record.count -= count
  record.convertedAmount += gain.diamond

  store.wallet.diamond += gain.diamond
  store.wallet.dust += gain.dust

  pushLedger({
    currency: 1,
    bizType: 'convert',
    changeAmount: gain.diamond,
    balanceAfter: store.wallet.diamond,
    refId: cardId,
    remark: `${card.name} 重复转化`,
    createdAt: at,
  })
  pushLedger({
    currency: 3,
    bizType: 'convert',
    changeAmount: gain.dust,
    balanceAfter: store.wallet.dust,
    refId: cardId,
    remark: `${card.name} 重复转化`,
    createdAt: at,
  })

  const data = ConvertResultSchema.parse({
    diamondGain: gain.diamond,
    dustGain: gain.dust,
    newCount: record.count,
    currency: { diamond: store.wallet.diamond, dust: store.wallet.dust },
  })
  return ok(data, at)
}

/** U15 清除新卡标记（天然幂等） */
export function markRead(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = MarkReadRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  let cleared = 0
  for (const cardId of parsed.data.cardIds) {
    const record = store.inventory[cardId]
    if (record && record.isNew) {
      record.isNew = false
      cleared += 1
    }
  }
  return ok(MarkReadResultSchema.parse({ cleared }), at)
}
