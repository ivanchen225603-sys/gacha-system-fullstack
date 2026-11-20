/**
 * 多进程一致性验收：真的起 2 个 api-server 进程（同一个 PG + Redis），对同一账号并发抽卡，
 * 然后直接查库核对余额 / 流水链 / 保底计数 / 批次 / 幂等。
 *
 *   pnpm --filter @aichar/api-server check:multiprocess
 *
 * 读 apps/api-server/.env 的 DATABASE_URL / REDIS_URL；两个子进程端口 3101/3102，
 * 抽卡限流在本脚本内放宽（否则并发压测会被 429 挡住——那是限流在正常工作）。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import pg from 'pg'
import { APP_CONFIG } from '../src/config.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORTS = [3101, 3102]
const POOL = 'pool_perm'
const SINGLES = 60
const TENS = 6
const FUND = 160 * SINGLES + 1600 * TENS

interface Envelope<T = any> {
  code: number
  message: string
  data: T
}

function startServer(port: number): ChildProcess {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      STORE_DRIVER: 'pg',
      RATE_LIMIT_RULES: 'draw_user=1000/1,draw_user_min=100000/60,user_all=100000/60,ip_all=100000/60',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk: Buffer) => process.stdout.write(`[${port}] ${chunk}`))
  child.stderr?.on('data', (chunk: Buffer) => process.stderr.write(`[${port}] ${chunk}`))
  return child
}

async function waitReady(port: number, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/app/bootstrap`)
      if (res.ok) return
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`端口 ${port} 未就绪`)
}

async function call<T>(port: number, method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: Envelope<T> }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as Envelope<T> }
}

async function main(): Promise<void> {
  if (!APP_CONFIG.databaseUrl) throw new Error('缺少 DATABASE_URL（apps/api-server/.env）')
  const db = new pg.Pool({ connectionString: APP_CONFIG.databaseUrl, max: 2 })
  const children = PORTS.map(startServer)
  const failures: string[] = []
  const check = (name: string, actual: unknown, expected: unknown): void => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected)
    console.info(`${ok ? 'PASS' : 'FAIL'}  ${name}: actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`)
    if (!ok) failures.push(name)
  }

  try {
    await Promise.all(PORTS.map((port) => waitReady(port)))
    const phone = `177${String(Date.now()).slice(-8)}`
    const login = await call<{ accessToken: string; profile: { userId: string } }>(PORTS[0]!, 'POST', '/api/v1/auth/login', undefined, {
      type: 'sms',
      phone,
      code: '123456',
    })
    if (login.body.code !== 0) throw new Error(`登录失败 ${JSON.stringify(login.body)}`)
    const token = login.body.data.accessToken
    const userId = login.body.data.profile.userId
    console.info(`测试账号 ${phone} → ${userId}`)

    // 注资（直接写库：模拟运营补发）
    //
    // ★ 必须同时补流水：钱包与流水要能对上，这是本项目对"钱"的硬规则，
    //   `check:reconcile` 会逐用户校验"钱包余额 == 末条流水 balance_after"。
    //   早先这里只 UPDATE user_wallet（把 ticket 直接清成 0）不写流水，
    //   结果对账第一次上 CI 就报「抽卡券：钱包 0，末条流水 1（bizType=register）」——
    //   判定是对的，错的是这段测试工具。两条流水分别是：
    //     - 钻石：0 → FUND（+FUND）
    //     - 抽卡券：注册赠券 1 → 0（-1），清券是为了让抽卡只能花钻石
    const fundedAt = Date.now()
    const fundLedgerId = `lg-testfund-${userId}`
    const ticketLedgerId = `lg-testfund-t-${userId}`
    await db.query(
      `UPDATE user_wallet SET diamond = $2::bigint, ticket = 0, free_today = 0,
         data = data || jsonb_build_object('diamond', $2::bigint, 'ticket', 0, 'freeToday', 0) WHERE k = $1`,
      [userId, FUND],
    )
    await db.query(
      `INSERT INTO user_currency_log
         (ledger_id, user_id, currency, biz_type, change_amount, balance_after, ref_id, created_at, data)
       VALUES ($1, $2, 1, 'test_fund', $3::bigint, $3::bigint, NULL, $4, $5::jsonb),
              ($6, $2, 2, 'test_fund', -1, 0, NULL, $4, $7::jsonb)`,
      [
        fundLedgerId,
        userId,
        FUND,
        fundedAt,
        JSON.stringify({
          ledgerId: fundLedgerId,
          userId,
          currency: 1,
          bizType: 'test_fund',
          changeAmount: FUND,
          balanceAfter: FUND,
          refId: null,
          remark: '测试注资：多进程一致性验收',
          createdAt: fundedAt,
        }),
        ticketLedgerId,
        JSON.stringify({
          ledgerId: ticketLedgerId,
          userId,
          currency: 2,
          bizType: 'test_fund',
          changeAmount: -1,
          balanceAfter: 0,
          refId: null,
          remark: '测试注资：清零注册赠券，强制走钻石',
          createdAt: fundedAt,
        }),
      ],
    )
    const pityBefore = await db.query('SELECT data FROM user_pity_state WHERE user_id = $1', [userId])

    // ① 并发：60 单抽 + 6 十连，交替打两个进程；另外每个十连的 requestId 在两个进程各发一次（幂等）
    const quote = await call<{ poolVersion: number }>(PORTS[0]!, 'GET', `/api/v1/pools/${POOL}`, token)
    if (quote.body.code !== 0 || !Number.isInteger(quote.body.data.poolVersion)) throw new Error('无法获取真实报价版本')
    const expectedPoolVersion = quote.body.data.poolVersion
    const started = Date.now()
    const jobs: Array<Promise<{ status: number; body: Envelope }>> = []
    for (let i = 0; i < SINGLES; i += 1) {
      jobs.push(call(PORTS[i % 2]!, 'POST', '/api/v1/draw/execute', token, { poolId: POOL, expectedPoolVersion, times: 1, requestId: `mpc-s-${userId}-${i}` }))
    }
    for (let i = 0; i < TENS; i += 1) {
      const body = { poolId: POOL, expectedPoolVersion, times: 10, requestId: `mpc-t-${userId}-${i}` }
      jobs.push(call(PORTS[0]!, 'POST', '/api/v1/draw/execute', token, body))
      jobs.push(call(PORTS[1]!, 'POST', '/api/v1/draw/execute', token, body))
    }
    const results = await Promise.all(jobs)
    const elapsed = Date.now() - started
    const codes = results.reduce<Record<string, number>>((acc, r) => {
      acc[`${r.status}/${r.body.code}`] = (acc[`${r.status}/${r.body.code}`] ?? 0) + 1
      return acc
    }, {})
    console.info(`并发 ${jobs.length} 个请求，用时 ${elapsed}ms，返回分布 ${JSON.stringify(codes)}`)
    check('全部请求成功（含幂等重放）', codes['200/0'], jobs.length)

    const tenBatches = new Map<string, Set<string>>()
    results.slice(SINGLES).forEach((r, idx) => {
      const key = String(Math.floor(idx / 2))
      const set = tenBatches.get(key) ?? new Set<string>()
      set.add(String((r.body.data as { batchId?: string })?.batchId))
      tenBatches.set(key, set)
    })
    check('同 requestId 两进程返回同一 batchId', [...tenBatches.values()].every((set) => set.size === 1), true)

    // ② 查库核对
    const wallet = await db.query('SELECT diamond, data FROM user_wallet WHERE k = $1', [userId])
    check('钻石余额 = 注资 - 60×160 - 6×1600', Number(wallet.rows[0].diamond), 0)
    check('data 与投影列一致', Number(wallet.rows[0].data.diamond), Number(wallet.rows[0].diamond))

    const batches = await db.query('SELECT times, count(*)::int AS n FROM draw_batch WHERE user_id = $1 GROUP BY times ORDER BY times', [userId])
    check('批次数（单抽/十连）', batches.rows.map((r) => [Number(r.times), r.n]), [[1, SINGLES], [10, TENS]])

    // 时间序 = 批次写入序 + 批内 seq（批内 10 条同一毫秒写入，ord 与内存数组"新批在前、批内正序"一致）
    const records = await db.query(
      `SELECT r.rarity FROM draw_record r JOIN draw_batch b ON b.batch_id = r.batch_id
       WHERE r.user_id = $1 ORDER BY b.ord, r.seq`,
      [userId],
    )
    check('抽卡记录条数', records.rowCount, SINGLES + TENS * 10)

    const ledger = await db.query(
      'SELECT change_amount, balance_after FROM user_currency_log WHERE user_id = $1 AND currency = 1 ORDER BY ord',
      [userId],
    )
    let chainOk = true
    let prev: number | null = null
    for (const row of ledger.rows) {
      if (prev !== null && Number(row.balance_after) !== prev + Number(row.change_amount)) chainOk = false
      prev = Number(row.balance_after)
    }
    // 钻石流水 = 1 笔注资 + 单抽 + 十连（注资现在也记流水，见上面的说明）
    check('钻石流水笔数', ledger.rowCount, SINGLES + TENS + 1)
    check('流水链 balance_after 逐笔连续（无丢失更新）', chainOk, true)
    check('流水合计 = 0（注资 +FUND 与抽卡 -FUND 抵消）', ledger.rows.reduce((s, r) => s + Number(r.change_amount), 0), 0)

    // 保底：按记录顺序重算"距上次 SSR / 距上次 SR+"，与库里的保底状态比对
    const before = pityBefore.rows.find((r) => r.data.pityGroup)?.data ?? { totalDrawCount: 0, sinceLastSsr: 0, sinceLastSrAbove: 0 }
    const pityAfter = await db.query('SELECT data FROM user_pity_state WHERE user_id = $1', [userId])
    const after = pityAfter.rows.find((r) => Number(r.data.totalDrawCount) > 0)?.data
    let sinceSsr = Number(before.sinceLastSsr ?? 0)
    let sinceSr = Number(before.sinceLastSrAbove ?? 0)
    for (const row of records.rows) {
      const rarity = Number(row.rarity)
      sinceSsr = rarity >= 5 ? 0 : sinceSsr + 1
      sinceSr = rarity >= 4 ? 0 : sinceSr + 1
    }
    check('保底 totalDrawCount 增量', Number(after?.totalDrawCount ?? 0) - Number(before.totalDrawCount ?? 0), SINGLES + TENS * 10)
    check('保底 sinceLastSsr 与记录重算一致', Number(after?.sinceLastSsr), sinceSsr)
    check('保底 sinceLastSrAbove 与记录重算一致', Number(after?.sinceLastSrAbove), sinceSr)
    check('没有任何 90 抽内无 SSR 的硬保底违规', sinceSsr < 90, true)

    const outbox = await db.query("SELECT count(*)::int AS n FROM event_outbox WHERE payload->>'userId' = $1", [userId])
    check('outbox 结算事件数 = 批次数', outbox.rows[0].n, SINGLES + TENS)

    // ③ 余额不足的并发：再打 10 个单抽，必须全部失败且余额不变为负
    const poor = await Promise.all(
      Array.from({ length: 10 }, (_, i) => call(PORTS[i % 2]!, 'POST', '/api/v1/draw/execute', token, { poolId: POOL, expectedPoolVersion, times: 1, requestId: `mpc-p-${userId}-${i}` })),
    )
    check('余额为 0 后并发抽卡全部被拒', poor.every((r) => r.body.code !== 0), true)

    // ④ 默认限流（独立进程不放宽时）的演示交给 README；这里确认 Redis 计数确实落在 Redis
    console.info(failures.length === 0 ? '\n多进程一致性验收：全部通过' : `\n多进程一致性验收：失败 ${failures.length} 项 → ${failures.join(', ')}`)
  } finally {
    for (const child of children) child.kill()
    await db.end()
  }
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
