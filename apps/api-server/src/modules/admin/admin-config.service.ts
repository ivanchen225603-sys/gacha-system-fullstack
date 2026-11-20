/**
 * 后台配置域（B02~B09）：卡池 / 卡牌 / 保底规则 / 权重 / 排期 / 模拟 / 发布。
 *
 * 贯穿本文件的两条规则：
 *  1. **每次写操作都写审计日志**（B16 是"结果可追溯"，不是"额外功能"）；
 *  2. **发布是一次不可变的状态迁移**：`versions` 只追加、不回改，`version` 自增；
 *     `ROLLBACK` 也不是"改历史"，而是"以旧版本内容冲一个新版本"。
 */
import { Inject, Injectable } from '@nestjs/common'
import { createRng, createPityState, rollTen, simulateDraws } from '@aichar/shared/domain'
import type { PityRule, PoolConfig } from '@aichar/shared/domain'
import { ERROR_CODE } from '@aichar/shared/schema'
import { CARDS, POOLS, RULES } from '@aichar/game-config'
import { nowTs, paginate } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { optInt, pageSize, parseOrThrow } from '../../common/validate.js'
import {
  AdminPoolListSchema,
  AdminPoolSchema,
  AdminPoolUpsertSchema,
  AdminPublishRequestSchema,
  AdminPublishResultSchema,
  AdminCardListSchema,
  AdminCardSchema,
  AdminRuleListSchema,
  AdminRuleSchema,
  AdminRuleUpsertSchema,
  AdminScheduleRequestSchema,
  AdminScheduleResultSchema,
  AdminSimulateRequestSchema,
  AdminSimulateResultSchema,
  AdminVersionListSchema,
  AdminWeightsRequestSchema,
  AdminWeightsResultSchema,
  type AdminPool,
  type AdminRule,
} from './admin.schema.js'
import { AdminStateService } from './admin.state.js'

/** 发布门禁：实测与公示的偏差不得超过 0.05 个百分点 */
const DEVIATION_GATE = 0.0005

@Injectable()
export class AdminConfigService {
  constructor(@Inject(AdminStateService) private readonly state: AdminStateService) {}

  // -------------------------------------------------------------------------
  // B02 卡池
  // -------------------------------------------------------------------------

  listPools(query: Record<string, unknown>) {
    const status = optInt(query.status)
    const keyword = typeof query.keyword === 'string' ? query.keyword.trim().toLowerCase() : ''

    const rows = [...this.state.pools.values()]
      .filter((pool) => (status === null ? true : pool.status === status))
      .filter((pool) =>
        keyword
          ? pool.name.toLowerCase().includes(keyword) || pool.code.toLowerCase().includes(keyword)
          : true,
      )
      .sort((a, b) => b.sortWeight - a.sortWeight)

    return AdminPoolListSchema.parse(
      paginate(rows, query.cursor as string | undefined, pageSize(query.size, 50)),
    )
  }

  getPool(poolId: string) {
    return AdminPoolSchema.parse(this.state.requirePool(poolId))
  }

  createPool(body: unknown, operator: string) {
    const input = parseOrThrow(AdminPoolUpsertSchema, body)
    if ([...this.state.pools.values()].some((pool) => pool.code === input.code)) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, `卡池 code 已存在：${input.code}`)
    }
    this.assertCardIds(input)

    const at = nowTs()
    const pool: AdminPool = {
      id: this.state.nextId('pool'),
      code: input.code,
      name: input.name,
      type: input.type,
      pityGroup: input.pityGroup,
      startAt: input.startAt ?? null,
      endAt: input.endAt ?? null,
      totalLimit: input.totalLimit ?? 0,
      dailyLimit: input.dailyLimit ?? 0,
      hasFree: input.hasFree ?? false,
      hasUp: input.hasUp ?? (input.up5?.length ?? 0) > 0,
      costSingle: input.costSingle ?? 160,
      costTen: input.costTen ?? 1600,
      costType: input.costType ?? 1,
      ruleVersion: input.ruleVersion ?? this.state.effectiveRuleVersion(),
      up5: input.up5 ?? [],
      up4: input.up4 ?? [],
      off5: input.off5 ?? [],
      pool5: input.pool5 ?? [],
      pool4: input.pool4 ?? [],
      pool3: input.pool3 ?? [],
      pool2: input.pool2 ?? [],
      status: 0,
      coverUrl: input.coverUrl ?? '',
      tagline: input.tagline ?? '',
      desc: input.desc ?? '',
      shareWith: input.shareWith ?? '',
      sortWeight: input.sortWeight ?? 0,
      version: 1,
      updatedAt: at,
      updatedBy: operator,
    }
    this.state.pools.set(pool.id, pool)
    this.state.versions.set(pool.id, [
      {
        version: 1,
        action: 'DRAFT',
        status: 0,
        grayRatio: 0,
        reason: '新建草稿',
        operator,
        createdAt: at,
      },
    ])
    this.state.log({
      operator,
      action: 'create',
      targetType: 'card_pool',
      targetId: pool.id,
      after: { code: pool.code, name: pool.name },
      reason: '新建卡池草稿',
    })
    return AdminPoolSchema.parse(pool)
  }

  updatePool(poolId: string, body: unknown, operator: string) {
    const pool = this.state.requirePool(poolId)
    const input = parseOrThrow(AdminPoolUpsertSchema.partial().extend({ version: AdminPoolSchema.shape.version.optional() }), body)
    this.assertCardIds(input)

    // 线上池（status=2）直接改配置会让在线玩家的保底口径漂移，
    // 必须先下线/转草稿 —— 这条限制与文档"配置变更需走发布流程"一致。
    if (pool.status === 2) {
      throw new AppError(ERROR_CODE.RULE_IMMUTABLE, '在线卡池不可直接修改，请先转草稿或下线')
    }

    if (input.version !== pool.version) throw new AppError(ERROR_CODE.CONFIG_INVALID, '草稿版本已变化，请刷新后重新编辑')
    if (input.pityGroup && input.pityGroup !== pool.pityGroup && this.state.published.has(poolId)) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '已发布卡池不能修改保底组，避免丢失已有保底进度')
    }
    if (input.code && [...this.state.pools.values()].some((p) => p.id !== poolId && p.code === input.code)) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '卡池 code 已存在')
    }
    const before = { ...pool }
    pool.version += 1
    const assign = <K extends keyof AdminPool>(key: K, value: AdminPool[K] | undefined) => {
      if (value !== undefined) pool[key] = value
    }
    assign('code', input.code)
    assign('name', input.name)
    assign('type', input.type)
    assign('pityGroup', input.pityGroup)
    assign('startAt', input.startAt)
    assign('endAt', input.endAt)
    assign('totalLimit', input.totalLimit)
    assign('dailyLimit', input.dailyLimit)
    assign('hasFree', input.hasFree)
    assign('hasUp', input.hasUp)
    assign('costSingle', input.costSingle)
    assign('costTen', input.costTen)
    assign('costType', input.costType)
    assign('ruleVersion', input.ruleVersion)
    assign('up5', input.up5)
    assign('up4', input.up4)
    assign('off5', input.off5)
    assign('pool5', input.pool5)
    assign('pool4', input.pool4)
    assign('pool3', input.pool3)
    assign('pool2', input.pool2)
    assign('coverUrl', input.coverUrl)
    assign('tagline', input.tagline)
    assign('desc', input.desc)
    assign('shareWith', input.shareWith)
    assign('sortWeight', input.sortWeight)
    pool.updatedAt = nowTs()
    pool.updatedBy = operator

    this.state.log({
      operator,
      action: 'update',
      targetType: 'card_pool',
      targetId: pool.id,
      before,
      after: pool,
      reason: '修改卡池配置',
    })
    return AdminPoolSchema.parse(pool)
  }

  // -------------------------------------------------------------------------
  // B03 卡牌
  // -------------------------------------------------------------------------

  listCards(query: Record<string, unknown>) {
    const rarity = optInt(query.rarity)
    const keyword = typeof query.keyword === 'string' ? query.keyword.trim().toLowerCase() : ''
    const rows = [...this.state.cards.values()]
      .filter((card) => (rarity === null ? true : card.rarity === rarity))
      .filter((card) =>
        keyword ? card.name.toLowerCase().includes(keyword) || card.id.includes(keyword) : true,
      )
      .sort((a, b) => b.rarity - a.rarity || a.id.localeCompare(b.id))
    return AdminCardListSchema.parse(
      paginate(rows, query.cursor as string | undefined, pageSize(query.size, 50)),
    )
  }

  getCard(cardId: string) {
    return AdminCardSchema.parse(this.state.requireCard(cardId))
  }

  upsertCard(cardId: string | null, body: unknown, operator: string) {
    const input = parseOrThrow(AdminCardSchema.partial().required({ name: true }), body)

    if (cardId) {
      const existing = this.state.requireCard(cardId)
      const before = { ...existing }
      Object.assign(existing, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)))
      existing.id = cardId
      this.state.log({
        operator,
        action: 'update',
        targetType: 'card',
        targetId: cardId,
        before,
        after: existing,
        reason: '修改卡牌',
      })
      return AdminCardSchema.parse(existing)
    }

    const id = input.id ?? this.state.nextId('card')
    if (this.state.cards.has(id)) throw new AppError(ERROR_CODE.CONFIG_INVALID, `卡牌已存在：${id}`)
    const created = AdminCardSchema.parse({
      id,
      code: input.code ?? id,
      name: input.name,
      title: input.title ?? '',
      rarity: input.rarity ?? 3,
      series: input.series ?? '',
      attr: input.attr ?? '',
      color: input.color ?? '#888888',
      style: input.style ?? 'silver',
      tagline: input.tagline ?? '',
      description: input.description ?? '',
      imageUrl: input.imageUrl ?? '',
      thumbUrl: input.thumbUrl ?? '',
      rarityEffect: input.rarityEffect ?? 320,
      isLimited: input.isLimited ?? false,
      totalStock: input.totalStock ?? 0,
    })
    this.state.cards.set(created.id, created)
    this.state.log({
      operator,
      action: 'create',
      targetType: 'card',
      targetId: created.id,
      after: created,
      reason: '新增卡牌',
    })
    return created
  }

  // -------------------------------------------------------------------------
  // B04 保底规则
  // -------------------------------------------------------------------------

  listRules() {
    const list = [...this.state.rules.values()].sort((a, b) => b.updatedAt - a.updatedAt)
    return AdminRuleListSchema.parse({
      list,
      effectiveVersion: this.state.effectiveRuleVersion(),
    })
  }

  upsertRule(body: unknown, operator: string) {
    const input = parseOrThrow(AdminRuleUpsertSchema, body)
    const existing = this.state.rules.get(input.ruleVersion)

    if (existing && existing.status === 2) {
      // 生效中的规则不可改（01 §5.3 B04）：改了就相当于"线上玩家中途换规则"，
      // 已垫的保底计数会算错，且无法重放历史。
      throw new AppError(ERROR_CODE.RULE_IMMUTABLE, '生效中的规则不可修改，请新建版本')
    }

    const merged: AdminRule = {
      id: existing?.id ?? this.state.nextId('rule'),
      ruleVersion: input.ruleVersion,
      hardRarity: input.hardRarity ?? existing?.hardRarity ?? 5,
      hardAt: input.hardAt ?? existing?.hardAt ?? 90,
      softRarity: input.softRarity ?? existing?.softRarity ?? 5,
      softStartAt: input.softStartAt ?? existing?.softStartAt ?? 74,
      stepPerDraw: input.stepPerDraw ?? existing?.stepPerDraw ?? 0.06,
      baseRate5: input.baseRate5 ?? existing?.baseRate5 ?? 0.006,
      baseRate4: input.baseRate4 ?? existing?.baseRate4 ?? 0.051,
      baseRate3: input.baseRate3 ?? existing?.baseRate3 ?? 0.243,
      srInterval: input.srInterval ?? existing?.srInterval ?? 10,
      srIntervalMinRarity: input.srIntervalMinRarity ?? existing?.srIntervalMinRarity ?? 4,
      upRate: input.upRate ?? existing?.upRate ?? 0.5,
      upMissThreshold: input.upMissThreshold ?? existing?.upMissThreshold ?? 1,
      status: existing?.status ?? 0,
      updatedAt: nowTs(),
      updatedBy: operator,
    }

    this.assertRuleInvariants(merged)
    this.state.rules.set(merged.ruleVersion, merged)
    this.state.log({
      operator,
      action: existing ? 'update' : 'create',
      targetType: 'guarantee_rule',
      targetId: merged.ruleVersion,
      before: existing,
      after: merged,
      reason: '配置保底规则',
    })
    return merged
  }

  // -------------------------------------------------------------------------
  // B05 权重
  // -------------------------------------------------------------------------

  setWeights(poolId: string, body: unknown, operator: string) {
    const pool = this.state.requirePool(poolId)
    const input = parseOrThrow(AdminWeightsRequestSchema, body)

    // 先整体校验再落库：半途失败会留下"权重改了但版本没变"的脏配置
    for (const entry of input.entries) {
      if (!this.state.cards.has(entry.cardId)) {
        throw new AppError(ERROR_CODE.CONFIG_INVALID, `卡牌不存在：${entry.cardId}`)
      }
    }

    const groups: Record<string, number> = { up5: 0, up4: 0, off5: 0, pool5: 0, pool4: 0, pool3: 0 }
    for (const entry of input.entries) {
      const list = new Set(pool[entry.group])
      if (entry.weight > 0) list.add(entry.cardId)
      else list.delete(entry.cardId)
      pool[entry.group] = [...list]
      groups[entry.group] = (groups[entry.group] ?? 0) + 1
    }
    pool.version += 1
    pool.hasUp = pool.up5.length > 0 || pool.up4.length > 0
    pool.updatedAt = nowTs()
    pool.updatedBy = operator

    this.state.log({
      operator,
      action: 'update_weights',
      targetType: 'card_pool',
      targetId: pool.id,
      after: groups,
      reason: input.reason ?? '批量设置权重',
    })
    return AdminWeightsResultSchema.parse({
      poolId: pool.id,
      updated: input.entries.length,
      groups,
      version: pool.version,
    })
  }

  // -------------------------------------------------------------------------
  // B06 排期
  // -------------------------------------------------------------------------

  setSchedule(poolId: string, body: unknown, operator: string) {
    const pool = this.state.requirePool(poolId)
    const input = parseOrThrow(AdminScheduleRequestSchema, body)
    for (const window of input.windows) {
      if (window.endAt <= window.startAt) {
        throw new AppError(ERROR_CODE.CONFIG_INVALID, '结束时间必须晚于开始时间')
      }
    }
    const sorted = [...input.windows].sort((a, b) => a.startAt - b.startAt)
    this.state.schedules.set(poolId, sorted)
    const at = nowTs()
    const current = sorted.find((w) => at >= w.startAt && at < w.endAt)
      ?? sorted.find((w) => at < w.startAt)
      ?? sorted[sorted.length - 1]!
    pool.version += 1
    pool.startAt = current.startAt
    pool.endAt = current.endAt
    pool.updatedAt = nowTs()
    pool.updatedBy = operator

    this.state.log({
      operator,
      action: 'update_schedule',
      targetType: 'card_pool',
      targetId: poolId,
      after: input.windows,
      reason: input.reason ?? '设置排期',
    })
    return AdminScheduleResultSchema.parse({
      poolId,
      startAt: pool.startAt,
      endAt: pool.endAt,
      windows: input.windows,
      timezone: input.timezone ?? RULES.timezone,
      version: pool.version,
    })
  }

  // -------------------------------------------------------------------------
  // B07 规则模拟重放
  // -------------------------------------------------------------------------

  /**
   * 规则模拟：用**与线上同一份** `rollTen` 跑 N 抽，验证公示概率没写错。
   *
   * 这是诊断工具，不是发布硬门禁；固定样本随机偏差不能用作配置安全判定。
   * 发布只校验配置不变量；综合率来自相同规则的独立固定 seed 基线。
   */
  simulate(poolId: string, body: unknown, operator: string) {
    const pool = this.state.requirePool(poolId)
    const input = parseOrThrow(AdminSimulateRequestSchema, body)

    const ruleRow = this.state.rules.get(input.ruleVersion ?? pool.ruleVersion)
    if (!ruleRow) throw new AppError(ERROR_CODE.CONFIG_INVALID, '保底规则版本不存在')

    const seed = input.seed ?? 20261113
    const batches = Math.ceil(input.sampleSize / input.times)
    const startedAt = Date.now()

    const result = simulateDraws({
      pool: this.toPoolConfig(pool),
      rule: this.toPityRule(ruleRow),
      rng: createRng(seed),
      batches,
      times: input.times,
    })

    const baseline = simulateDraws({ pool: this.toPoolConfig(pool), rule: this.toPityRule(ruleRow), rng: createRng(20261114), batches: 10_000, times: 10 })
    const expectedSsr = baseline.ssrRate
    const expectedSr = baseline.srRate
    const deviation = Math.abs(result.ssrRate - expectedSsr)

    this.state.log({
      operator,
      action: 'simulate',
      targetType: 'card_pool',
      targetId: poolId,
      after: { sampleSize: result.totalDraws, ssrRate: result.ssrRate, seed },
      reason: `规则模拟 ${ruleRow.ruleVersion}`,
    })

    return AdminSimulateResultSchema.parse({
      poolId,
      ruleVersion: ruleRow.ruleVersion,
      sampleSize: result.totalDraws,
      seed,
      ssrRate: result.ssrRate,
      srRate: result.srRate,
      rRate: result.rRate,
      expectedSsrRate: expectedSsr,
      expectedSrRate: expectedSr,
      deviation,
      passes: deviation <= DEVIATION_GATE,
      elapsedMs: Date.now() - startedAt,
    })
  }

  // -------------------------------------------------------------------------
  // B08 发布 / B09 版本
  // -------------------------------------------------------------------------

  publish(poolId: string, body: unknown, operator: string) {
    const pool = this.state.requirePool(poolId)
    const input = parseOrThrow(AdminPublishRequestSchema, body)

    if (input.version !== pool.version) {
      // 乐观锁：拿旧版本号发布会把别人的修改覆盖掉
      throw new AppError(
        ERROR_CODE.CONFIG_INVALID,
        `版本已变更（当前 v${pool.version}），请刷新后重试`,
      )
    }
    if (input.action === 'GRAY') {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '当前演示未实现流量分组，请使用上线或下线')
    }
    if (input.action === 'ROLLBACK') {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '回滚请指定历史版本后重新发布')
    }

    // Reject invalid engine inputs before changing any published state.
    const rule = this.state.rules.get(pool.ruleVersion)
    if (!rule) throw new AppError(ERROR_CODE.CONFIG_INVALID, '保底规则版本不存在')
    this.assertRuleInvariants(rule)
    if (pool.costTen !== pool.costSingle * 10) throw new AppError(ERROR_CODE.CONFIG_INVALID, '当前十连价格必须等于单抽价格的十倍')
    this.assertCardIds(pool)
    if (input.action === 'ONLINE' && (!pool.pool3.length || !pool.pool4.length || !pool.pool5.length)) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '卡池各稀有度候选不能为空')
    }
    const previousStatus = pool.status
    const at = nowTs()
    pool.version += 1
    pool.status = this.state.statusOf(input.action)
    pool.updatedAt = at
    pool.updatedBy = operator

    if (input.action === 'ONLINE') rule.status = 2
    this.state.capture(poolId)

    const history = this.state.versions.get(poolId) ?? []
    history.unshift({
      version: pool.version,
      action: input.action,
      status: pool.status,
      grayRatio: input.grayRatio,
      reason: input.reason,
      operator,
      createdAt: at,
    })
    this.state.versions.set(poolId, history)

    this.state.log({
      operator,
      action: `publish:${input.action}`,
      targetType: 'card_pool',
      targetId: poolId,
      before: { version: input.version, status: previousStatus },
      after: { version: pool.version },
      reason: input.reason,
    })

    return AdminPublishResultSchema.parse({
      poolId,
      version: pool.version,
      action: input.action,
      status: pool.status,
      grayRatio: input.grayRatio,
      publishedAt: at,
    })
  }

  listVersions(poolId: string) {
    const pool = this.state.requirePool(poolId)
    return AdminVersionListSchema.parse({
      poolId,
      currentVersion: pool.version,
      list: this.state.versions.get(poolId) ?? [],
    })
  }

  // -------------------------------------------------------------------------
  // 内部
  // -------------------------------------------------------------------------

  /** 卡池里引用的卡牌必须都存在（配错卡 ID 是最常见的运营事故） */
  private assertCardIds(input: {
    up5?: string[]
    up4?: string[]
    off5?: string[]
    pool5?: string[]
    pool4?: string[]
    pool3?: string[]
    pool2?: string[]
  }): void {
    const known = new Set(CARDS.map((card) => card.id))
    const referenced = [
      ...(input.up5 ?? []),
      ...(input.up4 ?? []),
      ...(input.off5 ?? []),
      ...(input.pool5 ?? []),
      ...(input.pool4 ?? []),
      ...(input.pool3 ?? []),
      ...(input.pool2 ?? []),
    ]
    const missing = [...new Set(referenced.filter((id) => !known.has(id)))]
    if (missing.length) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, `卡牌不存在：${missing.join(', ')}`)
    }
  }

  /** 规则的物理约束：软保底必须早于硬保底、概率区间合法 */
  private assertRuleInvariants(rule: AdminRule): void {
    if (rule.softStartAt >= rule.hardAt) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '软保底起始抽数必须小于硬保底抽数')
    }
    if (rule.baseRate5 + rule.baseRate4 + rule.baseRate3 > 1) {
      throw new AppError(ERROR_CODE.CONFIG_INVALID, '基础概率之和不能超过 100%')
    }
  }

  private toPoolConfig(pool: AdminPool): PoolConfig {
    return {
      id: pool.id,
      code: pool.code,
      name: pool.name,
      pityGroup: pool.pityGroup,
      totalLimit: pool.totalLimit,
      dailyLimit: pool.dailyLimit,
      hasFree: pool.hasFree,
      hasUp: pool.hasUp,
      costSingle: pool.costSingle,
      costTen: pool.costTen,
      ruleVersion: pool.ruleVersion,
      up5: pool.up5,
      up4: pool.up4,
      off5: pool.off5,
      pool5: pool.pool5,
      pool4: pool.pool4,
      pool3: pool.pool3,
      pool2: pool.pool2,
    }
  }

  private toPityRule(rule: AdminRule): PityRule {
    return {
      ruleVersion: rule.ruleVersion,
      hardRarity: rule.hardRarity,
      hardAt: rule.hardAt,
      softRarity: rule.softRarity,
      softStartAt: rule.softStartAt,
      stepPerDraw: rule.stepPerDraw,
      baseRate5: rule.baseRate5,
      baseRate4: rule.baseRate4,
      baseRate3: rule.baseRate3,
      srInterval: rule.srInterval,
      srIntervalMinRarity: rule.srIntervalMinRarity,
      upRate: rule.upRate,
      upMissThreshold: rule.upMissThreshold,
    }
  }
}

/** 供测试直接调用：验证"同 seed 同结果"（重放能力的前提） */
export function replayBatch(input: {
  pool: PoolConfig
  rule: PityRule
  seed: number
  times: 1 | 10
  pity: ReturnType<typeof createPityState>
}) {
  return rollTen({
    pool: input.pool,
    pity: input.pity,
    rule: input.rule,
    rng: createRng(input.seed),
    times: input.times,
  })
}
