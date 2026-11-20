/**
 * 资源域 handler：U16 ~ U23（01 §5.2.5）。
 */
import {
  ClaimRequestSchema,
  ClaimResultSchema,
  CouponListSchema,
  ERROR_CODE,
  ItemListSchema,
  LedgerListSchema,
  RedeemRequestSchema,
  RedeemResultSchema,
  ShopListSchema,
  TaskListSchema,
  WalletSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { bizTypeName } from '@aichar/shared/constants'
import { CURRENCY_LABEL } from '@aichar/shared/types'
import { nextMidnight } from '@aichar/shared/format'
import { SHOP, TASKS } from '../fixtures/index.js'
import { getStore, pushLedger } from '../store.js'
import { paginate } from '../paginate.js'
import { scenarioIs } from '../scenario.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

/** U16 钱包 / 资源 */
export function wallet(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const ssr = store.records.filter((row) => row.rarity === 5).length
  const total = store.records.length
  const data = WalletSchema.parse({
    diamond: store.wallet.diamond,
    ticket: store.wallet.ticket,
    dust: store.wallet.dust,
    freeToday: store.wallet.freeToday,
    freeDate: store.wallet.freeDate,
    drawStats: {
      totalDraws: total,
      ssrCount: ssr,
      avgPity: total && ssr ? Number((total / ssr).toFixed(1)) : 0,
    },
    todayCost: { ...store.today.cost },
  })
  return ok(data, at)
}

/** U17 货币流水（游标分页，前端不维护翻译表） */
export function ledger(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const currency = request.query.currency ? Number(request.query.currency) : null
  const bizType = request.query.bizType ?? null

  const rows = store.ledger
    .filter((row) => (currency ? row.currency === currency : true))
    .filter((row) => (bizType ? row.bizType === bizType : true))
    .map((row) => ({
      ledgerId: row.ledgerId,
      currency: row.currency,
      currencyName: CURRENCY_LABEL[row.currency],
      bizType: row.bizType,
      bizTypeName: bizTypeName(row.bizType),
      changeAmount: row.changeAmount,
      balanceAfter: row.balanceAfter,
      refId: row.refId,
      remark: row.remark,
      createdAt: row.createdAt,
    }))

  const paged = paginate(scenarioIs('empty') ? [] : rows, request.query.cursor, Number(request.query.size ?? 20))
  return ok(LedgerListSchema.parse(paged), at)
}

/** U18 券包（券 = 可用的抽卡券资产，按过期时间升序） */
export function coupons(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const list = [
    {
      couponId: 'cp-general',
      name: '通用抽卡券',
      type: 1 as const,
      amount: store.wallet.ticket,
      expireAt: null,
      status: store.wallet.ticket > 0 ? ('valid' as const) : ('used' as const),
      source: '运营发放',
    },
    {
      couponId: 'cp-daily',
      name: '每日登录券',
      type: 1 as const,
      amount: 1,
      expireAt: nextMidnight(at),
      status: 'valid' as const,
      source: '每日登录',
    },
  ].sort((a, b) => (a.expireAt ?? Number.MAX_SAFE_INTEGER) - (b.expireAt ?? Number.MAX_SAFE_INTEGER))

  const data = CouponListSchema.parse({
    list: scenarioIs('empty') ? [] : list,
    totalValid: list.filter((item) => item.status === 'valid').length,
  })
  return ok(data, at)
}

/** U19 背包（徽章/自选卡/头像框等，与券包区分） */
export function items(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const typeName: Record<number, string> = { 1: '抽卡券', 2: '徽章', 3: '自选卡', 4: '头像框', 5: '券包' }
  const list = Object.entries(store.bag).map(([itemId, count]) => {
    const shopItem = SHOP.find((item) => item.id === itemId)
    return {
      itemId,
      itemType: (shopItem?.type ?? 2) as 1 | 2 | 3 | 4 | 5,
      itemTypeName: typeName[shopItem?.type ?? 2] ?? '道具',
      itemRefId: itemId,
      name: shopItem?.name ?? itemId,
      count,
      expireAt: null,
      iconUrl: '',
    }
  })
  return ok(ItemListSchema.parse({ list: scenarioIs('empty') ? [] : list }), at)
}

/** U20 任务列表（每日/成长两组，progress/target 由服务端算） */
export function tasks(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const list = TASKS.map((task) => {
    const progress = store.tasks[task.id] ?? {
      taskId: task.id,
      progress: 0,
      target: task.targetValue,
      completedAt: null,
      claimedAt: null,
    }
    return {
      taskId: task.id,
      group: task.group,
      groupLabel: task.groupLabel,
      name: task.name,
      desc: task.desc,
      rewardType: task.rewardType,
      rewardAmount: task.rewardAmount,
      rewardText: task.rewardText,
      progress: progress.progress,
      target: progress.target,
      completed: progress.completedAt !== null,
      claimed: progress.claimedAt !== null,
      action: task.action,
    }
  })
  const data = TaskListSchema.parse({
    list: scenarioIs('empty') ? [] : list,
    dailyResetAt: nextMidnight(at),
    unclaimedCount: list.filter((item) => item.completed && !item.claimed).length,
  })
  return ok(data, at)
}

/** U21 任务领取（幂等：已领取返回首次结果，不报错） */
export function claimTask(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = ClaimRequestSchema.safeParse(request.body ?? {})
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)

  const taskId = request.params.taskId ?? ''
  const task = TASKS.find((item) => item.id === taskId)
  const progress = store.tasks[taskId]
  if (!task || !progress) return fail(ERROR_CODE.NOT_FOUND, at)

  if (progress.completedAt === null) return fail(ERROR_CODE.TASK_NOT_COMPLETED, at)
  // 幂等：已领取直接返回首次结果
  const alreadyClaimed = progress.claimedAt !== null
  if (!alreadyClaimed) {
    progress.claimedAt = at
    if (task.rewardType === 1) {
      store.wallet.ticket += task.rewardAmount
      pushLedger({
        currency: 2,
        bizType: 'task',
        changeAmount: task.rewardAmount,
        balanceAfter: store.wallet.ticket,
        refId: taskId,
        remark: `任务：${task.name}`,
        createdAt: at,
      })
    } else if (task.rewardType === 2) {
      store.wallet.dust += task.rewardAmount
      pushLedger({
        currency: 3,
        bizType: 'task',
        changeAmount: task.rewardAmount,
        balanceAfter: store.wallet.dust,
        refId: taskId,
        remark: `任务：${task.name}`,
        createdAt: at,
      })
    } else {
      store.wallet.diamond += task.rewardAmount
      pushLedger({
        currency: 1,
        bizType: 'task',
        changeAmount: task.rewardAmount,
        balanceAfter: store.wallet.diamond,
        refId: taskId,
        remark: `任务：${task.name}`,
        createdAt: at,
      })
    }
  }

  const data = ClaimResultSchema.parse({
    taskId,
    rewardType: task.rewardType,
    rewardAmount: task.rewardAmount,
    currency: {
      diamond: store.wallet.diamond,
      ticket: store.wallet.ticket,
      dust: store.wallet.dust,
    },
    claimedAt: progress.claimedAt ?? at,
  })
  return ok(data, at)
}

/** U22 兑换商店 */
export function shopItems(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const list = SHOP.map((item) => ({
    itemId: item.id,
    name: item.name,
    desc: item.desc,
    type: item.type,
    typeName: item.typeName,
    amount: item.amount,
    priceDust: item.priceDust,
    stockType: item.stockType,
    stockText: item.stockText,
    perUserLimit: item.perUserLimit,
    boughtCount: store.shopBought[item.id] ?? 0,
    enabled: item.enabled && item.stockType !== 3,
  }))
  return ok(ShopListSchema.parse({ list: scenarioIs('empty') ? [] : list }), at)
}

/** U23 兑换（幂等：requestId 唯一键） */
export function redeem(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = RedeemRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  const { itemId, quantity, requestId } = parsed.data

  // 幂等：同 requestId 直接回放首次订单
  const existingOrder = store.orders.find((order) => order.requestId === requestId)
  if (existingOrder) {
    const shopItem = SHOP.find((item) => item.id === existingOrder.itemId)
    return ok(
      RedeemResultSchema.parse({
        orderNo: existingOrder.orderNo,
        itemId: existingOrder.itemId,
        quantity: existingOrder.quantity,
        priceDustTotal: existingOrder.priceDustTotal,
        currency: { dust: store.wallet.dust },
        item: {
          itemId: existingOrder.itemId,
          name: shopItem?.name ?? existingOrder.itemId,
          amount: shopItem?.amount ?? 1,
          count: store.bag[existingOrder.itemId] ?? 0,
        },
      }),
      at,
    )
  }

  const item = SHOP.find((entry) => entry.id === itemId)
  if (!item) return fail(ERROR_CODE.NOT_FOUND, at)
  if (item.stockType === 3 || !item.enabled) return fail(ERROR_CODE.SHOP_ITEM_UNAVAILABLE, at)

  const bought = store.shopBought[itemId] ?? 0
  if (item.stockType === 2 && bought + quantity > item.perUserLimit) {
    return fail(ERROR_CODE.SHOP_ITEM_UNAVAILABLE, at)
  }

  const priceDustTotal = item.priceDust * quantity
  if (store.wallet.dust < priceDustTotal) return fail(ERROR_CODE.DUST_NOT_ENOUGH, at)

  store.wallet.dust -= priceDustTotal
  store.shopBought[itemId] = bought + quantity

  // 发放：券直接进钱包（可抽卡），其余进背包
  if (item.type === 1) {
    store.wallet.ticket += item.amount * quantity
  } else {
    store.bag[itemId] = (store.bag[itemId] ?? 0) + quantity
  }

  const orderNo = `so-${String(store.orders.length + 1).padStart(6, '0')}`
  store.orders.unshift({
    orderNo,
    itemId,
    quantity,
    priceDustTotal,
    requestId,
    createdAt: at,
  })

  pushLedger({
    currency: 3,
    bizType: 'shop',
    changeAmount: -priceDustTotal,
    balanceAfter: store.wallet.dust,
    refId: orderNo,
    remark: `兑换：${item.name}`,
    createdAt: at,
  })

  const data = RedeemResultSchema.parse({
    orderNo,
    itemId,
    quantity,
    priceDustTotal,
    currency: { dust: store.wallet.dust },
    item: {
      itemId,
      name: item.name,
      amount: item.amount * quantity,
      count: store.bag[itemId] ?? 0,
    },
  })
  return ok(data, at)
}
