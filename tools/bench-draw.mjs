#!/usr/bin/env node
/**
 * 抽卡系统性能基线（可复现压测）
 *
 * 目标：把"架构文档里的容量目标"与"本机能量出来的真实数字"分开。
 *
 * 设计要点（改脚本前先读）：
 *  1. **真 HTTP**：脚本自己 spawn `apps/api-server`（`STORE_DRIVER=memory`），
 *     用 autocannon 打开 TCP 连接打 `127.0.0.1:<随机空闲端口>`，不是 in-process 调用。
 *  2. **不读、不写 `apps/api-server/.env`**：子进程强制 `AICHAR_SKIP_DOTENV=1`，
 *     并显式覆盖 `STORE_DRIVER=memory` / `DATABASE_URL=''` / `REDIS_URL=''`，
 *     因此即使本机 `.env` 指向 PostgreSQL + Redis 也不会被带上。
 *  3. **每个场景一个全新进程**：内存仓储随进程消失，所以场景之间天然隔离，
 *     不会出现"上一次跑完把钱花光了、这一次抽不动"的幂等问题。
 *  4. **抽卡余额受限**：种子账号只有 1200 钻 + 12 券 + 1 次免费单抽，能结算 20 次。
 *     本仓库没有"后台给钱包加钱"的公开接口（`modules/admin` 只有配置/库存/流水/看板），
 *     所以抽卡场景**不伪造吞吐**：用余额能支撑的样本量测单次延迟分布，
 *     并额外用"一次性新账号"（登录 + 领取 t1 券 = 3 次）做多用户并发对照。
 *  5. **动态 requestId**：抽卡必须每次带新的 `requestId`（幂等键），否则第二次起
 *     走的是"幂等回放"而不是真实结算。autocannon 8.0 + 本机 hyperid 的
 *     `idReplacement` 有 Content-Length 计算错误（实测会超时），所以这里用
 *     `requests[].setupRequest` 在每次发送前生成 UUID。
 *
 * 用法：
 *   node tools/bench-draw.mjs
 *   node tools/bench-draw.mjs --duration 20 --connections 100 --draw-concurrency 8 --users 24
 *   node tools/bench-draw.mjs --only a,b1
 *
 * 说明：`RATE_LIMIT=off` 是刻意的 —— 默认限流规则（单 IP 600/60s、单用户 300/60s、
 * 抽卡单用户 3/1s）会把压测结果变成"限流器吞吐"，而不是应用路径吞吐。
 * 限流的真实约束写在 docs/perf-baseline.md 的"这些数字不能证明什么"里。
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'
import { arch, cpus, platform, release, totalmem, version as osVersion } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const API_DIR = resolve(ROOT, 'apps/api-server')
const DEMO_PHONE = '13800008888'
const DEMO_CODE = '1234'
const SCENARIO_KEYS = ['a', 'b1', 'b2', 'b3']

const USAGE = `抽卡系统性能基线（真 HTTP + autocannon）

用法
  node tools/bench-draw.mjs [选项]

选项
  --duration <秒>          A 场景测量时长，默认 10
  --connections <n>        A 场景高并发连接数，默认 50（脚本会额外用 10 连接跑一次饱和对照）
  --draw-concurrency <n>   B2 同账号并发数，默认 8
  --users <n>              B3 一次性账号数，默认 32（每账号 3 抽）
  --port <n>               指定 API 端口；默认 0 = 每个场景自动挑空闲端口
  --only <列表>            只跑部分场景：a,b1,b2,b3（逗号分隔），默认全部
  -h, --help               显示本帮助

场景
  A   读路径吞吐：GET /api/v1/pools（登录态、限流关闭）
  B1  单账号串行抽卡：用种子余额（1200 钻 / 12 券 / 1 免费）能支撑的次数
  B2  同账号并发抽卡：验证 UserLock 把同一用户串行化（延迟叠加）
  B3  多用户并发抽卡：一次性新账号 × 每账号 3 抽，验证跨用户不互相排队

输出
  RPS / P50 / P95 / P99 / 错误数 / 样本量，以及每个场景的样本窗口与余额说明。
  环境（CPU / Node / OS / Docker / PG / Redis / 驱动模式）自动探测并打印。
  **这些数字只代表本机内存驱动、单进程、无限流；不能当作线上容量。**`

// ---------------------------------------------------------------------------
// 参数
// ---------------------------------------------------------------------------

function parseOptions(argv) {
  const options = {
    duration: 10,
    connections: 50,
    drawConcurrency: 8,
    users: 32,
    port: 0,
    only: new Set(SCENARIO_KEYS),
    help: false,
  }

  const int = (key, raw, min, max) => {
    const value = Number(raw)
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`--${key} 需要 ${min}~${max} 的整数，收到：${raw}`)
    }
    return value
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    if (!arg.startsWith('--')) throw new Error(`未知参数：${arg}\n\n${USAGE}`)
    const equalAt = arg.indexOf('=')
    const key = equalAt === -1 ? arg.slice(2) : arg.slice(2, equalAt)
    const value = equalAt === -1 ? argv[(index += 1)] : arg.slice(equalAt + 1)
    if (value === undefined) throw new Error(`--${key} 缺少值`)

    if (key === 'duration') options.duration = int(key, value, 1, 300)
    else if (key === 'connections') options.connections = int(key, value, 1, 1000)
    else if (key === 'draw-concurrency') options.drawConcurrency = int(key, value, 1, 64)
    else if (key === 'users') options.users = int(key, value, 1, 200)
    else if (key === 'port') options.port = int(key, value, 0, 65535)
    else if (key === 'only') {
      const keys = value.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
      if (keys.length === 0) throw new Error('--only 需要 a/b1/b2/b3 之一')
      for (const item of keys) {
        if (!SCENARIO_KEYS.includes(item)) throw new Error(`--only 不认识：${item}`)
      }
      options.only = new Set(keys)
    } else throw new Error(`未知参数：--${key}\n\n${USAGE}`)
  }
  return options
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const fmt = (value, digits = 1) =>
  Number.isFinite(value) ? value.toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : 'n/a'
const ms = (value) => `${fmt(value, 2)}ms`

/** 线性插值分位数（与 autocannon 的 hdr 直方图口径不同，这里对原始样本直接算） */
function percentile(sorted, p) {
  if (sorted.length === 0) return Number.NaN
  const position = (sorted.length - 1) * p
  const low = Math.floor(position)
  const high = Math.ceil(position)
  if (low === high) return sorted[low]
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low)
}

function describeSamples(values) {
  const sorted = [...values].sort((left, right) => left - right)
  return {
    n: sorted.length,
    min: sorted[0] ?? Number.NaN,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted[sorted.length - 1] ?? Number.NaN,
    mean: sorted.reduce((sum, value) => sum + value, 0) / (sorted.length || 1),
  }
}

async function freePort() {
  const server = createServer()
  await new Promise((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', done)
  })
  const { port } = server.address()
  await new Promise((done) => server.close(done))
  return port
}

function tcpProbe(host, port, timeoutMs = 400) {
  return new Promise((done) => {
    const socket = createConnection({ host, port })
    let settled = false
    const finish = (reachable) => {
      if (settled) return
      settled = true
      socket.destroy()
      done(reachable)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function dockerStatus() {
  const cli = spawnSync('docker', ['--version'], { encoding: 'utf8', timeout: 2000, windowsHide: true })
  if (cli.error) return `未安装 CLI（${cli.error.code ?? cli.error.message}）`
  if (cli.status !== 0) return 'CLI 不可用'
  const daemon = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
    encoding: 'utf8',
    timeout: 3000,
    windowsHide: true,
  })
  if (daemon.error || daemon.status !== 0) return `CLI 存在（${cli.stdout.trim()}），守护进程未运行`
  return `可用（client ${cli.stdout.trim()} / server ${daemon.stdout.trim()}）`
}

// ---------------------------------------------------------------------------
// API 子进程
// ---------------------------------------------------------------------------

let activeServer = null

async function stopProcess(child) {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') {
    // 只杀本脚本拉起的进程树，不按端口/进程名误杀
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } else {
    child.kill('SIGTERM')
  }
  await Promise.race([once(child, 'exit').catch(() => undefined), sleep(4000)])
  if (child.exitCode === null) child.kill('SIGKILL')
}

async function startApi({ rateLimit, port }) {
  const chosenPort = port > 0 ? port : await freePort()
  const env = {
    ...process.env,
    // 关键：屏蔽仓库里可能存在的 apps/api-server/.env（本机那份是 pg + redis）
    AICHAR_SKIP_DOTENV: '1',
    NODE_ENV: 'development',
    STORE_DRIVER: 'memory',
    DATABASE_URL: '',
    REDIS_URL: '',
    RATE_LIMIT: rateLimit,
    RATE_LIMIT_RULES: '',
    SEED: '1',
    PENDING_DELAY_MS: '0',
    TRUST_PROXY: '0',
    API_HOST: '127.0.0.1',
    PORT: String(chosenPort),
    JWT_KEYS: `bench-k1:${'0'.repeat(48)}`,
    JWT_ACTIVE_KID: '',
  }

  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: API_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })

  const logs = []
  const capture = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (!line.trim()) continue
      logs.push(line.trim())
      if (logs.length > 80) logs.shift()
    }
  }
  child.stdout.on('data', capture)
  child.stderr.on('data', capture)
  child.stdout.on('error', () => undefined)
  child.stderr.on('error', () => undefined)

  const baseUrl = `http://127.0.0.1:${chosenPort}`
  const deadline = Date.now() + 30_000
  try {
    for (;;) {
      if (child.exitCode !== null) {
        throw new Error(`API 进程提前退出（exit ${child.exitCode}）：\n${logs.join('\n')}`)
      }
      try {
        const response = await fetch(`${baseUrl}/api/v1/pools`, { signal: AbortSignal.timeout(1500) })
        if (response.ok) {
          const body = await response.json()
          if (body?.code === 0) break
        }
      } catch {
        // 端口还没监听，继续等
      }
      if (Date.now() > deadline) {
        throw new Error(`等待 API 就绪超时（30s）：\n${logs.join('\n')}`)
      }
      await sleep(120)
    }
  } catch (error) {
    await stopProcess(child)
    throw error
  }

  const storeLine = [...logs].reverse().find((line) => line.includes('store=')) ?? '(未捕获启动日志)'
  const server = {
    baseUrl,
    port: chosenPort,
    storeLine,
    async stop() {
      if (activeServer === server) activeServer = null
      await stopProcess(child)
    },
  }
  activeServer = server
  return server
}

async function withApi({ rateLimit, port }, task) {
  const api = await startApi({ rateLimit, port })
  try {
    return await task(api)
  } finally {
    await api.stop()
  }
}

// ---------------------------------------------------------------------------
// HTTP 请求（准备阶段：登录 / 钱包 / 卡池 / 领券）
// ---------------------------------------------------------------------------

async function apiRequest(url, { method = 'GET', token, body, timeoutMs = 10_000 } = {}) {
  const headers = { accept: 'application/json' }
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: response.status, json, text }
}

function expectOk(response, what) {
  if (!response.json || response.json.code !== 0) {
    const code = response.json?.code ?? '?'
    const message = response.json?.message ?? response.text.slice(0, 200)
    throw new Error(`${what} 失败：HTTP ${response.status} code=${code} message=${message}`)
  }
  return response.json.data
}

async function login(api, phone, code = DEMO_CODE) {
  const response = await apiRequest(`${api.baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    body: { type: 'sms', phone, code },
  })
  return expectOk(response, `登录 ${phone}`).accessToken
}

async function getWallet(api, token) {
  const response = await apiRequest(`${api.baseUrl}/api/v1/user/wallet`, { token })
  return expectOk(response, '读取钱包')
}

async function pickPool(api) {
  const list = expectOk(await apiRequest(`${api.baseUrl}/api/v1/pools`), '卡池列表')
  const onSale = Array.isArray(list.on) ? list.on : []
  if (onSale.length === 0) throw new Error('没有在售卡池，抽卡场景无法进行')
  // 优先：有免费单抽、无总次数上限（避免新手池 50 抽封顶影响结论）
  const chosen =
    onSale.find((pool) => pool.hasFreeDraw && pool.totalLimit === 0) ??
    onSale.find((pool) => pool.hasFreeDraw) ??
    onSale[0]
  const detail = expectOk(
    await apiRequest(`${api.baseUrl}/api/v1/pools/${encodeURIComponent(chosen.id)}`),
    '卡池详情',
  )
  if (typeof detail.poolVersion !== 'number') {
    throw new Error(`卡池 ${chosen.id} 没有返回 poolVersion，无法构造抽卡请求`)
  }
  return {
    id: detail.pool.id,
    code: detail.pool.code,
    name: detail.pool.name,
    hasFree: detail.hasFree,
    freeToday: detail.freeToday,
    costSingle: detail.costSingle,
    totalLimit: detail.totalLimit,
    poolVersion: detail.poolVersion,
  }
}

/** 单抽能结算多少次：免费 1 次（卡池支持时）+ 券 + 钻石（整单不混扣） */
function drawCapacity(wallet, pool) {
  const free = pool.hasFree ? Math.min(1, wallet.freeToday ?? 0) : 0
  const tickets = Math.max(0, wallet.ticket ?? 0)
  const diamonds = pool.costSingle > 0 ? Math.floor((wallet.diamond ?? 0) / pool.costSingle) : 0
  return free + tickets + diamonds
}

/**
 * 预热抽卡代码路径：用一次性账号真实抽 2 次（不碰被测账号的余额）。
 *
 * 为什么需要：全新进程里第一次抽卡要加载大量懒初始化（zod schema、卡牌索引、
 * `structuredClone` 首次调用等），实测首抽约 4~5ms，而热路径约 1.5ms。
 * 不预热的话 B1 的 20 个样本里会混入一次冷启动，P99 直接被它抬高。
 */
async function warmDrawPath(api, pool) {
  const token = await login(api, '13710000000', '123456')
  const claim = await apiRequest(`${api.baseUrl}/api/v1/tasks/t1/claim`, {
    method: 'POST',
    token,
    body: { requestId: randomUUID() },
  })
  if (!claim.json || claim.json.code !== 0) throw new Error('预热账号领取 t1 失败')
  for (let index = 0; index < 2; index += 1) {
    const response = await apiRequest(`${api.baseUrl}/api/v1/draw/execute`, {
      method: 'POST',
      token,
      body: {
        poolId: pool.id,
        times: 1,
        requestId: randomUUID(),
        expectedPoolVersion: pool.poolVersion,
      },
    })
    if (!response.json || response.json.code !== 0) {
      throw new Error(`预热抽卡失败：code=${response.json?.code ?? '?'}`)
    }
  }
}

// ---------------------------------------------------------------------------
// autocannon 场景
// ---------------------------------------------------------------------------

/**
 * 跑一个 autocannon 场景。
 *
 * - `duration`：稳态压测（场景 A），autocannon 自己按秒采样；
 * - `amount`：固定请求数（抽卡场景），配合 `setupRequest` 每次生成新 requestId。
 *
 * 同时自己收集每个响应的 `responseTime`：
 *  - autocannon 只暴露 p50/p97.5/p99，报告需要 p95；
 *  - 用"首请求发出 → 末响应收到"作为样本窗口，避免 amount 模式下
 *    autocannon 等下一个采样 tick（默认 1s）导致吞吐被低估。
 */
async function runBench({ url, connections, duration, amount, tokens, draw }) {
  const samples = []
  const codes = new Map()
  const messages = new Map()
  const httpStatus = new Map()
  const state = { firstSentAt: 0, lastResponseAt: 0, nextToken: 0 }
  const tokenList = tokens ?? []

  const requests = draw
    ? [
        {
          method: 'POST',
          path: '/api/v1/draw/execute',
          setupRequest(request) {
            request.body = JSON.stringify({
              poolId: draw.id,
              times: 1,
              requestId: randomUUID(),
              expectedPoolVersion: draw.poolVersion,
            })
            return request
          },
          onResponse(status, body) {
            let parsed = null
            try {
              parsed = JSON.parse(String(body))
            } catch {
              parsed = null
            }
            const code = typeof parsed?.code === 'number' ? parsed.code : 'invalid'
            codes.set(code, (codes.get(code) ?? 0) + 1)
            if (code !== 0) messages.set(code, parsed?.message ?? String(body).slice(0, 160))
          },
        },
      ]
    : undefined

  const config = {
    url,
    connections,
    timeout: 10,
    sampleInt: duration ? 250 : 20,
    ...(duration ? { duration } : { amount }),
    ...(requests ? { requests } : {}),
    setupClient(client) {
      const headers = { 'content-type': 'application/json' }
      if (tokenList.length > 0) {
        const token = tokenList[state.nextToken % tokenList.length]
        state.nextToken += 1
        headers.authorization = `Bearer ${token}`
      }
      client.requestIterator.setHeaders(headers)
      client.on('request', () => {
        if (state.firstSentAt === 0) state.firstSentAt = performance.now()
      })
      client.on('response', (status, _bytes, responseTime) => {
        state.lastResponseAt = performance.now()
        httpStatus.set(status, (httpStatus.get(status) ?? 0) + 1)
        samples.push(responseTime)
      })
    },
  }

  const result = await autocannon(config)
  const wallMs = Math.max(0, state.lastResponseAt - state.firstSentAt)
  // 用自己收集到的响应数，而不是 autocannon 的采样直方图：amount 模式下更精确
  const total = samples.length
  const rps = wallMs > 0 ? total / (wallMs / 1000) : 0
  const httpErrors = result.errors + result.timeouts + result.non2xx

  return {
    result,
    total,
    wallMs,
    rps,
    stats: describeSamples(samples),
    codes,
    messages,
    httpStatus,
    httpErrors,
  }
}

function printRun(name, run, extra = []) {
  const { stats } = run
  console.log(`  ${name}`)
  console.log(
    `    RPS ${fmt(run.rps)} | P50 ${ms(stats.p50)} | P95 ${ms(stats.p95)} | P99 ${ms(stats.p99)} | ` +
      `min ${ms(stats.min)} | max ${ms(stats.max)}`,
  )
  console.log(
    `    完成 ${fmt(run.total, 0)} | 样本 ${fmt(stats.n, 0)} | HTTP 错误 ${fmt(run.httpErrors, 0)} | ` +
      `样本窗口 ${fmt(run.wallMs, 1)}ms`,
  )
  const statuses = [...run.httpStatus.entries()].map(([code, count]) => `${code}×${count}`).join(' ')
  if (statuses) console.log(`    HTTP 状态：${statuses}`)
  if (run.codes.size > 0) {
    const codes = [...run.codes.entries()]
      .map(([code, count]) => `${code}×${count}`)
      .join(' ')
    console.log(`    业务码：${codes}`)
    for (const [code, message] of run.messages) console.log(`    code=${code} 信息：${message}`)
  }
  for (const line of extra) console.log(`    ${line}`)
}

// ---------------------------------------------------------------------------
// 场景
// ---------------------------------------------------------------------------

async function scenarioA(options) {
  console.log('\n[场景 A] 读路径吞吐：GET /api/v1/pools（登录态，RATE_LIMIT=off）')
  return withApi({ rateLimit: 'off', port: options.port }, async (api) => {
    const token = await login(api, DEMO_PHONE)
    console.log(`  · API :${api.port} · ${api.storeLine}`)
    // 预热 1s：让 V8 / DNS / 连接池进入稳态，不把冷启动算进样本
    await runBench({ url: `${api.baseUrl}/api/v1/pools`, connections: 10, duration: 1, tokens: [token] })
    // 饱和曲线：低并发（10）与指定并发各跑一次；两者 RPS 接近即说明服务端已到瓶颈
    const low = options.connections > 10
      ? await runBench({
          url: `${api.baseUrl}/api/v1/pools`,
          connections: 10,
          duration: options.duration,
          tokens: [token],
        })
      : null
    const run = await runBench({
      url: `${api.baseUrl}/api/v1/pools`,
      connections: options.connections,
      duration: options.duration,
      tokens: [token],
    })
    if (low) {
      printRun(`① 低并发 ${options.duration}s × 10 连接`, low)
    }
    printRun(`② ${options.duration}s × ${options.connections} 连接`, run)
    if (low) {
      console.log(
        `    → 10 连接 ${fmt(low.rps)} RPS / P50 ${ms(low.stats.p50)}；` +
          `${options.connections} 连接 ${fmt(run.rps)} RPS / P50 ${ms(run.stats.p50)} → ` +
          `RPS ${fmt(run.rps / Math.max(low.rps, 0.001), 2)}×，P50 ${fmt(run.stats.p50 / Math.max(low.stats.p50, 0.001), 2)}×：` +
          '加连接只加排队，说明服务端已饱和',
      )
    }
    return { key: 'a', run, low }
  })
}

async function scenarioB1(options) {
  console.log('\n[场景 B1] 单账号串行抽卡：种子余额能支撑多少次')
  return withApi({ rateLimit: 'off', port: options.port }, async (api) => {
    const token = await login(api, DEMO_PHONE)
    const pool = await pickPool(api)
    await warmDrawPath(api, pool)
    const wallet = await getWallet(api, token)
    const capacity = drawCapacity(wallet, pool)
    if (capacity < 1) throw new Error('种子账号没有可用的抽卡余额，B1 无法进行')
    console.log(
      `  · 卡池 ${pool.name}（${pool.id}）· 单抽 ${pool.costSingle} 钻 · poolVersion ${pool.poolVersion}`,
    )
    console.log('  · 已用一次性账号预热 2 抽（不计入被测账号余额）')
    console.log(
      `  · 钱包 钻 ${wallet.diamond} / 券 ${wallet.ticket} / 免费 ${wallet.freeToday} ` +
        `→ 可结算 ${capacity} 次（1 免费 + ${wallet.ticket} 券 + ${Math.floor(wallet.diamond / pool.costSingle)} 钻）`,
    )
    const run = await runBench({
      url: api.baseUrl,
      connections: 1,
      amount: capacity,
      tokens: [token],
      draw: pool,
    })
    printRun(
      `autocannon amount=${capacity} × 1 连接（严格串行，每次新 requestId）`,
      run,
      [`余额受限：N=${capacity}，不是吞吐上限；第 ${capacity + 1} 次会因余额不足被拒（本场景不发送）`],
    )
    return { key: 'b1', run, pool, wallet, capacity }
  })
}

async function scenarioB2(options) {
  console.log('\n[场景 B2] 同账号并发抽卡：UserLock 串行化的直接对照')
  return withApi({ rateLimit: 'off', port: options.port }, async (api) => {
    const token = await login(api, DEMO_PHONE)
    const pool = await pickPool(api)
    await warmDrawPath(api, pool)
    const wallet = await getWallet(api, token)
    const capacity = drawCapacity(wallet, pool)
    // 3 次校准 + 8 次串行 + 8 次并发 = 19 次，落在种子余额 20 次以内
    const amount = Math.min(options.drawConcurrency, Math.floor((capacity - 3) / 2))
    if (amount < 2) throw new Error(`余额只够 ${capacity} 次，B2 需要 3 次校准 + 两组并发样本`)
    console.log(
      `  · 同一账号（u_10001）：先串行校准，再用相同请求数做 "串行 8 次 vs 8 连接同时发" 对照`,
    )

    const calibration = await runBench({
      url: api.baseUrl,
      connections: 1,
      amount: 3,
      tokens: [token],
      draw: pool,
    })
    const serial = await runBench({
      url: api.baseUrl,
      connections: 1,
      amount,
      tokens: [token],
      draw: pool,
    })
    const concurrent = await runBench({
      url: api.baseUrl,
      connections: amount,
      amount,
      tokens: [token],
      draw: pool,
    })

    printRun(`① 串行校准 amount=3 × 1 连接（取 P50 作为单次参考）`, calibration)
    printRun(`② 串行 amount=${amount} × 1 连接`, serial)
    printRun(`③ 并发 amount=${amount} × ${amount} 连接（同一账号）`, concurrent)

    const single = serial.stats.p50
    const perRequest = concurrent.wallMs / amount
    const idealRps = (amount / Math.max(single, 0.001)) * 1000
    console.log(
      `    → ${amount} 并发总窗口 ${fmt(concurrent.wallMs, 1)}ms ÷ ${amount} = ${ms(perRequest)}/请求；` +
        `单次参考 ${ms(single)} → 窗口 ≈ ${fmt(concurrent.wallMs / Math.max(single, 0.001), 1)}× 单次` +
        '（真并行应 ≈1×，说明请求在排队）',
    )
    console.log(
      `    → 实测 ${fmt(concurrent.rps)} RPS；理想并行上界 ${fmt(idealRps)} RPS（${amount} ÷ ${ms(single)}），` +
        `只用到 ${fmt((concurrent.rps / Math.max(idealRps, 0.001)) * 100, 1)}%；` +
        `P50 ${ms(serial.stats.p50)} → ${ms(concurrent.stats.p50)}（排队）`,
    )
    return { key: 'b2', run: concurrent, serial, calibration, pool, capacity, amount }
  })
}

async function scenarioB3(options) {
  console.log('\n[场景 B3] 多用户并发抽卡：一次性账号 × 每账号 3 抽')
  return withApi({ rateLimit: 'off', port: options.port }, async (api) => {
    const pool = await pickPool(api)
    await warmDrawPath(api, pool)
    // 同一进程内的串行基线：同一台机器、同一个 API 进程，后面与多用户并发直接对比
    const demoToken = await login(api, DEMO_PHONE)
    const demoWallet = await getWallet(api, demoToken)
    const demoCapacity = drawCapacity(demoWallet, pool)
    const baseline =
      demoCapacity >= 2
        ? await runBench({
            url: api.baseUrl,
            connections: 1,
            amount: demoCapacity,
            tokens: [demoToken],
            draw: pool,
          })
        : null
    if (baseline) printRun(`① 同进程串行基线 amount=${demoCapacity} × 1 连接（种子账号）`, baseline)

    console.log(
      `  · 卡池 ${pool.name}（${pool.id}）· 准备 ${options.users} 个一次性账号（登录 + 领取 t1 券）…`,
    )
    const users = []
    for (let index = 0; index < options.users; index += 1) {
      // 11 位手机号；每个场景都是全新进程，所以这些账号每次都是"新用户"
      const phone = `139${String(10_000_000 + index).slice(-8)}`
      const token = await login(api, phone, '123456')
      const claim = await apiRequest(`${api.baseUrl}/api/v1/tasks/t1/claim`, {
        method: 'POST',
        token,
        body: { requestId: randomUUID() },
      })
      if (!claim.json || claim.json.code !== 0) {
        throw new Error(`账号 ${phone} 领取 t1 失败：code=${claim.json?.code ?? '?'}`)
      }
      const wallet = await getWallet(api, token)
      users.push({ phone, token, wallet, capacity: drawCapacity(wallet, pool) })
    }
    const perUser = Math.min(...users.map((user) => user.capacity))
    if (perUser < 1) throw new Error('一次性账号没有可用抽卡次数，B3 无法进行')
    const amount = perUser * users.length
    const walletSample = users[0].wallet
    console.log(
      `  · 每账号余额：钻 ${walletSample.diamond} / 券 ${walletSample.ticket} / 免费 ${walletSample.freeToday} ` +
        `→ 每账号 ${perUser} 抽，合计 ${amount} 抽（${users.length} 个账号同时发，互相不共享用户锁）`,
    )
    const run = await runBench({
      url: api.baseUrl,
      connections: users.length,
      amount,
      tokens: users.map((user) => user.token),
      draw: pool,
    })
    printRun(`② 多用户并发 amount=${amount} × ${users.length} 连接（每连接一个独立账号）`, run)
    if (baseline) {
      console.log(
        `    → 多用户 ${fmt(run.rps)} RPS vs 单账号串行 ${fmt(baseline.rps)} RPS = ` +
          `${fmt(run.rps / Math.max(baseline.rps, 0.001), 2)}×；` +
          `跨用户不共享 UserLock，但同一 Node 进程只有一个事件循环`,
      )
    }
    return { key: 'b3', run, baseline, pool, users, perUser, amount }
  })
}

// ---------------------------------------------------------------------------
// 报告
// ---------------------------------------------------------------------------

async function detectEnvironment() {
  const [postgres, redis] = await Promise.all([tcpProbe('127.0.0.1', 5432), tcpProbe('127.0.0.1', 6379)])
  return {
    time: new Date(),
    node: process.version,
    platform: platform(),
    release: release(),
    osVersion: osVersion(),
    arch: arch(),
    cpu: (cpus()[0]?.model ?? 'unknown').replace(/\s+/g, ' ').trim(),
    cores: cpus().length,
    memoryGiB: totalmem() / 1024 ** 3,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    docker: dockerStatus(),
    postgres,
    redis,
  }
}

function printEnvironment(env, options) {
  console.log('='.repeat(78))
  console.log('抽卡系统性能基线 · tools/bench-draw.mjs')
  console.log('='.repeat(78))
  console.log('环境（脚本自动探测）')
  console.log(`  时间        ${env.time.toISOString()}（${env.timezone}）`)
  console.log(`  Node        ${env.node}（${env.arch}）`)
  console.log(`  OS          ${env.platform} ${env.release} · ${env.osVersion}`)
  console.log(`  CPU         ${env.cpu} × ${env.cores} 逻辑核`)
  console.log(`  内存        ${fmt(env.memoryGiB, 1)} GiB`)
  console.log(`  Docker      ${env.docker}`)
  console.log(`  PostgreSQL  127.0.0.1:5432 ${env.postgres ? '可连接' : '未监听'}`)
  console.log(`  Redis       127.0.0.1:6379 ${env.redis ? '可连接' : '未监听'}`)
  console.log('  API 驱动    memory（单进程；子进程强制 AICHAR_SKIP_DOTENV=1，覆盖 .env）')
  console.log('  限流        off（场景 A/B1/B2/B3 均关闭，避免测成限流器吞吐）')
  console.log(`  参数        duration=${options.duration}s connections=${options.connections} ` +
    `drawConcurrency=${options.drawConcurrency} users=${options.users}`)
  console.log('  说明        所有请求都走真实 TCP/HTTP；没有 in-process 调用，也没有 mock')
}

const NOTES = [
  '本表是**本机内存驱动 + 单进程 + 无限流**的实测值，不是线上容量。',
  '抽卡场景受种子余额限制：B1 的 N 就是余额能结算的次数，不能据此声称任何 RPS 上限。',
  'A 的 RPS 是应用路径上限；默认限流规则下单 IP 仅 600/60s（≈10 rps）、单用户 300/60s（≈5 rps）。',
  '架构文档的 5000 QPS / P99<150ms 是目标值，与本文件的实测值不可混为一谈。',
]

function printNotes() {
  console.log('\n读数前必看')
  for (const note of NOTES) console.log(`  - ${note}`)
}

async function main() {
  const options = parseOptions(process.argv.slice(2))
  if (options.help) {
    console.log(USAGE)
    return
  }

  const env = await detectEnvironment()
  printEnvironment(env, options)

  const results = []
  if (options.only.has('a')) results.push(await scenarioA(options))
  if (options.only.has('b1')) results.push(await scenarioB1(options))
  if (options.only.has('b2')) results.push(await scenarioB2(options))
  if (options.only.has('b3')) results.push(await scenarioB3(options))

  console.log('\n' + '='.repeat(78))
  console.log('汇总（详细口径见 docs/perf-baseline.md）')
  for (const item of results) {
    const { stats } = item.run
    console.log(
      `  ${item.key.toUpperCase().padEnd(2)} RPS ${fmt(item.run.rps).padStart(9)} | ` +
        `P50 ${ms(stats.p50).padStart(8)} | P95 ${ms(stats.p95).padStart(8)} | ` +
        `P99 ${ms(stats.p99).padStart(8)} | 错误 ${fmt(item.run.httpErrors, 0).padStart(5)} | ` +
        `N ${fmt(stats.n, 0)}`,
    )
  }
  printNotes()
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (activeServer) void activeServer.stop()
    process.exitCode = signal === 'SIGINT' ? 130 : 143
  })
}

main().catch((error) => {
  console.error(`\n[bench] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
