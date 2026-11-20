/**
 * 抽卡 handler：U06 执行 / U07 批次详情 / U08 弱网回查（01 §5.2.2）。
 *
 * ★ 硬约束（02 §5.1）：
 *  - 抽卡必须调用 `shared/domain` 的纯函数（`rollTen` / `pity`），随机源是 `rng.ts` 的确定性 PRNG；
 *  - 状态要**真的变**：扣钱、推进保底、图鉴 +1、任务进度 +1、流水 +1 条、`count` 累加；
 *  - 幂等：同一 `requestId` 重复请求返回首次结果（不报错、不重复扣费）。
 */
import {
  DrawBatchSchema,
  DrawExecuteRequestSchema,
  DrawExecuteResultSchema,
  DrawRequestStatusSchema,
  ERROR_CODE,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import {
  createPityState,
  createRng,
  pickPayMethod,
  resolvePayCapabilities,
  rollTen,
  type PlatformKind,
  type OsKind,
} from '@aichar/shared/domain'
import { PAY_TYPE } from '@aichar/shared/types'
import { seedFromRequestId } from '../rng.js'
import { findPool, RULES } from '../fixtures/index.js'
import { addCard, getStore, pushLedger, setPity, type IdemEntry } from '../store.js'
import { getScenario } from '../scenario.js'
import { POOL_CONFIGS, RULE, currencySnapshot, now, pityOf, raritySummary, toDrawPity, toDrawnCard } from '../view.js'
import type { MockRequest } from '../handler-types.js'

const ALGORITHM_VERSION = RULES.algorithmVersion
const POOL_VERSION = 1
const WEAK_NET_READY_MS = 1500

function header(request: MockRequest, name: string): string | undefined {
  const headers = request.headers ?? {}
  const target = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && value) return String(value)
  }
  return undefined
}

function capabilitiesFrom(request: MockRequest): ReturnType<typeof resolvePayCapabilities> {
  const platform = (header(request, 'x-platform') ?? request.query.platform ?? 'h5') as PlatformKind
  const os = (header(request, 'x-os') ?? request.query.os ?? 'other') as OsKind
  return resolvePayCapabilities(platform, os)
}

/** 把"跨阈值"翻译成弹窗（用 `prev < T && prev + times >= T`，不是 equals） */
function buildConsumeWarn(prevDraws: number, times: number): {
  warn: ReturnType<typeof warnCopyOf>
  level: number
} {
  let level = 0
  for (const threshold of RULES.warnThresholds) {
    if (prevDraws < threshold && prevDraws + times >= threshold) {
      level = Math.max(level, threshold === 50 ? 1 : 2)
    }
  }
  return { warn: warnCopyOf(level), level }
}

function warnCopyOf(level: number) {
  if (level <= 0) return null
  const copy = RULES.warnCopy[level === 1 ? '50' : '100']
  if (!copy) return null
  return {
    level: copy.level,
    title: copy.title,
    desc: copy.desc,
    actions: copy.actions,
  }
}

/** U06 抽卡执行 */
export function drawExecute(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = DrawExecuteRequestSchema.safeParse(request.body)
  if (!parsed.success) {
    return fail(ERROR_CODE.PARAM_INVALID, at, {
      detail: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    })
  }
  const { poolId, times, requestId, expectPayType } = parsed.data

  // ---- 幂等：同一 requestId 只结算一次
  const existing = store.idem[requestId]
  if (existing) {
    if (existing.state === 'DONE') return ok(existing.payload, at)
    if (existing.state === 'PENDING') {
      return {
        code: ERROR_CODE.DRAW_PENDING,
        message: '抽卡结果确认中',
        data: {
          state: 'PENDING',
          requestId,
          batchId: null,
          cards: null,
          pity: null,
          currency: null,
          preDeductAmount: existing.preDeductAmount,
          preDeducted: existing.preDeducted,
          payType: existing.payType,
          estimatedDoneInMs: Math.max(0, existing.readyAt - at),
          failReason: null,
        },
        traceId: `mock-${requestId}`,
        serverTime: at,
      }
    }
    return fail(ERROR_CODE.DRAW_BUSY, at)
  }

  const pool = findPool(poolId)
  if (!pool) return fail(ERROR_CODE.NOT_FOUND, at)

  // ---- 前置校验（01 §4.6 的顺序，不可调换）
  const pity = pityOf(pool)
  if (pool.endAt !== null && at >= pool.endAt) return fail(ERROR_CODE.POOL_OFFLINE, at)
  if (pool.startAt !== null && at < pool.startAt) return fail(ERROR_CODE.POOL_NOT_OPEN, at)
  if (pity.closed) return fail(ERROR_CODE.POOL_TOTAL_LIMIT, at)
  if (pool.totalLimit > 0 && pity.usedCount + times > pool.totalLimit) {
    return fail(ERROR_CODE.POOL_TOTAL_LIMIT, at)
  }
  if (pool.dailyLimit > 0 && (store.today.drawCountByPool[poolId] ?? 0) + times > pool.dailyLimit) {
    return fail(ERROR_CODE.DAILY_LIMIT, at)
  }

  const capabilities = capabilitiesFrom(request)
  const selection = pickPayMethod({
    balances: {
      freeToday: store.wallet.freeToday,
      ticket: store.wallet.ticket,
      diamond: store.wallet.diamond,
    },
    times,
    costSingle: pool.costSingle,
    capabilities,
    expectPayType,
  })
  if (!selection.ok) return fail(selection.code, at)

  // ---- 扣费（免费 > 券 > 钻石，整单择一，不混扣）
  let preDeductAmount = 0
  if (selection.payType === PAY_TYPE.FREE) {
    store.wallet.freeToday = Math.max(0, store.wallet.freeToday - 1)
    store.today.freeUsedByPool[poolId] = (store.today.freeUsedByPool[poolId] ?? 0) + 1
  } else if (selection.payType === PAY_TYPE.TICKET) {
    store.wallet.ticket -= times
    preDeductAmount = times
    store.today.cost.ticket += times
    pushLedger({
      currency: 2,
      bizType: 'draw',
      changeAmount: -times,
      balanceAfter: store.wallet.ticket,
      refId: requestId,
      remark: `${pool.name} ${times} 抽`,
      createdAt: at,
    })
  } else {
    const cost = times * pool.costSingle
    store.wallet.diamond -= cost
    preDeductAmount = cost
    store.today.cost.diamond += cost
    pushLedger({
      currency: 1,
      bizType: 'draw',
      changeAmount: -cost,
      balanceAfter: store.wallet.diamond,
      refId: requestId,
      remark: `${pool.name} ${times} 抽`,
      createdAt: at,
    })
  }

  // ---- 抽卡：确定性 PRNG + domain 纯函数
  const scenario = getScenario()
  const seed = scenario === 'ten-pity' ? store.drawSeed : seedFromRequestId(requestId)
  const rng = createRng(seed)
  const poolConfig = POOL_CONFIGS.find((config) => config.id === pool.id) ?? POOL_CONFIGS[0]
  const outcome = rollTen({ pool: poolConfig, pity, rule: RULE, rng, times })

  // ---- 落状态：图鉴 / 记录 / 保底 / 计数
  const batchId = `b-${String(store.batches.length + 1).padStart(6, '0')}`
  const cards = outcome.items.map((item, index) => {
    const { isNew } = addCard(item.cardId, pool.id, at)
    return toDrawnCard(item, index + 1, isNew)
  })

  const nextPity = outcome.pity
  setPity(pool.pityGroup, nextPity)
  store.usedByPool[pool.id] = nextPity.usedCount
  store.today.drawCountByPool[pool.id] = (store.today.drawCountByPool[pool.id] ?? 0) + times

  const prevSessionDraws = store.session.sessionDraws
  store.session.sessionDraws += times
  store.session.totalDraws += times

  const warnResult = buildConsumeWarn(prevSessionDraws, times)
  if (warnResult.level > store.session.warnLevel) store.session.warnLevel = warnResult.level

  store.batches.unshift({
    batchId,
    poolId: pool.id,
    times,
    payType: selection.payType,
    costAmount: selection.costAmount,
    raritySummary: raritySummary(cards),
    seed,
    algorithmVersion: ALGORITHM_VERSION,
    poolVersion: POOL_VERSION,
    pitySnapshot: pity,
    cards,
    createdAt: at,
  })

  for (const card of cards) {
    store.records.unshift({
      recordId: `r-${String(store.records.length + 1).padStart(6, '0')}`,
      batchId,
      seq: card.seq,
      poolId: pool.id,
      poolName: pool.name,
      cardId: card.cardId,
      cardName: card.name,
      rarity: card.rarity,
      isUp: card.isUp,
      isNew: card.isNew,
      isPityTriggered: card.isPityTriggered,
      pityType: card.pityType,
      drawIndex: nextPity.totalDrawCount - times + card.seq,
      createdAt: at,
    })
  }

  // 任务进度：完成一次十连（成长）/ 使用免费单抽（每日）
  if (times === 10) bumpTask('t4', at)
  if (selection.payType === PAY_TYPE.FREE) bumpTask('t2', at)

  const payload = DrawExecuteResultSchema.parse({
    batchId,
    algorithmVersion: ALGORITHM_VERSION,
    poolVersion: POOL_VERSION,
    poolId: pool.id,
    times,
    payType: selection.payType,
    costAmount: selection.costAmount,
    cards,
    pity: toDrawPity(nextPity),
    currency: currencySnapshot(),
    consumeWarn: warnResult.warn,
    queued: false,
    createdAt: at,
  })

  // ---- 弱网场景：先返回 PENDING，1.5s 后 U08 才能查到 DONE（结果已算好，只是不立刻给）
  const idem: IdemEntry = {
    state: scenario === 'weak-net' ? 'PENDING' : 'DONE',
    batchId,
    payType: selection.payType,
    preDeductAmount,
    preDeducted: preDeductAmount > 0,
    estimatedDoneInMs: scenario === 'weak-net' ? WEAK_NET_READY_MS : 0,
    failReason: null,
    readyAt: at + WEAK_NET_READY_MS,
    payload,
  }
  store.idem[requestId] = idem

  if (idem.state === 'PENDING') {
    return {
      code: ERROR_CODE.DRAW_PENDING,
      message: '抽卡结果确认中',
      data: DrawRequestStatusSchema.parse({
        state: 'PENDING',
        requestId,
        batchId: null,
        cards: null,
        pity: null,
        currency: null,
        preDeductAmount,
        preDeducted: idem.preDeducted,
        payType: selection.payType,
        estimatedDoneInMs: WEAK_NET_READY_MS,
        failReason: null,
      }),
      traceId: `mock-${requestId}`,
      serverTime: at,
    }
  }

  return ok(payload, at)
}

/** 任务进度推进（完成即 completed，领取在 U21） */
function bumpTask(taskId: string, at: number): void {
  const store = getStore()
  const row = store.tasks[taskId]
  if (!row) return
  row.progress = Math.min(row.target, row.progress + 1)
  if (row.progress >= row.target && row.completedAt === null) row.completedAt = at
}

/** U07 批次详情 / 结果回查 */
export function drawBatch(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const batch = store.batches.find((item) => item.batchId === request.params.batchId)
  if (!batch) return fail(ERROR_CODE.NOT_FOUND, at)
  const pool = findPool(batch.poolId)
  const pityGroup = pool?.pityGroup ?? 'limited_s1'
  const pityState = store.pity[pityGroup] ?? createPityState(pityGroup, pool?.totalLimit ?? 0)
  const data = DrawBatchSchema.parse({
    batchId: batch.batchId,
    poolId: batch.poolId,
    poolName: pool?.name ?? batch.poolId,
    times: batch.times,
    payType: batch.payType,
    costAmount: batch.costAmount,
    raritySummary: batch.raritySummary,
    cards: batch.cards,
    pity: toDrawPity(pityState),
    createdAt: batch.createdAt,
  })
  return ok(data, at)
}

/** U08 弱网回查：**只读**幂等键状态，绝不触发新抽卡（01 §5.2.2 硬约束） */
export function drawRequestStatus(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const requestId = request.params.requestId ?? ''
  const entry = store.idem[requestId]

  if (!entry) {
    return ok(
      DrawRequestStatusSchema.parse({
        state: 'FAILED',
        requestId,
        batchId: null,
        cards: null,
        pity: null,
        currency: null,
        preDeductAmount: 0,
        preDeducted: false,
        payType: null,
        estimatedDoneInMs: null,
        failReason: 'NOT_FOUND',
      }),
      at,
    )
  }

  if (entry.state === 'PENDING' && at >= entry.readyAt) {
    entry.state = 'DONE'
  }

  if (entry.state === 'DONE') {
    /**
     * ★ 不能直接 `return ok(entry.payload)`。
     *
     * `entry.payload` 是 **U06 的 `DrawExecuteResult`**（含 algorithmVersion / consumeWarn / queued…），
     * 而 U08 的契约是 `DrawRequestStatus`（含 state / requestId / preDeduct* / failReason…）。
     * 两者字段集不同，直接把前者塞进后者会 `ZodError: Required at "state"`，
     * 表现为弱网回查永远 500 —— 也就是"钱可能花了但用户永远看不到结果"。
     *
     * 所以这里必须**显式逐字段映射**成 U08 的形状；payload 解析失败则降级为
     * `cards/pity/currency = null`（状态仍是 DONE，前端据 batchId 走 U07 补拉），
     * 绝不让回查链路抛异常。
     */
    const replay = DrawExecuteResultSchema.safeParse(entry.payload)
    return ok(
      DrawRequestStatusSchema.parse({
        state: 'DONE',
        requestId,
        batchId: entry.batchId,
        cards: replay.success ? replay.data.cards : null,
        pity: replay.success ? replay.data.pity : null,
        currency: replay.success ? replay.data.currency : null,
        preDeductAmount: entry.preDeductAmount,
        preDeducted: entry.preDeducted,
        payType: entry.payType,
        estimatedDoneInMs: 0,
        failReason: null,
      }),
      at,
    )
  }

  return ok(
    DrawRequestStatusSchema.parse({
      state: entry.state,
      requestId,
      batchId: null,
      cards: null,
      pity: null,
      currency: null,
      preDeductAmount: entry.preDeductAmount,
      preDeducted: entry.preDeducted,
      payType: entry.payType,
      estimatedDoneInMs: Math.max(0, entry.readyAt - at),
      failReason: entry.failReason,
    }),
    at,
  )
}
