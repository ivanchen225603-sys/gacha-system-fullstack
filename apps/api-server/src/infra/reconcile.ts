/**
 * 数据一致性对账（余额 / 流水 / 批次 / 记录 / 保底 / 幂等）。
 *
 * ## 为什么需要它
 *
 * 项目里所有"钱"的写入都收敛在 `AssetService.grant/deduct`（它们内部自动写一条流水），
 * 抽卡结算又在同一个 PG 事务里写钱包 + 保底 + 幂等 + 记录 + outbox。
 * 但"我用了事务"是**实现声明**，"数据没漂"是**事实主张**——两者之间需要一条可执行的证据。
 * 这个模块就是那条证据：它只读、不改数据，跑一遍给出 PASS/FAIL 与差额明细。
 *
 * ## 为什么不用「钱包 == 流水求和」这个最直觉的判据
 *
 * 种子（`seed.ts`）直接给演示账号写 `wallet.diamond = 1200`，**没有对应流水**，
 * 所以"钱包 == Σ changeAmount"对种子用户天然不成立（差一个期初余额）。
 * 与其引入"期初余额表"（会污染业务模型），不如换成两个**不需要基线**的判据：
 *
 *   1. **流水链递推**：按时间序，`balanceAfter[i] == balanceAfter[i-1] + changeAmount[i]`。
 *      期初是多少无所谓，链必须自洽。
 *   2. **钱包终值**：只要该用户有流水，钱包余额必须等于最后一条流水的 `balanceAfter`。
 *
 * 这两条能抓住真正的事故：绕过 `AssetService` 直接改 `wallet.diamond`、并发下丢更新、
 * 事务回滚后流水与余额不一致。
 *
 * ⚠️ **已知盲区（必须知道）**：没有任何流水的币种无法校验终值——例如种子直接写入的
 * 期初钻石、或一张从未被动用过的抽卡券。这不是实现缺陷，而是"没有参照物"的信息论限制。
 * 对账报告里 `wallet.terminal` 的 detail 会写明比较了多少个账户币种，便于判断覆盖率。
 * 生产上想覆盖这类余额，只能在钱包表加 `version` 列并用乐观锁校验，属于改模型，本工具不做。
 *
 * ## 两种数据来源
 *
 * - `snapshotFromPg(pool)`：**全表聚合**，是权威口径。生产对账走这条。
 * - `snapshotFromMemory(store)`：读进程内 `MemoryStore`，用于单元测试与本地演示。
 *
 * ⚠️ 不要把内存快照当生产对账：PG 驱动为了控制内存只装载 `PG_HISTORY_LIMIT` 条
 * 最近流水/记录/批次（见 `pg/tables.ts` 的 `limited: true`），
 * 而 `draw_record` 与 `draw_batch` 的装载条数不同 → 批次抽数校验会假失败。
 * PG 路径因此刻意用 SQL 聚合而不是复用内存快照。
 */
import type pg from 'pg'
import { POOLS } from '@aichar/game-config'
import type { MemoryStore } from './store.js'

// -----------------------------------------------------------------------------
// 快照：驱动无关的只读视图
// -----------------------------------------------------------------------------

export interface WalletRow {
  userId: string
  diamond: number
  ticket: number
  dust: number
}

export interface LedgerRow {
  userId: string
  currency: number
  changeAmount: number
  balanceAfter: number
  /** 以下三项只用于失败诊断（"这条流水是哪来的"），不参与判定 */
  bizType?: string
  refId?: string | null
  createdAt?: number
}

export interface BatchRow {
  batchId: string
  userId: string
  requestId: string
  times: number
}

export interface RecordRow {
  recordId: string
  userId: string
  batchId: string
  poolId: string
}

export interface PityRow {
  userId: string
  pityGroup: string
  totalDrawCount: number
}

export interface ReconcileSnapshot {
  /** 数据来源标识，写进报告 */
  source: 'pg' | 'memory'
  wallets: WalletRow[]
  /** 必须按「用户 → 货币 → 时间」有序，流水链校验依赖它 */
  ledger: LedgerRow[]
  batches: BatchRow[]
  records: RecordRow[]
  pity: PityRow[]
  /** 未投递的 outbox 事件数（设计上没有 relay，只做观测） */
  outboxPending: number
}

// -----------------------------------------------------------------------------
// 报告结构
// -----------------------------------------------------------------------------

export type CheckStatus = 'pass' | 'fail' | 'skip'

export interface ReconcileCheck {
  /** 机器可读 id（进 CI 日志/告警用） */
  id: string
  title: string
  status: CheckStatus
  /** 一句话结论 */
  detail: string
  /** 失败样本，最多 `MAX_SAMPLES` 条 */
  samples: string[]
}

export interface ReconcileReport {
  source: ReconcileSnapshot['source']
  generatedAt: number
  ok: boolean
  checks: ReconcileCheck[]
  stats: Record<string, number>
}

/** 失败样本上限：对账要能定位，但不要把终端刷爆 */
export const MAX_SAMPLES = 5

const CURRENCY_NAME: Record<number, string> = { 1: '钻石', 2: '抽卡券', 3: '星尘' }
const currencyName = (currency: number): string => CURRENCY_NAME[currency] ?? `货币#${currency}`

/** 池 → 保底共享组。未知池（脏数据/已下架）回落到池 id 本身，避免静默算错 */
const PITY_GROUP_OF_POOL = new Map<string, string>(POOLS.map((pool) => [pool.id, pool.pityGroup]))
const pityGroupOfPool = (poolId: string): string => PITY_GROUP_OF_POOL.get(poolId) ?? poolId

function check(
  id: string,
  title: string,
  status: CheckStatus,
  detail: string,
  samples: string[] = [],
): ReconcileCheck {
  return { id, title, status, detail, samples: samples.slice(0, MAX_SAMPLES) }
}

// -----------------------------------------------------------------------------
// 校验主体（纯函数：只吃快照，不碰 IO）
// -----------------------------------------------------------------------------

/**
 * 跑全部一致性校验。
 *
 * @returns `ok === true` 表示**没有 fail**（skip 不算失败）。
 */
export function checkReconcile(snapshot: ReconcileSnapshot): ReconcileReport {
  const checks: ReconcileCheck[] = [
    checkLedgerChain(snapshot),
    checkWalletTerminal(snapshot),
    checkWalletNonNegative(snapshot),
    checkBatchRecordCount(snapshot),
    checkPityDrawCount(snapshot),
    checkRecordBatchRef(snapshot),
    checkBatchIdempotency(snapshot),
  ]

  const stats: Record<string, number> = {
    wallets: snapshot.wallets.length,
    ledgerRows: snapshot.ledger.length,
    batches: snapshot.batches.length,
    records: snapshot.records.length,
    pityGroups: snapshot.pity.length,
    outboxPending: snapshot.outboxPending,
  }

  return {
    source: snapshot.source,
    generatedAt: Date.now(),
    ok: checks.every((item) => item.status !== 'fail'),
    checks,
    stats,
  }
}

/**
 * C1 · 流水链递推：`balanceAfter[i] == balanceAfter[i-1] + changeAmount[i]`。
 *
 * 只看相邻两条，因此不需要知道期初余额。快照的 `ledger` 必须已按
 * 「用户 → 货币 → 时间」排好序（两个 snapshot 构建器都保证了这一点）。
 */
function checkLedgerChain(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.ledger.length < 2) {
    return check('ledger.chain', '流水链递推', 'skip', '流水不足两条，无法校验递推')
  }
  const samples: string[] = []
  let rows = 0
  let prev: LedgerRow | null = null
  for (const row of snapshot.ledger) {
    const sameStream =
      prev !== null && prev.userId === row.userId && prev.currency === row.currency
    if (sameStream && prev) {
      const expected = prev.balanceAfter + row.changeAmount
      if (expected !== row.balanceAfter) {
        samples.push(
          `${row.userId} ${currencyName(row.currency)}：期望 ${expected}，实际 ${row.balanceAfter}` +
            `（前一条 ${prev.balanceAfter}，本条变动 ${row.changeAmount}）`,
        )
      }
      rows++
    }
    prev = row
  }
  return check(
    'ledger.chain',
    '流水链递推（balanceAfter 前后衔接）',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 处断链` : `${rows} 条流水衔接一致`,
    samples,
  )
}

/**
 * C2 · 钱包终值：有流水的用户，钱包余额必须等于最后一条流水的 `balanceAfter`。
 *
 * 没有流水的用户（纯种子账号）跳过——它们的余额没有流水可对照，
 * 这是种子设计的既定事实，不是不一致。
 */
function checkWalletTerminal(snapshot: ReconcileSnapshot): ReconcileCheck {
  const lastRowByStream = new Map<string, LedgerRow>()
  for (const row of snapshot.ledger) {
    lastRowByStream.set(`${row.userId}:${row.currency}`, row)
  }
  if (lastRowByStream.size === 0) {
    return check('wallet.terminal', '钱包终值 = 最后一条流水余额', 'skip', '没有任何流水，无法校验')
  }
  const samples: string[] = []
  let compared = 0
  for (const wallet of snapshot.wallets) {
    const balanceOf: Record<number, number> = {
      1: wallet.diamond,
      2: wallet.ticket,
      3: wallet.dust,
    }
    for (const currency of [1, 2, 3]) {
      const last = lastRowByStream.get(`${wallet.userId}:${currency}`)
      if (!last) continue
      compared++
      if (balanceOf[currency] !== last.balanceAfter) {
        // 失败样本必须能自解释：光给"钱包 0 / 流水 1"没法查，要带上最后这条流水是什么业务
        samples.push(
          `${wallet.userId} ${currencyName(currency)}：钱包 ${balanceOf[currency]}，末条流水 ${last.balanceAfter}` +
            `（bizType=${last.bizType ?? '?'} refId=${last.refId ?? 'null'} 变动=${last.changeAmount}）`,
        )
      }
    }
  }
  return check(
    'wallet.terminal',
    '钱包终值 = 最后一条流水余额',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 个币种余额与流水不一致` : `${compared} 个账户币种一致`,
    samples,
  )
}

/** C3 · 余额非负（PG 有 CHECK 约束兜底；内存驱动没有，这里补上） */
function checkWalletNonNegative(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.wallets.length === 0) {
    return check('wallet.nonneg', '余额非负', 'skip', '没有钱包可校验')
  }
  const samples: string[] = []
  for (const wallet of snapshot.wallets) {
    for (const [currency, value] of [
      [1, wallet.diamond],
      [2, wallet.ticket],
      [3, wallet.dust],
    ] as const) {
      if (value < 0) {
        samples.push(`${wallet.userId} ${currencyName(currency)} = ${value}`)
      }
    }
  }
  return check(
    'wallet.nonneg',
    '余额非负',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 处负余额` : `${snapshot.wallets.length} 个钱包均非负`,
    samples,
  )
}

/**
 * C4 · 批次抽数 = 记录数。
 *
 * 抽卡结算在同一事务里写 `draw_batch` 与 `draw_record`，两者数量必须相等；
 * 不等说明事务被拆开了、或记录写入被吞了（后者会让用户"花了钱没出卡"）。
 */
function checkBatchRecordCount(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.batches.length === 0) {
    return check('batch.recordCount', '批次抽数 = 记录数', 'skip', '没有抽卡批次')
  }
  const countByBatch = new Map<string, number>()
  for (const record of snapshot.records) {
    countByBatch.set(record.batchId, (countByBatch.get(record.batchId) ?? 0) + 1)
  }
  const samples: string[] = []
  let compared = 0
  for (const batch of snapshot.batches) {
    const actual = countByBatch.get(batch.batchId) ?? 0
    compared++
    if (actual !== batch.times) {
      samples.push(`${batch.batchId}（${batch.userId}）：times=${batch.times}，记录数=${actual}`)
    }
  }
  return check(
    'batch.recordCount',
    '批次抽数 = 记录数',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 个批次记录数不符` : `${compared} 个批次数量一致`,
    samples,
  )
}

/**
 * C5 · 保底计数 = 该共享组的实际抽数。
 *
 * `pity.totalDrawCount` 按**保底共享组**累计（多个池可共享一组），
 * 所以要先把记录的 `poolId` 映射回 `pityGroup` 再比。映射来自 `@aichar/game-config`，
 * 不在对账里手抄一份——否则改配置后对账会自己骗自己。
 */
function checkPityDrawCount(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.pity.length === 0) {
    return check('pity.drawCount', '保底计数 = 共享组实际抽数', 'skip', '没有保底状态')
  }
  const countByGroup = new Map<string, number>()
  for (const record of snapshot.records) {
    const key = `${record.userId}:${pityGroupOfPool(record.poolId)}`
    countByGroup.set(key, (countByGroup.get(key) ?? 0) + 1)
  }
  const samples: string[] = []
  let compared = 0
  for (const pity of snapshot.pity) {
    const actual = countByGroup.get(`${pity.userId}:${pity.pityGroup}`) ?? 0
    compared++
    if (actual !== pity.totalDrawCount) {
      samples.push(
        `${pity.userId} 组 ${pity.pityGroup}：pity=${pity.totalDrawCount}，记录数=${actual}`,
      )
    }
  }
  return check(
    'pity.drawCount',
    '保底计数 = 共享组实际抽数',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 个保底组计数不符` : `${compared} 个保底组一致`,
    samples,
  )
}

/** C6 · 引用完整性：每条抽卡记录都能找到所属批次，且用户一致 */
function checkRecordBatchRef(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.records.length === 0) {
    return check('record.batchRef', '抽卡记录能追到批次', 'skip', '没有抽卡记录')
  }
  const batchById = new Map(snapshot.batches.map((batch) => [batch.batchId, batch]))
  const samples: string[] = []
  for (const record of snapshot.records) {
    const batch = batchById.get(record.batchId)
    if (!batch) {
      samples.push(`${record.recordId}：批次 ${record.batchId} 不存在`)
      continue
    }
    if (batch.userId !== record.userId) {
      samples.push(`${record.recordId}：记录属于 ${record.userId}，批次属于 ${batch.userId}`)
    }
  }
  return check(
    'record.batchRef',
    '抽卡记录能追到批次',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 条记录引用异常` : `${snapshot.records.length} 条记录引用正常`,
    samples,
  )
}

/**
 * C7 · 幂等闸门没被击穿：同一用户的同一 `requestId` 只能有一条批次。
 *
 * 这是"连点十次不会扣十次"的最终事实依据——四层幂等里
 * `uk_batch_idem` 唯一索引负责这一条，内存驱动靠 `idem` 集合。
 * 对账独立复核它，而不是相信索引还在。
 */
function checkBatchIdempotency(snapshot: ReconcileSnapshot): ReconcileCheck {
  if (snapshot.batches.length === 0) {
    return check('batch.idempotency', '同用户同 requestId 只有一条批次', 'skip', '没有抽卡批次')
  }
  const seen = new Map<string, string>()
  const samples: string[] = []
  for (const batch of snapshot.batches) {
    if (!batch.requestId) continue
    const key = `${batch.userId}:${batch.requestId}`
    const existing = seen.get(key)
    if (existing) {
      samples.push(`${batch.userId} requestId=${batch.requestId}：${existing} 与 ${batch.batchId} 重复`)
    } else {
      seen.set(key, batch.batchId)
    }
  }
  return check(
    'batch.idempotency',
    '同用户同 requestId 只有一条批次',
    samples.length ? 'fail' : 'pass',
    samples.length ? `${samples.length} 处幂等键重复` : `${seen.size} 个幂等键唯一`,
    samples,
  )
}

// -----------------------------------------------------------------------------
// 快照构建器
// -----------------------------------------------------------------------------

/** 内存仓库快照（仅用于单元测试/本地演示；受 `PG_HISTORY_LIMIT` 影响，不要用于生产对账） */
export function snapshotFromMemory(store: MemoryStore): ReconcileSnapshot {
  const wallets: WalletRow[] = [...store.wallets.values()].map((wallet) => ({
    userId: wallet.userId,
    diamond: wallet.diamond,
    ticket: wallet.ticket,
    dust: wallet.dust,
  }))

  // 内存里的 `ledger/records/batches` 都是 **新在前**（unshift），
  // 校验需要时间正序 → reverse。同毫秒的写入靠数组顺序表达先后，反转后正好还原。
  const ledger: LedgerRow[] = [...store.ledger].reverse().map((row) => ({
    userId: row.userId,
    currency: row.currency,
    changeAmount: row.changeAmount,
    balanceAfter: row.balanceAfter,
    bizType: row.bizType,
    refId: row.refId,
    createdAt: row.createdAt,
  }))

  const batches: BatchRow[] = [...store.batches].reverse().map((row) => ({
    batchId: row.batchId,
    userId: row.userId,
    requestId: row.requestId,
    times: row.times,
  }))

  const records: RecordRow[] = [...store.records].reverse().map((row) => ({
    recordId: row.recordId,
    userId: row.userId,
    batchId: row.batchId,
    poolId: row.poolId,
  }))

  const pity: PityRow[] = [...store.pity.values()].map((row) => ({
    userId: row.userId,
    pityGroup: row.pityGroup,
    totalDrawCount: row.totalDrawCount,
  }))

  return { source: 'memory', wallets, ledger, batches, records, pity, outboxPending: 0 }
}

/** PG 大整数/聚合结果可能以字符串返回，统一转 number */
function num(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return Number(value)
  return 0
}

/**
 * PG 全表快照（权威口径）。
 *
 * 刻意用 SQL 聚合/全表读，不读 `MemoryStore`：PG 驱动为控内存只装载最近 N 条
 * （`pg/tables.ts` 的 `limited`），用它做对账会得到假失败。
 */
export async function snapshotFromPg(pool: pg.Pool): Promise<ReconcileSnapshot> {
  const walletRes = await pool.query<{ user_id: string; diamond: string; ticket: string; dust: string }>(
    'SELECT user_id, diamond, ticket, dust FROM user_wallet',
  )
  const ledgerRes = await pool.query<{
    user_id: string
    currency: number
    change_amount: string
    balance_after: string
    biz_type: string | null
    ref_id: string | null
    created_at: string | null
  }>(
    // ord 是 BIGSERIAL 插入序，比 created_at 更可靠（同毫秒写入也能定序）
    'SELECT user_id, currency, change_amount, balance_after, biz_type, ref_id, created_at FROM user_currency_log ORDER BY user_id, currency, ord',
  )
  const batchRes = await pool.query<{
    batch_id: string
    user_id: string
    request_id: string | null
    times: number
  }>('SELECT batch_id, user_id, request_id, times FROM draw_batch')
  const recordRes = await pool.query<{
    record_id: string
    user_id: string
    batch_id: string
    pool_id: string
  }>('SELECT record_id, user_id, batch_id, pool_id FROM draw_record')
  const pityRes = await pool.query<{
    user_id: string
    pity_group: string
    total_draw_count: number
  }>('SELECT user_id, pity_group, total_draw_count FROM user_pity_state')
  const outboxRes = await pool.query<{ pending: string }>(
    'SELECT count(*)::text AS pending FROM event_outbox WHERE published_at IS NULL',
  )

  return {
    source: 'pg',
    wallets: walletRes.rows.map((row) => ({
      userId: row.user_id,
      diamond: num(row.diamond),
      ticket: num(row.ticket),
      dust: num(row.dust),
    })),
    ledger: ledgerRes.rows.map((row) => ({
      userId: row.user_id,
      currency: num(row.currency),
      changeAmount: num(row.change_amount),
      balanceAfter: num(row.balance_after),
      bizType: row.biz_type ?? undefined,
      refId: row.ref_id,
      createdAt: row.created_at === null ? undefined : num(row.created_at),
    })),
    batches: batchRes.rows.map((row) => ({
      batchId: row.batch_id,
      userId: row.user_id,
      requestId: row.request_id ?? '',
      times: num(row.times),
    })),
    records: recordRes.rows.map((row) => ({
      recordId: row.record_id,
      userId: row.user_id,
      batchId: row.batch_id,
      poolId: row.pool_id,
    })),
    pity: pityRes.rows.map((row) => ({
      userId: row.user_id,
      pityGroup: row.pity_group,
      totalDrawCount: num(row.total_draw_count),
    })),
    outboxPending: num(outboxRes.rows[0]?.pending ?? 0),
  }
}

// -----------------------------------------------------------------------------
// 文本渲染（CLI 与 CI 日志共用，保证两边看到的是同一份结论）
// -----------------------------------------------------------------------------

const STATUS_MARK: Record<CheckStatus, string> = { pass: 'PASS', fail: 'FAIL', skip: 'SKIP' }

export function renderReconcileReport(report: ReconcileReport): string {
  const lines: string[] = []
  const when = new Date(report.generatedAt).toISOString()
  lines.push(`对账报告 · source=${report.source} · ${when}`)
  lines.push('='.repeat(72))
  for (const item of report.checks) {
    lines.push(`[${STATUS_MARK[item.status]}] ${item.id.padEnd(20)} ${item.title}`)
    lines.push(`         ${item.detail}`)
    for (const sample of item.samples) lines.push(`         - ${sample}`)
  }
  lines.push('-'.repeat(72))
  const statLine = Object.entries(report.stats)
    .map(([key, value]) => `${key}=${value}`)
    .join('  ')
  lines.push(statLine)
  lines.push(report.ok ? '结论：PASS（没有检测到不一致）' : '结论：FAIL（存在不一致，见上）')
  return lines.join('\n')
}
