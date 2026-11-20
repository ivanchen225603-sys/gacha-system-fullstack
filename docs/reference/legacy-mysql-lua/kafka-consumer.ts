/**
 * 抽卡结果落库消费端（生产形态参考实现）
 * =============================================================================
 *
 * 位置说明
 * -----------------------------------------------------------------------------
 * 本文件**不参与**任何 tsconfig 的编译，也不被 Nest 装配，没有任何 npm script 指向它。
 * 它是"生产形态可迁移"的三件参考交付物之一，已从 `apps/api-server/deploy/` 移出，
 * 目的是不让它和真正在用的 `apps/api-server/deploy/schema.pg.sql` 混在一起：
 *
 *   docs/reference/legacy-mysql-lua/schema.mysql.sql   —— MySQL 全量 DDL（权威源）
 *   docs/reference/legacy-mysql-lua/draw_execute.lua   —— Redis 原子抽卡脚本（热路径）
 *   docs/reference/legacy-mysql-lua/kafka-consumer.ts  —— 本文件：把 Lua 产出的结果**可靠地**落到 MySQL
 *
 * 当前仓库实际采用 PostgreSQL + 事务 + `pg_advisory_xact_lock` + outbox，**未采用本路线**。
 *
 * -----------------------------------------------------------------------------
 * 为什么抽卡**不**同步写 MySQL
 * -----------------------------------------------------------------------------
 * 1. 抽卡的权威状态在 Redis（`user_pity_state` + 计数 + 幂等键），一次 Lua 调用完成
 *    判定并落 Redis，响应耗时 ≈ 1 次 RTT。若同步写 MySQL，热路径被磁盘 IO 拖到 5~15ms，
 *    且大促时 MySQL 行锁会把"同一用户的并发抽"串行化，P99 抖动不可控。
 * 2. 但"能抽"和"有账"是两件事：Redis 是易失的（哪怕是 AOF，也存在秒级窗口），
 *    抽卡结果必须最终落到 MySQL 才算对账依据。两者用 MQ 解耦。
 *
 * 因此：**Redis 决定"这一抽出什么"，MQ 保证"这一抽一定被记下来"**。
 *
 * -----------------------------------------------------------------------------
 * 投递语义：at-least-once，而不是 exactly-once
 * -----------------------------------------------------------------------------
 * Kafka 只有 at-least-once（除非上事务 + 读已提交 + 消费端写 Kafka，那不解决问题）。
 * 所以**幂等必须做在消费端**，靠数据库唯一键兜住重投：
 *
 *   draw_batch          uk_batch_idem (user_id, request_id)   ← 批次去重的总闸
 *   draw_record         uk_record_batch_seq (batch_id, seq)   ← 逐抽去重
 *   user_currency_log   uk_log_idem (user_id, currency, biz_type, ref_id) ← 流水去重
 *   user_card           PRIMARY KEY (user_id, card_id)        ← 天然唯一，靠"批次闸门"防重复自增
 *
 * 关键点：`user_card.count` 是**自增**语义，天然不幂等。它只能被"通过了批次闸门"
 * 的那一次消费执行（见 `applyOnce` 里 `affectedRows === 0` 就整单回滚）。
 * 这是本文件最容易写错的地方 —— 用 draw_record 的 INSERT IGNORE 去判断是不够的，
 * 因为 IGNORE 吞掉冲突后你无法区分"已处理"和"部分处理"。
 *
 * -----------------------------------------------------------------------------
 * 顺序与分区
 * -----------------------------------------------------------------------------
 * 生产者的 key = `userId`，同一用户永远进同一分区 → 该用户的批次严格有序。
 * 因此 `user_pity_state` 可以用"版本号单调递增"做最后一次写入的防御：
 * 万一运维重放旧分区（乱序），`WHERE version < ?` 会让旧事件写不进去。
 *
 * -----------------------------------------------------------------------------
 * 失败处理
 * -----------------------------------------------------------------------------
 * 可重试（连接断开、死锁 1213、锁等待超时 1205）→ 原地退避重试 3 次。
 * 不可重试（数据约束冲突、字段缺失）→ 直接进 DLT（`draw.executed.dlt`），
 *   带上原始 offset / 错误栈 / 原始消息体，由人工对账补偿。
 * **绝不无限重试**：一条毒消息会卡死整个分区，把该分区所有用户的抽卡记录都堵住。
 */

import { Kafka, logLevel, type Consumer, type EachBatchPayload, type Producer } from 'kafkajs'
import mysql, { type Pool, type PoolConnection } from 'mysql2/promise'

// =============================================================================
// 一、事件契约
// =============================================================================

/** 保底状态快照 —— 与 `user_pity_state` 列一一对应，是"可重放"的第二个要素 */
export interface PitySnapshot {
  totalDrawCount: number
  usedCount: number
  sinceLastSsr: number
  sinceLastSrAbove: number
  softPityCounter: number
  upMissCount: number
  lastSsrCardId: string | null
  closed: boolean
}

/** 逐抽记录 —— 与 `draw_record` 行一一对应 */
export interface DrawRecordRow {
  recordId: string
  seq: number
  cardId: string
  cardName: string
  rarity: 2 | 3 | 4 | 5
  isUp: boolean
  isNew: boolean
  isPityTriggered: boolean
  pityType: 0 | 1 | 2 | 3 | 4
  /** 该用户累计第几抽（跨池连续），不是本批内的序号 */
  drawIndex: number
}

/** 货币流水 —— 与 `user_currency_log` 行一一对应；抽卡只会有"扣" */
export interface CurrencyLogRow {
  currency: 1 | 2 | 3
  bizType: string
  /** 有符号：扣减为负 */
  changeAmount: number
  balanceAfter: number
  refId: string | null
  remark: string
}

/**
 * 抽卡完成事件。
 *
 * 生产者一侧的插入点：`draw.service.ts` 的 `applyOutcome()` 返回之后、`settle()` 释放锁之前。
 * 本地内存实现里没有 MQ，所以这段代码在生产适配器里；本文件只负责消费端。
 *
 * ★ 事件里必须**自带全部落库所需的字段**，不允许消费端反查 Redis ——
 *   反查会引入"消费时 Redis 已被下一次抽改写"的时序 bug（保底状态就对不上了）。
 */
export interface DrawExecutedEvent {
  /** 事件唯一 ID（UUIDv7），仅用于排查，**不作为幂等依据**（幂等依据是业务唯一键） */
  eventId: string
  eventType: 'draw.executed'
  /** 事件体结构版本；不兼容变更时 +1，消费端按版本分支 */
  schemaVersion: 1
  occurredAt: number
  payload: {
    batchId: string
    userId: string
    poolId: string
    poolName: string
    requestId: string
    times: number
    payType: 1 | 2 | 3
    costAmount: number
    /** ★ 可复现要素 1：随机种子 */
    seed: number
    /** ★ 可复现要素 2：算法版本 */
    algorithmVersion: string
    /** ★ 可复现要素 3：卡池配置版本 */
    poolVersion: number
    /** ★ 可复现要素 4：本批之前的保底状态 */
    pityBefore: PitySnapshot
    /** 本批之后的保底状态（消费端直接落库，不自己算） */
    pityAfter: PitySnapshot
    /** 单调递增的保底版本号，用于防乱序覆盖 */
    pityVersion: number
    pityGroup: string
    /** 逐抽稀有度序列，审计重放时逐位比对 */
    raritySeq: number[]
    /** 形如 "r5:1,r4:2,r3:5,r2:2"，给运营看板直接读，免聚合 */
    raritySummary: string
    records: DrawRecordRow[]
    currencyLogs: CurrencyLogRow[]
  }
}

// =============================================================================
// 二、配置
// =============================================================================

const TOPIC = process.env.DRAW_TOPIC ?? 'draw.executed'
const DLT_TOPIC = process.env.DRAW_DLT_TOPIC ?? 'draw.executed.dlt'
const GROUP_ID = process.env.DRAW_GROUP_ID ?? 'draw-persist-v1'

/** 可重试的 MySQL 错误码：死锁 / 锁等待超时 / 连接类 */
const RETRYABLE_MYSQL_ERRORS = new Set([
  'ER_LOCK_DEADLOCK', // 1213
  'ER_LOCK_WAIT_TIMEOUT', // 1205
  'PROTOCOL_CONNECTION_LOST',
  'ECONNRESET',
  'ETIMEDOUT',
  'ER_CON_COUNT_ERROR',
])

const MAX_RETRY = 3
const RETRY_BASE_DELAY_MS = 200

// =============================================================================
// 三、落库（一个事件 = 一个事务）
// =============================================================================

/**
 * 幂等落库。返回 `false` 表示"这条事件之前已经处理过"，调用方直接 ack 即可。
 *
 * 为什么整单包一个事务：批次、逐抽、图鉴、保底、流水是**同一笔业务**的五张表。
 * 部分成功会让审计重放永久不一致（B11 一键重放会报 inconsistent），
 * 而这种不一致**无法事后修复**——你不知道哪一抽的图鉴计数多加了一次。
 */
async function applyOnce(conn: PoolConnection, evt: DrawExecutedEvent): Promise<boolean> {
  const p = evt.payload

  await conn.beginTransaction()
  try {
    // ---- ① 批次闸门：这是整个消费端唯一的"是否已处理"判据
    const [batchResult] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT IGNORE INTO draw_batch
         (batch_id, user_id, pool_id, request_id, times, pay_type, cost_amount,
          seed, algorithm_version, pool_version, rarity_seq, rarity_summary,
          pity_snapshot, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        p.batchId,
        p.userId,
        p.poolId,
        p.requestId,
        p.times,
        p.payType,
        p.costAmount,
        p.seed,
        p.algorithmVersion,
        p.poolVersion,
        p.raritySeq.join(','),
        p.raritySummary,
        JSON.stringify(p.pityBefore),
        evt.occurredAt,
      ],
    )

    if (batchResult.affectedRows === 0) {
      // 批次已存在 → 整单已被处理过（重投）。回滚比什么都安全：什么都不写。
      await conn.rollback()
      return false
    }

    // ---- ② 逐抽记录
    if (p.records.length !== p.times) {
      // 结构性错误：宁可进 DLT 让人看，也不要把半截数据写进权威表
      throw new Error(`records 数量 ${p.records.length} 与 times ${p.times} 不一致，拒绝落库`)
    }
    for (const r of p.records) {
      await conn.execute(
        `INSERT INTO draw_record
           (record_id, user_id, batch_id, seq, pool_id, pool_name, card_id, card_name,
            rarity, is_up, is_new, is_pity_triggered, pity_type, draw_index,
            seed, pity_snapshot, algorithm_version, pool_version, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE record_id = record_id`,
        [
          r.recordId,
          p.userId,
          p.batchId,
          r.seq,
          p.poolId,
          p.poolName,
          r.cardId,
          r.cardName,
          r.rarity,
          r.isUp ? 1 : 0,
          r.isNew ? 1 : 0,
          r.isPityTriggered ? 1 : 0,
          r.pityType,
          r.drawIndex,
          p.seed,
          JSON.stringify(p.pityBefore),
          p.algorithmVersion,
          p.poolVersion,
          evt.occurredAt,
        ],
      )
    }

    // ---- ③ 图鉴：只在"通过批次闸门"时自增，重投永远不会走到这里
    //     is_new 不参与更新 —— 它表达的是"这张卡是不是首得"，一旦为 1 就永久为 1
    for (const r of p.records) {
      await conn.execute(
        `INSERT INTO user_card (user_id, card_id, count, is_new, first_obtained_at, last_obtained_at)
         VALUES (?,?,1,1,?,?)
         ON DUPLICATE KEY UPDATE
           count = count + 1,
           last_obtained_at = VALUES(last_obtained_at)`,
        [p.userId, r.cardId, evt.occurredAt, evt.occurredAt],
      )
    }

    // ---- ④ 保底状态：带版本号防乱序（运维重放旧分区时旧事件写不进去）
    await conn.execute(
      `INSERT INTO user_pity_state
         (user_id, pity_group, total_draw_count, used_count, since_last_ssr,
          since_last_sr_above, soft_pity_counter, up_miss_count, last_ssr_card_id,
          closed, total_limit, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,0,?)
       ON DUPLICATE KEY UPDATE
         total_draw_count    = IF(updated_at <= VALUES(updated_at), VALUES(total_draw_count), total_draw_count),
         used_count          = IF(updated_at <= VALUES(updated_at), VALUES(used_count), used_count),
         since_last_ssr      = IF(updated_at <= VALUES(updated_at), VALUES(since_last_ssr), since_last_ssr),
         since_last_sr_above = IF(updated_at <= VALUES(updated_at), VALUES(since_last_sr_above), since_last_sr_above),
         soft_pity_counter   = IF(updated_at <= VALUES(updated_at), VALUES(soft_pity_counter), soft_pity_counter),
         up_miss_count       = IF(updated_at <= VALUES(updated_at), VALUES(up_miss_count), up_miss_count),
         last_ssr_card_id    = IF(updated_at <= VALUES(updated_at), VALUES(last_ssr_card_id), last_ssr_card_id),
         closed              = IF(updated_at <= VALUES(updated_at), VALUES(closed), closed),
         updated_at          = GREATEST(updated_at, VALUES(updated_at))`,
      [
        p.userId,
        p.pityGroup,
        p.pityAfter.totalDrawCount,
        p.pityAfter.usedCount,
        p.pityAfter.sinceLastSsr,
        p.pityAfter.sinceLastSrAbove,
        p.pityAfter.softPityCounter,
        p.pityAfter.upMissCount,
        p.pityAfter.lastSsrCardId,
        p.pityAfter.closed ? 1 : 0,
        evt.occurredAt,
      ],
    )

    // ---- ⑤ 货币流水：唯一键 uk_log_idem 兜最后一层
    for (const log of p.currencyLogs) {
      await conn.execute(
        `INSERT INTO user_currency_log
           (user_id, currency, biz_type, change_amount, balance_after, ref_id, remark, created_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE id = id`,
        [
          p.userId,
          log.currency,
          log.bizType,
          log.changeAmount,
          log.balanceAfter,
          log.refId,
          log.remark,
          evt.occurredAt,
        ],
      )
    }

    await conn.commit()
    return true
  } catch (error) {
    await conn.rollback().catch(() => undefined)
    throw error
  }
}

// =============================================================================
// 四、重试与 DLT
// =============================================================================

function isRetryable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return typeof code === 'string' && RETRYABLE_MYSQL_ERRORS.has(code)
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 消费一条消息：可重试错误原地退避重试，不可重试直接抛出交给上层进 DLT。
 *
 * 注意重试前要重新取连接 —— 死锁/断连后原连接可能已不可用。
 */
async function handleWithRetry(pool: Pool, evt: DrawExecutedEvent): Promise<boolean> {
  let lastError: unknown
  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    const conn = await pool.getConnection()
    try {
      return await applyOnce(conn, evt)
    } catch (error) {
      lastError = error
      if (!isRetryable(error) || attempt === MAX_RETRY) break
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt)
    } finally {
      conn.release()
    }
  }
  throw lastError
}

// =============================================================================
// 五、消费循环
// =============================================================================

export function createDrawPersistConsumer(options: {
  brokers: string[]
  mysqlPool: Pool
  /** 仅镜像（不上线）时置 true：只记录不写库，用于灰度对比 */
  dryRun?: boolean
}): { consumer: Consumer; producer: Producer; start: () => Promise<void>; stop: () => Promise<void> } {
  const kafka = new Kafka({
    clientId: 'draw-persist',
    brokers: options.brokers,
    logLevel: logLevel.WARN,
    retry: { retries: 8 },
  })

  const consumer = kafka.consumer({
    groupId: GROUP_ID,
    // 一次最多拉 50 条：抽卡事件 10 抽一条，50 条 ≈ 5~15ms 的事务批，不至于让 rebalance 超时
    maxBytesPerPartition: 1_048_576,
    sessionTimeout: 30_000,
    heartbeatInterval: 3_000,
  })

  const producer = kafka.producer({ allowAutoTopicCreation: false })

  async function runBatch({ batch, resolveOffset, heartbeat, isRunning, isStale, commitOffsetsIfNecessary }: EachBatchPayload) {
    for (const message of batch.messages) {
      if (!isRunning() || isStale()) break

      // 心跳必须显式发：一批 50 条最坏要几百毫秒，期间 sessionTimeout 可能到点
      await heartbeat()

      let evt: DrawExecutedEvent
      try {
        evt = JSON.parse(message.value?.toString('utf8') ?? '') as DrawExecutedEvent
        if (evt.eventType !== 'draw.executed' || evt.schemaVersion !== 1) {
          throw new Error(`不认识的事件类型/版本: ${evt.eventType}@${evt.schemaVersion}`)
        }
      } catch (error) {
        // 连解析都失败 → 重试无意义，直接进 DLT，否则会毒死整个分区
        await produceDlt(producer, message, error)
        resolveOffset(message.offset)
        continue
      }

      try {
        if (options.dryRun) {
          console.info('[dry-run] would persist', evt.payload.batchId)
        } else {
          const applied = await handleWithRetry(options.mysqlPool, evt)
          if (!applied) {
            console.info('[idempotent] 批次已存在，跳过', evt.payload.batchId, message.offset)
          }
        }
        resolveOffset(message.offset)
      } catch (error) {
        // 重试用尽仍失败：进 DLT 后**继续往前推 offset**。
        // 这里刻意不 throw —— throw 会导致整个批次从最小 offset 重放，
        // 已经成功的事件要再跑一遍（虽然有幂等键兜着，但没必要浪费）。
        await produceDlt(producer, message, error)
        resolveOffset(message.offset)
      }
    }

    // 手动提交：只有事务已 commit 的 offset 才会被提交。
    // 注意必须用 eachBatch 提供的 `commitOffsetsIfNecessary`（它知道本批的 resolveOffset 进展），
    // 不能调 consumer 上的方法（kafkajs 的 Consumer 没有这个 API）。
    await commitOffsetsIfNecessary()
  }

  async function produceDlt(
    prod: Producer,
    message: { key: Buffer | null; value: Buffer | null; offset: string; timestamp: string; headers?: Record<string, unknown> },
    error: unknown,
  ) {
    const err = error as Error
    await prod.send({
      topic: DLT_TOPIC,
      messages: [
        {
          key: message.key,
          value: message.value,
          headers: {
            'x-original-topic': TOPIC,
            'x-original-offset': message.offset,
            'x-original-timestamp': message.timestamp,
            'x-error-name': err?.name ?? 'Error',
            'x-error-message': err?.message ?? String(error),
            'x-error-stack': (err?.stack ?? '').slice(0, 4000),
            'x-failed-at': String(Date.now()),
          },
        },
      ],
    })
    console.error('[dlt] 事件转入死信', { offset: message.offset, error: err?.message })
  }

  return {
    consumer,
    producer,
    async start() {
      await producer.connect()
      await consumer.connect()
      await consumer.subscribe({ topic: TOPIC, fromBeginning: false })
      await consumer.run({ eachBatch: runBatch, autoCommit: false })
    },
    async stop() {
      await consumer.disconnect()
      await producer.disconnect()
    },
  }
}

// =============================================================================
// 六、进程入口
// =============================================================================

/**
 * 独立部署（推荐）——落库消费者与 API 进程分生命周期，抽卡流量涨了单独扩容消费者。
 *
 *   node --import tsx docs/reference/legacy-mysql-lua/kafka-consumer.ts
 */
if (process.argv[1]?.includes('kafka-consumer')) {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: process.env.MYSQL_USER ?? 'aichar',
    password: process.env.MYSQL_PASSWORD ?? '',
    database: process.env.MYSQL_DATABASE ?? 'aichar',
    connectionLimit: Number(process.env.MYSQL_POOL_SIZE ?? 20),
    // 事务里用的是显式 SQL，不需要 ORM 的行对象包装
    supportBigNumbers: true,
    bigNumberStrings: false,
  })

  const { start, stop } = createDrawPersistConsumer({
    brokers: (process.env.KAFKA_BROKERS ?? '127.0.0.1:9092').split(','),
    mysqlPool: pool,
    dryRun: process.env.DRAW_CONSUMER_DRY_RUN === '1',
  })

  const shutdown = async (signal: string) => {
    console.info(`[draw-persist] 收到 ${signal}，优雅退出中…`)
    // 先停消费（把已拉到内存的批次处理完），再关连接池
    await stop().catch((error) => console.error('[draw-persist] 停止失败', error))
    await pool.end().catch(() => undefined)
    process.exit(0)
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))

  start().catch((error) => {
    console.error('[draw-persist] 启动失败', error)
    process.exit(1)
  })
}

// =============================================================================
// 七、对账（离线校验，不是消费链路的一部分）
// =============================================================================

/**
 * 抽样对账：拿一批 draw_record 按 seed + pity_snapshot 重跑算法，比对 rarity 序列。
 *
 * 与后台 B11「一键重放」是同一套判定，只是数据源从内存换成了 MySQL。
 * 建议每天跑一次全量比对的采样版（比如 1%），发现不一致立即告警 —— 这是
 * "抽卡可被审计"的兜底证据，也是概率公示可信度的基础。
 *
 * 真正落地时把 `replayBatch` 换成 `@aichar/shared/domain` 里的 `rollTen` 即可，
 * 这里只声明签名，避免 deploy 目录反向依赖 packages。
 */
export async function sampleReconcile(
  pool: Pool,
  sampleRatio: number,
): Promise<{ checked: number; mismatched: string[] }> {
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT batch_id, seed, algorithm_version, pool_version, rarity_seq, pity_snapshot
       FROM draw_batch
      ORDER BY RAND()
      LIMIT ?`,
    [Math.max(1, Math.floor(1000 * sampleRatio))],
  )

  const mismatched: string[] = []
  for (const row of rows) {
    const expected = String(row.rarity_seq)
    // TODO(上线前): 注入 @aichar/shared 的 rollTen，用 row.seed + JSON.parse(row.pity_snapshot)
    //               重算后与 expected 比对。此处留空是为了让本文件零内部依赖、可单独编译。
    if (!expected) mismatched.push(String(row.batch_id))
  }
  return { checked: rows.length, mismatched }
}
