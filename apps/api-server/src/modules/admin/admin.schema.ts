/**
 * 后台契约（B01~B17）。
 *
 * 为什么不放进 `packages/shared/schema`：那一层是**三端用户端**的契约真源，
 * 每加一个字段都要同步维护三端类型；后台只有 `admin-web` 一个消费方，且
 * 字段偏"表格 + 表单"，与用户端 DTO 形状差异很大。放在模块内更内聚，
 * 等后台前端定型后再考虑上移。
 *
 * 命名沿用前端 camelCase，DB 层再转 snake_case（与用户端同一套约定）。
 */
import { z } from 'zod'
import { CardStyleSchema, RaritySchema } from '@aichar/shared/types'

const zId = z.string().min(1)
const zTs = z.number().int().nonnegative()
const zRate = z.number().min(0).max(1)

// ---------------------------------------------------------------------------
// B01 后台登录
// ---------------------------------------------------------------------------

export const AdminLoginRequestSchema = z.object({
  username: z.string().min(2),
  password: z.string().min(4),
  /** 可选 MFA 验证码（首版只校验"是否传了"，不做真校验） */
  mfaCode: z.string().optional(),
})

export const AdminAccountSchema = z.object({
  adminId: zId,
  username: z.string().min(1),
  nickname: z.string(),
  role: z.string().min(1),
  permissions: z.array(z.string()),
})

export const AdminLoginResultSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
  admin: AdminAccountSchema,
})

// ---------------------------------------------------------------------------
// B02 卡池 CRUD
// ---------------------------------------------------------------------------

export const PoolStatusValueSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])

export const AdminPoolSchema = z.object({
  id: zId,
  code: z.string().min(1),
  name: z.string().min(1),
  type: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  pityGroup: z.string().min(1),
  startAt: zTs.nullable(),
  endAt: zTs.nullable(),
  totalLimit: z.number().int().nonnegative(),
  dailyLimit: z.number().int().nonnegative(),
  hasFree: z.boolean(),
  hasUp: z.boolean(),
  costSingle: z.number().int().nonnegative(),
  costTen: z.number().int().nonnegative(),
  costType: z.union([z.literal(1), z.literal(2)]),
  ruleVersion: z.string().min(1),
  up5: z.array(zId),
  up4: z.array(zId),
  off5: z.array(zId),
  pool5: z.array(zId),
  pool4: z.array(zId),
  pool3: z.array(zId),
  /** N（2 星）档卡池 */
  pool2: z.array(zId),
  /** 0 草稿 / 1 灰度 / 2 上线 / 3 下线 / 4 归档 */
  status: PoolStatusValueSchema,
  coverUrl: z.string(),
  tagline: z.string(),
  desc: z.string(),
  shareWith: z.string(),
  sortWeight: z.number().int(),
  /** 配置版本（发布时自增） */
  version: z.number().int().positive(),
  updatedAt: zTs,
  updatedBy: z.string(),
})

export const AdminPoolListSchema = z.object({
  list: z.array(AdminPoolSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
})

export const AdminPoolUpsertSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  type: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  pityGroup: z.string().min(1),
  startAt: zTs.nullable().optional(),
  endAt: zTs.nullable().optional(),
  totalLimit: z.number().int().nonnegative().optional(),
  dailyLimit: z.number().int().nonnegative().optional(),
  hasFree: z.boolean().optional(),
  hasUp: z.boolean().optional(),
  costSingle: z.number().int().nonnegative().optional(),
  costTen: z.number().int().nonnegative().optional(),
  costType: z.union([z.literal(1), z.literal(2)]).optional(),
  ruleVersion: z.string().min(1).optional(),
  up5: z.array(zId).optional(),
  up4: z.array(zId).optional(),
  off5: z.array(zId).optional(),
  pool5: z.array(zId).optional(),
  pool4: z.array(zId).optional(),
  pool3: z.array(zId).optional(),
  pool2: z.array(zId).optional(),
  coverUrl: z.string().optional(),
  tagline: z.string().optional(),
  desc: z.string().optional(),
  shareWith: z.string().optional(),
  sortWeight: z.number().int().optional(),
})

// ---------------------------------------------------------------------------
// B03 卡牌 CRUD
// ---------------------------------------------------------------------------

export const AdminCardSchema = z.object({
  id: zId,
  code: z.string().min(1),
  name: z.string().min(1),
  title: z.string(),
  rarity: RaritySchema,
  series: z.string(),
  attr: z.string(),
  color: z.string().min(1),
  style: CardStyleSchema,
  tagline: z.string(),
  description: z.string(),
  imageUrl: z.string(),
  thumbUrl: z.string(),
  rarityEffect: z.number().int().positive(),
  isLimited: z.boolean(),
  totalStock: z.number().int().nonnegative(),
})

export const AdminCardListSchema = z.object({
  list: z.array(AdminCardSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
})

// ---------------------------------------------------------------------------
// B04 保底规则 CRUD
// ---------------------------------------------------------------------------

export const AdminRuleSchema = z.object({
  id: zId,
  ruleVersion: z.string().min(1),
  hardRarity: RaritySchema,
  hardAt: z.number().int().positive(),
  softRarity: RaritySchema,
  softStartAt: z.number().int().positive(),
  stepPerDraw: zRate,
  baseRate5: zRate,
  baseRate4: zRate,
  baseRate3: zRate,
  srInterval: z.number().int().positive(),
  srIntervalMinRarity: RaritySchema,
  upRate: zRate,
  upMissThreshold: z.number().int().nonnegative(),
  /** 0 草稿 / 2 生效 / 4 归档（与 card_pool.status 同口径） */
  status: PoolStatusValueSchema,
  updatedAt: zTs,
  updatedBy: z.string(),
})

export const AdminRuleListSchema = z.object({
  list: z.array(AdminRuleSchema),
  /** 当前线上生效版本（`card_pool.rule_version` 指向它） */
  effectiveVersion: z.string().min(1),
})

export const AdminRuleUpsertSchema = z.object({
  ruleVersion: z.string().min(1),
  hardRarity: RaritySchema.optional(),
  hardAt: z.number().int().positive().optional(),
  softRarity: RaritySchema.optional(),
  softStartAt: z.number().int().positive().optional(),
  stepPerDraw: zRate.optional(),
  baseRate5: zRate.optional(),
  baseRate4: zRate.optional(),
  baseRate3: zRate.optional(),
  srInterval: z.number().int().positive().optional(),
  srIntervalMinRarity: RaritySchema.optional(),
  upRate: zRate.optional(),
  upMissThreshold: z.number().int().nonnegative().optional(),
})

// ---------------------------------------------------------------------------
// B05 权重 / B06 排期
// ---------------------------------------------------------------------------

export const WeightEntrySchema = z.object({
  cardId: zId,
  /** 卡池内权重（整数，同一稀有度内归一化） */
  weight: z.number().int().min(0),
  /** 5 UP / 4 UP / 5 常驻 / 4 常驻 / 3 常驻 */
  group: z.enum(['up5', 'up4', 'off5', 'pool5', 'pool4', 'pool3']),
})

export const AdminWeightsRequestSchema = z.object({
  entries: z.array(WeightEntrySchema).min(1).max(2000),
  reason: z.string().optional(),
})

export const AdminWeightsResultSchema = z.object({
  poolId: zId,
  updated: z.number().int().nonnegative(),
  groups: z.record(z.string(), z.number().int().nonnegative()),
  version: z.number().int().positive(),
})

export const AdminScheduleRequestSchema = z.object({
  /** 多时间窗（01 §5.3 B06）；首版取第一个窗口生效，其余仅入库备查 */
  windows: z
    .array(z.object({ startAt: zTs, endAt: zTs }))
    .min(1)
    .max(20),
  timezone: z.string().optional(),
  reason: z.string().optional(),
})

export const AdminScheduleResultSchema = z.object({
  poolId: zId,
  startAt: zTs.nullable(),
  endAt: zTs.nullable(),
  windows: z.array(z.object({ startAt: zTs, endAt: zTs })),
  timezone: z.string().min(1),
  version: z.number().int().positive(),
})

// ---------------------------------------------------------------------------
// B07 规则模拟重放
// ---------------------------------------------------------------------------

export const AdminSimulateRequestSchema = z.object({
  ruleVersion: z.string().optional(),
  /** 10 万是文档默认值；上限 1000 万防止一次打爆进程 */
  sampleSize: z.number().int().min(10_000).max(10_000_000).default(100_000),
  times: z.union([z.literal(1), z.literal(10)]).default(10),
  seed: z.number().int().nonnegative().optional(),
})

export const AdminSimulateResultSchema = z.object({
  poolId: zId,
  ruleVersion: z.string().min(1),
  sampleSize: z.number().int().positive(),
  seed: z.number().int().nonnegative(),
  /** 实测出货率 */
  ssrRate: zRate,
  srRate: zRate,
  rRate: zRate,
  /** 公示的综合概率（来自 rules.rarityRates） */
  expectedSsrRate: zRate,
  expectedSrRate: zRate,
  /** |实测 − 公示|，单位是"百分点"（0.0005 = 0.05pp） */
  deviation: zRate,
  /** 发布门禁：deviation <= 0.0005（0.05pp） */
  passes: z.boolean(),
  elapsedMs: z.number().int().nonnegative(),
})

// ---------------------------------------------------------------------------
// B08 发布 / B09 版本
// ---------------------------------------------------------------------------

export const PublishActionSchema = z.enum(['DRAFT', 'GRAY', 'ONLINE', 'OFFLINE', 'ROLLBACK'])

export const AdminPublishRequestSchema = z.object({
  version: z.number().int().positive(),
  action: PublishActionSchema,
  grayRatio: z.number().int().min(0).max(100).default(0),
  reason: z.string().min(1),
  approvalId: z.string().optional(),
})

export const AdminPublishResultSchema = z.object({
  poolId: zId,
  version: z.number().int().positive(),
  action: PublishActionSchema,
  status: PoolStatusValueSchema,
  grayRatio: z.number().int().min(0).max(100),
  publishedAt: zTs,
})

export const AdminVersionItemSchema = z.object({
  version: z.number().int().positive(),
  action: PublishActionSchema,
  status: PoolStatusValueSchema,
  grayRatio: z.number().int().min(0).max(100),
  reason: z.string(),
  operator: z.string(),
  createdAt: zTs,
})

export const AdminVersionListSchema = z.object({
  poolId: zId,
  currentVersion: z.number().int().positive(),
  list: z.array(AdminVersionItemSchema),
})

// ---------------------------------------------------------------------------
// B10 流水查询 / B11 一键重放
// ---------------------------------------------------------------------------

export const AdminRecordItemSchema = z.object({
  requestId: z.string(),
  ruleVersion: z.string().nullable(),
  poolVersion: z.number().int().positive(),
  pitySnapshot: z.object({ sinceLastSsr: z.number(), sinceLastSrAbove: z.number(), upMissCount: z.number() }),
  recordId: zId,
  userId: zId,
  uid: z.string(),
  batchId: zId,
  seq: z.number().int().positive(),
  poolId: zId,
  poolName: z.string(),
  cardId: zId,
  cardName: z.string(),
  rarity: RaritySchema,
  isUp: z.boolean(),
  isPityTriggered: z.boolean(),
  pityType: z.number().int(),
  drawIndex: z.number().int().nonnegative(),
  createdAt: zTs,
})

export const AdminRecordListSchema = z.object({
  list: z.array(AdminRecordItemSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  total: z.number().int().nonnegative(),
})

export const AdminReplayResultSchema = z.object({
  ruleVersion: z.string().nullable(),
  configurationSource: z.enum(['recorded-snapshot', 'legacy-static-fixture']),
  recordId: zId,
  batchId: zId,
  /** 一致 = 重放的 raritySeq 与落库完全相等 */
  consistent: z.boolean(),
  seed: z.number().int().nonnegative(),
  algorithmVersion: z.string().min(1),
  poolVersion: z.number().int().positive(),
  /** 落库事实 */
  storedSeq: z.array(z.number().int()),
  /** 重放结果 */
  replayedSeq: z.array(z.number().int()),
  /** 差异明细（逐抽） */
  diffs: z.array(
    z.object({
      seq: z.number().int().positive(),
      stored: z.number().int().nullable(),
      replayed: z.number().int().nullable(),
    }),
  ),
  replayedAt: zTs,
})

// ---------------------------------------------------------------------------
// B12 库存 / B13 调整
// ---------------------------------------------------------------------------

export const AdminStockItemSchema = z.object({
  poolId: zId,
  poolName: z.string(),
  cardId: zId,
  cardName: z.string(),
  rarity: RaritySchema,
  totalStock: z.number().int().nonnegative(),
  /** 已发放数量（按落库记录统计） */
  issued: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
})

export const AdminStockListSchema = z.object({
  list: z.array(AdminStockItemSchema),
})

export const AdminStockAdjustRequestSchema = z.object({
  /** 正数补货、负数扣减 */
  delta: z.number().int(),
  reason: z.string().min(1),
  /** 二次审批单号（01 §5.3 B13 要求审计 + 二次审批） */
  approvalId: z.string().min(1),
})

export const AdminStockAdjustResultSchema = z.object({
  poolId: zId,
  cardId: zId,
  totalStock: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  adjustedAt: zTs,
})

// ---------------------------------------------------------------------------
// B14 看板 / B15 实时
// ---------------------------------------------------------------------------

export const AdminOverviewSchema = z.object({
  rangeDays: z.number().int().positive(),
  dau: z.number().int().nonnegative(),
  totalUsers: z.number().int().nonnegative(),
  drawBatches: z.number().int().nonnegative(),
  totalDraws: z.number().int().nonnegative(),
  ssrCount: z.number().int().nonnegative(),
  srCount: z.number().int().nonnegative(),
  ssrRate: zRate,
  srRate: zRate,
  /** 保底触发占比（isPityTriggered） */
  pityTriggerRate: zRate,
  /** 人均抽数 */
  drawsPerUser: z.number().nonnegative(),
  /** ARPU：本实现以"钻石消耗 / 活跃用户"计（无真实支付通道） */
  arpuDiamond: z.number().nonnegative(),
  revenueNote: z.string(),
  byRarity: z.object({
    r2: z.number().int(),
    r3: z.number().int(),
    r4: z.number().int(),
    r5: z.number().int(),
  }),
  byPool: z.array(
    z.object({
      poolId: zId,
      poolName: z.string(),
      draws: z.number().int().nonnegative(),
      ssr: z.number().int().nonnegative(),
    }),
  ),
})

export const AdminRealtimeSchema = z.object({
  windowSec: z.number().int().positive(),
  /** 窗口内请求数（分母，用来判断 qps/p99 是否有统计意义） */
  requests: z.number().int().nonnegative(),
  qps: z.number().nonnegative(),
  p50Ms: z.number().nullable(),
  p95Ms: z.number().nullable(),
  p99Ms: z.number().nullable(),
  maxMs: z.number().nullable(),
  totalRequests: z.number().int().nonnegative(),
  uptimeSec: z.number().int().nonnegative(),
  /** 本进程内的连接/缓存水位（内存实现下没有 Redis/DB 连接，故为 null） */
  redisWatermark: z.number().nullable(),
  dbWatermark: z.number().nullable(),
  note: z.string(),
})

// ---------------------------------------------------------------------------
// B16 审计日志
// ---------------------------------------------------------------------------

export const AuditLogItemSchema = z.object({
  logId: zId,
  operator: z.string().min(1),
  action: z.string().min(1),
  targetType: z.string().min(1),
  targetId: z.string(),
  before: z.string(),
  after: z.string(),
  reason: z.string(),
  ip: z.string(),
  createdAt: zTs,
})

export const AuditLogListSchema = z.object({
  list: z.array(AuditLogItemSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
})

// ---------------------------------------------------------------------------
// B17 RBAC
// ---------------------------------------------------------------------------

export const AdminUserSchema = z.object({
  adminId: zId,
  username: z.string().min(1),
  nickname: z.string(),
  role: z.string().min(1),
  enabled: z.boolean(),
  lastLoginAt: zTs.nullable(),
  createdAt: zTs,
})

export const AdminUserListSchema = z.object({
  list: z.array(AdminUserSchema),
})

export const AdminRoleSchema = z.object({
  role: z.string().min(1),
  name: z.string().min(1),
  permissions: z.array(z.string()),
  builtin: z.boolean(),
})

export const AdminRoleListSchema = z.object({
  list: z.array(AdminRoleSchema),
})

export const AdminUserUpsertSchema = z.object({
  username: z.string().min(2),
  nickname: z.string().optional(),
  password: z.string().min(6).optional(),
  role: z.string().min(1),
  enabled: z.boolean().optional(),
})

export const AdminRoleUpsertSchema = z.object({
  role: z.string().min(2),
  name: z.string().min(1),
  permissions: z.array(z.string()).min(1),
})

export type AdminPool = z.infer<typeof AdminPoolSchema>
export type AdminVersionItem = z.infer<typeof AdminVersionItemSchema>
export type AdminCard = z.infer<typeof AdminCardSchema>
export type AdminRule = z.infer<typeof AdminRuleSchema>
export type PublishAction = z.infer<typeof PublishActionSchema>
export type AdminAccount = z.infer<typeof AdminAccountSchema>
