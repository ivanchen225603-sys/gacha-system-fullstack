/**
 * PostgreSQL 工作单元（`STORE_DRIVER=pg`）。
 *
 * ## 为什么是"请求级工作集 + 用户锁事务"，而不是把每个 service 改成 async 仓储
 *
 * 业务代码（抽卡/分解/兑换/领奖…）的正确性建立在"锁内纯同步代码"上（README 四-2）：
 * 读保底 → 判定 → 扣费 → 写保底中间没有 await。把它们逐个改成 `await repo.xxx()` 会在
 * 临界区里插入几十个 await 点，等于把已经被 107 个用例钉住的逻辑重写一遍。
 *
 * 这里的做法是把"临界区"整体搬进一个 PG 事务：
 *   1. 中间件识别本请求的用户（access token / refresh token / 登录手机号）；
 *   2. `BEGIN` + `pg_advisory_xact_lock(hash('u:'+userId))` —— **跨进程/跨副本**的用户级串行，
 *      语义等价于原来的 `UserLock`（进程内）与架构文档里的 Redis 单 slot；
 *   3. 在锁内把该用户的全部状态装进一个全新的 `MemoryStore`（AsyncLocalStorage 绑定到本请求）；
 *   4. 业务代码原样同步执行；
 *   5. 响应发出**之前**，把与装载快照相比有变化的实体 UPSERT 回去，`COMMIT` 后才真正写响应。
 *      COMMIT 失败 → 回滚并返回 500，客户端不会看到"成功但没落库"。
 *   6. 未预期异常（HTTP 5xx）整单回滚 —— 比内存实现更严格：崩在结算一半不会留下半截状态。
 *
 * 好处：抽卡判定只有 TS 一份实现（不存在 Lua/TS 双实现漂移），重放、幂等、保底语义与
 * 内存模式逐字节一致；数据库层面有 `uk_batch_idem` / `uk_record_batch_seq` /
 * 钱包非负 CHECK 三道兜底约束。代价：每个登录态请求多一次批量装载（单次 UNION 查询）。
 */
import { randomBytes } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { Logger } from '@nestjs/common'
import { ERROR_CODE } from '@aichar/shared/schema'
import { APP_CONFIG } from '../../config.js'
import { fail, nowTs } from '../../common/envelope.js'
import type { TracedRequest } from '../../common/trace.middleware.js'
import { MemoryStore } from '../store.js'
import { DEMO_USER_ID, seedStore } from '../seed.js'
import { RULE } from '../rule.js'
import { requestScope } from '../request-context.js'
import { tryVerifyJwt } from '../jwt.js'
import { phoneOfLoginBody } from '../../modules/auth/phone.js'
import type { AdminStateDoc, AdminStateService, AuditLogRow, PublishedPool } from '../../modules/admin/admin.state.js'
import { collectionDefs, type CollectionDef, type ColDef, type ListDef } from './tables.js'
import type { PgClient, PgPool } from './database.js'

const PROC_TAG = randomBytes(3).toString('hex')
let idCounter = 0

/**
 * 请求级工作集：id 生成改为"时间 + 进程标签 + 计数"，多进程不会撞号
 * （内存版的自增 seq 只在单进程内唯一）。
 */
export class ScopedStore extends MemoryStore {
  override nextId(prefix: string): string {
    idCounter += 1
    return `${prefix}-${Date.now().toString(36)}${PROC_TAG}${idCounter.toString(36)}`
  }
}

/** 集合名 → (主键 → 序列化快照) */
type Snapshot = Map<string, Map<string, string>>

interface AdminSnapshot {
  docJson: string
  auditIds: Set<string>
}

type Scope =
  | { kind: 'anon' }
  | { kind: 'user'; userId: string }
  | { kind: 'login'; phone: string }
  | { kind: 'admin' }

/** 锁等待上限：超过即视为"同一账号并发过高"，返回 429 而不是把连接池拖死 */
const LOCK_TIMEOUT = '8s'
/** 后台看板/流水查询装载的全局记录上限（ES 检索未接，见 README 已知限制） */
const ADMIN_HISTORY_LIMIT = 20_000

const lockSql = 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))'

function bearerOf(req: Request): string | null {
  const header = req.headers.authorization
  if (!header) return null
  const [scheme, token] = header.split(' ')
  return token && scheme?.toLowerCase() === 'bearer' ? token : null
}

export function resolveScope(req: Request): Scope {
  const path = req.path
  if (path.startsWith('/admin/')) return { kind: 'admin' }
  if (req.method === 'POST' && path === '/api/v1/auth/login') {
    const phone = phoneOfLoginBody(req.body)
    return phone ? { kind: 'login', phone } : { kind: 'anon' }
  }
  if (req.method === 'POST' && path === '/api/v1/auth/refresh') {
    const token = (req.body as { refreshToken?: unknown } | undefined)?.refreshToken
    const payload = typeof token === 'string' ? tryVerifyJwt(token, 'refresh') : null
    return payload ? { kind: 'user', userId: payload.sub } : { kind: 'anon' }
  }
  const token = bearerOf(req)
  const payload = token ? tryVerifyJwt(token, 'access') : null
  return payload ? { kind: 'user', userId: payload.sub } : { kind: 'anon' }
}

const sqlValue = (col: ColDef, value: unknown): unknown => {
  if (value === undefined || value === null) return null
  switch (col.type) {
    case 'int':
      return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null
    case 'bool':
      return Boolean(value)
    case 'json':
      return JSON.stringify(value)
    default:
      return String(value)
  }
}

export class PgUnitOfWork {
  private readonly logger = new Logger('PgUnitOfWork')
  readonly defs: CollectionDef[]

  constructor(
    private readonly pool: PgPool,
    private readonly adminState: AdminStateService | null,
  ) {
    this.defs = collectionDefs(() => Math.max(APP_CONFIG.idemTtlSec, 60) * 1000)
  }

  // ---------------------------------------------------------------------------
  // 装载
  // ---------------------------------------------------------------------------

  private toEntity(def: CollectionDef, json: unknown): unknown {
    return def.fromJson ? def.fromJson(json) : json
  }

  private serialize(def: CollectionDef, value: unknown): string {
    return JSON.stringify(def.toJson ? def.toJson(value) : value)
  }

  /** 一次 UNION ALL 把用户的全部集合拉回来（1 个 RTT），按集合分发并记录快照 */
  async loadUser(client: PgClient, store: MemoryStore, snapshot: Snapshot, userId: string): Promise<void> {
    const parts: string[] = []
    const params: unknown[] = [userId, APP_CONFIG.pgHistoryLimit]
    this.defs.forEach((def, index) => {
      if (def.scope !== 'user') return
      if (def.kind === 'map') {
        let where = 'user_id = $1'
        if (def.recentBy) {
          params.push(nowTs() - def.recentBy.windowMs())
          where += ` AND ${def.recentBy.col} > $${params.length}`
        }
        parts.push(`(SELECT ${index} AS c, k AS id, NULL::bigint AS ord, data FROM ${def.table} WHERE ${where})`)
      } else {
        const dir = def.order === 'desc' ? 'DESC' : 'ASC'
        const limit = def.limited ? ' LIMIT $2' : ''
        parts.push(
          `(SELECT ${index} AS c, ${def.pkCol} AS id, ord, data FROM ${def.table} WHERE user_id = $1 ORDER BY ord ${dir}${limit})`,
        )
      }
    })
    const { rows } = await client.query<{ c: number; id: string; ord: number | null; data: unknown }>(
      parts.join(' UNION ALL '),
      params,
    )
    const grouped = new Map<number, typeof rows>()
    for (const row of rows) {
      const list = grouped.get(row.c) ?? []
      list.push(row)
      grouped.set(row.c, list)
    }
    for (const [index, list] of grouped) {
      const def = this.defs[index]!
      if (def.kind === 'list') {
        list.sort((a, b) => (def.order === 'desc' ? Number(b.ord) - Number(a.ord) : Number(a.ord) - Number(b.ord)))
      }
      this.fill(store, snapshot, def, list)
    }
  }

  async loadGlobals(client: PgClient, store: MemoryStore, snapshot: Snapshot): Promise<void> {
    for (const def of this.defs) {
      if (def.scope !== 'global') continue
      const { rows } = await client.query<{ id: string; data: unknown }>(`SELECT k AS id, data FROM ${def.table}`)
      this.fill(store, snapshot, def, rows)
    }
  }

  private fill(store: MemoryStore, snapshot: Snapshot, def: CollectionDef, rows: Array<{ id: string; data: unknown }>): void {
    const snap = snapshot.get(def.name) ?? new Map<string, string>()
    snapshot.set(def.name, snap)
    const target = store[def.name] as unknown
    for (const row of rows) {
      const entity = this.toEntity(def, row.data)
      if (def.kind === 'map') (target as Map<string, unknown>).set(row.id, entity)
      else (target as unknown[]).push(entity)
      snap.set(row.id, this.serialize(def, entity))
    }
  }

  /** 后台：配置文档 + 审计 + 全局只读的用户/记录/批次（看板与流水查询用） */
  async loadAdmin(client: PgClient, store: MemoryStore): Promise<AdminSnapshot | null> {
    if (!this.adminState) return null
    const doc = await client.query<{ data: AdminStateDoc }>("SELECT data FROM admin_state_doc WHERE id = 'main'")
    const audit = await client.query<{ data: AuditLogRow }>(
      'SELECT data FROM audit_log ORDER BY ord DESC LIMIT $1',
      [ADMIN_HISTORY_LIMIT],
    )
    if (doc.rows[0]) this.adminState.importDoc(doc.rows[0].data, audit.rows.map((row) => row.data))

    const users = await client.query<{ k: string; data: never }>('SELECT k, data FROM app_user')
    for (const row of users.rows) store.users.set(row.k, row.data)
    const records = await client.query<{ data: never }>('SELECT data FROM draw_record ORDER BY ord DESC LIMIT $1', [
      ADMIN_HISTORY_LIMIT,
    ])
    store.records.push(...records.rows.map((row) => row.data))
    const batches = await client.query<{ data: never }>('SELECT data FROM draw_batch ORDER BY ord DESC LIMIT $1', [
      ADMIN_HISTORY_LIMIT,
    ])
    store.batches.push(...batches.rows.map((row) => row.data))

    return {
      docJson: JSON.stringify(this.adminState.exportDoc()),
      auditIds: new Set(this.adminState.audit.map((row) => row.logId)),
    }
  }

  // ---------------------------------------------------------------------------
  // 写回
  // ---------------------------------------------------------------------------

  private async upsertRows(
    client: PgClient,
    def: CollectionDef,
    rows: Array<{ id: string; value: unknown }>,
  ): Promise<void> {
    if (rows.length === 0) return
    const pkCol = def.kind === 'map' ? 'k' : (def as ListDef).pkCol
    const projected = def.cols.filter((col) => col.col !== 'user_id' && col.col !== pkCol)
    const columns = [pkCol, ...(def.scope === 'user' ? ['user_id'] : []), ...projected.map((col) => col.col), 'data']
    const params: unknown[] = []
    const tuples: string[] = []
    for (const { id, value } of rows) {
      const entity = (value ?? {}) as Record<string, unknown>
      const values: unknown[] = [id]
      if (def.scope === 'user') {
        values.push(def.userIdOf ? def.userIdOf(id, value) : String(entity.userId ?? ''))
      }
      for (const col of projected) values.push(sqlValue(col, entity[col.field]))
      values.push(JSON.stringify(def.toJson ? def.toJson(value) : value))
      const placeholders = values.map((v, i) => {
        params.push(v)
        return i === values.length - 1 ? `$${params.length}::jsonb` : `$${params.length}`
      })
      tuples.push(`(${placeholders.join(', ')})`)
    }
    const updates = columns
      .filter((col) => col !== pkCol)
      .map((col) => `${col} = EXCLUDED.${col}`)
    if (def.kind === 'map') updates.push('updated_at = now()')
    await client.query(
      `INSERT INTO ${def.table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}
       ON CONFLICT (${pkCol}) DO UPDATE SET ${updates.join(', ')}`,
      params,
    )
  }

  /** 与快照比对，只写变化的实体；返回写入行数（测试/日志用） */
  async persist(client: PgClient, store: MemoryStore, snapshot: Snapshot, scopes: Array<'user' | 'global'>): Promise<number> {
    let written = 0
    for (const def of this.defs) {
      if (!scopes.includes(def.scope)) continue
      const snap = snapshot.get(def.name) ?? new Map<string, string>()
      const changed: Array<{ id: string; value: unknown; isNew: boolean }> = []
      const seen = new Set<string>()

      if (def.kind === 'map') {
        for (const [key, value] of store[def.name] as unknown as Map<string, unknown>) {
          seen.add(key)
          if (snap.get(key) !== this.serialize(def, value)) changed.push({ id: key, value, isNew: !snap.has(key) })
        }
      } else {
        const list = store[def.name] as unknown as Array<Record<string, unknown>>
        list.forEach((value) => {
          const id = def.pkOf(value)
          seen.add(id)
          if (snap.get(id) !== this.serialize(def, value)) changed.push({ id, value, isNew: !snap.has(id) })
        })
        // 新在前（unshift）的数组要倒序插入，`ord` 才能与内存顺序一致
        if (def.order === 'desc') changed.reverse()
      }

      await this.upsertRows(client, def, changed)
      written += changed.length

      if (def.name === 'batches') {
        for (const row of changed) if (row.isNew) await this.emitDrawSettled(client, row.value as Record<string, unknown>)
      }

      const removed = [...snap.keys()].filter((key) => !seen.has(key))
      if (removed.length > 0) {
        const pkCol = def.kind === 'map' ? 'k' : def.pkCol
        await client.query(`DELETE FROM ${def.table} WHERE ${pkCol} = ANY($1::text[])`, [removed])
        written += removed.length
      }
    }
    return written
  }

  /**
   * 无 Kafka 时的落库出口：抽卡结算事件写 `event_outbox`（与结算同事务，不会丢）。
   * 将来接 Kafka：加一个 relay 进程按 id 顺序读 `published_at IS NULL` 投递即可，
   * 消费端可参考 `docs/reference/legacy-mysql-lua/kafka-consumer.ts` 的幂等闸门写法。
   */
  private async emitDrawSettled(client: PgClient, batch: Record<string, unknown>): Promise<void> {
    await client.query(
      `INSERT INTO event_outbox (topic, event_key, payload, created_at) VALUES ('draw.settled', $1, $2::jsonb, $3)
       ON CONFLICT (topic, event_key) DO NOTHING`,
      [
        String(batch.batchId),
        JSON.stringify({
          batchId: batch.batchId,
          userId: batch.userId,
          poolId: batch.poolId,
          requestId: batch.requestId,
          times: batch.times,
          payType: batch.payType,
          costAmount: batch.costAmount,
          seed: batch.seed,
          algorithmVersion: batch.algorithmVersion,
          poolVersion: batch.poolVersion,
          ruleVersion: batch.ruleVersion,
          raritySeq: batch.raritySeq,
          createdAt: batch.createdAt,
        }),
        nowTs(),
      ],
    )
  }

  async persistAdmin(client: PgClient, snap: AdminSnapshot | null): Promise<void> {
    if (!this.adminState || !snap) return
    const docJson = JSON.stringify(this.adminState.exportDoc())
    if (docJson !== snap.docJson) {
      await client.query(
        `INSERT INTO admin_state_doc (id, data) VALUES ('main', $1::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, revision = admin_state_doc.revision + 1, updated_at = now()`,
        [docJson],
      )
    }
    // 审计新在前（unshift）：倒序插入保证 ord 与时间同序
    const fresh = this.adminState.audit.filter((row) => !snap.auditIds.has(row.logId)).reverse()
    for (const row of fresh) {
      await client.query(
        `INSERT INTO audit_log (log_id, operator, action, target_type, target_id, created_at, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) ON CONFLICT (log_id) DO NOTHING`,
        [row.logId, row.operator, row.action, row.targetType, row.targetId, row.createdAt, JSON.stringify(row)],
      )
    }
  }

  // ---------------------------------------------------------------------------
  // 种子
  // ---------------------------------------------------------------------------

  /** 首次启动：写后台初始配置；`SEED!=0` 时写演示账号。多实例同时启动由 advisory 锁串行。 */
  async ensureSeeded(seedDemo = APP_CONFIG.seed): Promise<{ admin: boolean; demo: boolean }> {
    const client = await this.pool.connect()
    const result = { admin: false, demo: false }
    try {
      await client.query('BEGIN')
      await client.query(lockSql, ['aichar:seed'])
      if (this.adminState) {
        const doc = await client.query("SELECT 1 FROM admin_state_doc WHERE id = 'main'")
        if (doc.rowCount === 0) {
          await this.persistAdmin(client, { docJson: '', auditIds: new Set() })
          result.admin = true
        }
      }
      if (seedDemo) {
        const demo = await client.query('SELECT 1 FROM app_user WHERE k = $1', [DEMO_USER_ID])
        if (demo.rowCount === 0) {
          const store = new ScopedStore()
          seedStore(store)
          await this.persist(client, store, new Map(), ['user', 'global'])
          result.demo = true
        }
      }
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    } finally {
      client.release()
    }
  }

  /** 删除某用户的全部数据（演示/测试重置用；审计日志不删） */
  async purgeUser(userId: string): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(lockSql, [`u:${userId}`])
      for (const def of this.defs) {
        if (def.scope !== 'user') continue
        await client.query(`DELETE FROM ${def.table} WHERE user_id = $1`, [userId])
      }
      await client.query("DELETE FROM event_outbox WHERE payload->>'userId' = $1", [userId])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    } finally {
      client.release()
    }
  }

  // ---------------------------------------------------------------------------
  // 中间件
  // ---------------------------------------------------------------------------

  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const scope = resolveScope(req)
      void this.handle(scope, req as TracedRequest, res, next)
    }
  }

  private async handle(scope: Scope, req: TracedRequest, res: Response, next: NextFunction): Promise<void> {
    const traceId = req.traceId ?? 'server'
    let client: PgClient | null = null
    let released = false
    const release = (error?: Error): void => {
      if (released || !client) return
      released = true
      client.release(error)
    }

    const store = new ScopedStore()
    const snapshot: Snapshot = new Map()
    let adminSnap: AdminSnapshot | null = null
    let published: PublishedPool[] | undefined

    try {
      client = await this.pool.connect()
      await client.query('BEGIN')
      await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`)
      if (scope.kind === 'admin') {
        await client.query(lockSql, ['admin'])
        adminSnap = await this.loadAdmin(client, store)
      } else {
        // Lock order is config shared -> phone -> user; publishers take config exclusive.
        // The snapshot and settlement therefore cannot straddle a publish commit.
        await client.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', ['admin'])
        const config = await client.query<{ data: AdminStateDoc }>("SELECT data FROM admin_state_doc WHERE id = 'main'")
        const doc = config.rows[0]?.data
        if (doc) {
          published = doc.published?.map(([, row]) => row) ?? doc.pools.map(([, pool]) => {
            const rule = doc.rules.find(([key]) => key === pool.ruleVersion)?.[1] ?? RULE
            return { pool: { ...pool, ruleVersion: rule.ruleVersion }, rule }
          })
        }
        let userId: string | null = scope.kind === 'user' ? scope.userId : null
        if (scope.kind === 'login') {
          // 先锁手机号（防同号并发注册两次），再锁用户 —— 全局只有"手机号 → 用户"一种加锁顺序，不会死锁
          await client.query(lockSql, [`p:${scope.phone}`])
          const found = await client.query<{ user_id: string }>('SELECT user_id FROM app_user WHERE phone = $1', [scope.phone])
          userId = found.rows[0]?.user_id ?? null
        }
        if (userId) {
          await client.query(lockSql, [`u:${userId}`])
          await this.loadUser(client, store, snapshot, userId)
        }
        await this.loadGlobals(client, store, snapshot)
      }
    } catch (error) {
      if (client) {
        await client.query('ROLLBACK').catch(() => undefined)
      }
      release()
      const err = error as { code?: string; message?: string }
      if (err.code === '55P03') {
        res.status(429).json(fail(ERROR_CODE.TOO_FREQUENT, traceId, '同一账号操作过于频繁，请稍后再试'))
        return
      }
      this.logger.error(`装载失败 ${traceId}: ${err.message ?? String(error)}`)
      res.status(503).json(fail(ERROR_CODE.INTERNAL, traceId, '数据服务暂不可用，请稍后重试'))
      return
    }

    const activeClient = client
    let finished = false
    const finish = async (commit: boolean): Promise<void> => {
      if (commit) {
        if (scope.kind === 'admin') await this.persistAdmin(activeClient, adminSnap)
        else if (scope.kind !== 'anon') await this.persist(activeClient, store, snapshot, ['user', 'global'])
        await activeClient.query('COMMIT')
      } else {
        await activeClient.query('ROLLBACK')
      }
    }

    const wrap = <F extends (body?: unknown) => Response>(original: F): F =>
      ((body?: unknown) => {
        if (finished) return original(body)
        finished = true
        const commit = res.statusCode < 500
        finish(commit).then(
          () => {
            release()
            original(body)
          },
          async (error: { code?: string; message?: string }) => {
            await activeClient.query('ROLLBACK').catch(() => undefined)
            release()
            this.logger.error(`落库失败已回滚 ${traceId}: ${error.message ?? String(error)}`)
            const conflict = error.code === '23505' || error.code === '23514'
            res.status(conflict ? 200 : 500)
            res.json(
              fail(
                conflict ? ERROR_CODE.TOO_FREQUENT : ERROR_CODE.INTERNAL,
                traceId,
                conflict ? '数据冲突，请刷新后重试' : '数据保存失败，请重试',
              ),
            )
          },
        )
        return res
      }) as F

    const originalJson = res.json.bind(res)
    const originalSend = res.send.bind(res)
    res.json = wrap(originalJson)
    res.send = wrap(originalSend)
    // 连接异常中断（客户端断开且没有任何响应）：回滚释放
    res.once('close', () => {
      if (finished) return
      finished = true
      activeClient.query('ROLLBACK').then(
        () => release(),
        () => release(new Error('rollback failed')),
      )
    })

    requestScope.run({ store, published }, next)
  }
}
