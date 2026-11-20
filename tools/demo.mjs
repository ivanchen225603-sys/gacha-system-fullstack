/** Local-only portfolio launcher. Does not write .env or touch unrelated databases. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(resolve(root, 'package.json'))
const userRequire = createRequire(resolve(root, 'apps/user-uniapp/package.json'))
const mode = process.argv[2] ?? 'start'
const isE2E = mode === 'e2e' || mode === 'e2e-services'
const usesLocalServices = mode === 'start-services' || mode === 'e2e-services'
const adminRequire = createRequire(resolve(root, 'apps/admin-web/package.json'))
const compose = ['compose', '-f', resolve(root, 'compose.yaml'), '-p', 'gacha-portfolio-demo']
const databaseUrl = usesLocalServices && process.env.DATABASE_URL
  ? process.env.DATABASE_URL
  : 'postgres://gacha_demo:local-demo-only@127.0.0.1:55432/gacha_demo'
const testDatabaseUrl = 'postgres://gacha_demo:local-demo-only@127.0.0.1:55432/gacha_test'
const redisUrl = usesLocalServices && process.env.REDIS_URL
  ? process.env.REDIS_URL
  : 'redis://127.0.0.1:56379/0'
const children = new Set()
let closing = false

function start(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: root, stdio: 'inherit', detached: process.platform !== 'win32', ...options,
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  child.once('error', () => children.delete(child))
  return child
}

async function run(command, args, options = {}) {
  const child = start(command, args, options)
  const [code, signal] = await once(child, 'exit')
  if (code !== 0) throw new Error(`${command} failed (${signal ?? code})`)
}

function terminate(child) {
  if (!child.pid) return
  if (process.platform === 'win32') {
    // Only this launcher's process tree; never kill by process name or port.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try { process.kill(-child.pid, 'SIGTERM') } catch { /* already exited */ }
  }
}

function stopChildren() {
  closing = true
  for (const child of children) terminate(child)
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopChildren()
    console.log(usesLocalServices
      ? '\n已停止本次启动的应用进程，本机 PostgreSQL 和 Redis 继续运行。'
      : '\n已停止本次启动的应用进程，数据库容器和数据保留。关闭容器：node tools/demo.mjs stop')
    process.exitCode = signal === 'SIGINT' ? 130 : 143
  })
}

async function assertFree(port) {
  const server = createServer()
  await new Promise((done, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', done)
  })
  await new Promise((done) => server.close(done))
}

async function waitFor(url, child) {
  const deadline = Date.now() + 60_000
  while (!closing && Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode) throw new Error(`启动进程提前退出：${url}`)
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) })
      if (response.ok) return
    } catch { /* wait for startup */ }
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(`等待服务超时或操作已取消：${url}`)
}

async function main() {
  if (!['start', 'start-services', 'test', 'e2e', 'e2e-services', 'stop'].includes(mode)) {
    throw new Error('用法：node tools/demo.mjs [start|start-services|test|e2e|e2e-services|stop]')
  }
  if (usesLocalServices) {
    const db = new URL(databaseUrl)
    const redis = new URL(redisUrl)
    const loopback = (host) => ['127.0.0.1', 'localhost', '[::1]'].includes(host)
    if (!['postgres:', 'postgresql:'].includes(db.protocol) || !loopback(db.hostname)
      || !['/gacha_demo', '/gacha_demo_test'].includes(db.pathname) || db.search) {
      throw new Error('本地服务模式仅允许本机隔离 gacha_demo / gacha_demo_test 数据库，不接受连接查询参数。')
    }
    if (redis.protocol !== 'redis:' || !loopback(redis.hostname) || redis.search) {
      throw new Error('本地服务模式仅允许本机隔离 Redis。')
    }
    if (isE2E && (process.env.DATABASE_URL || process.env.REDIS_URL) && process.env.DEMO_ALLOW_RESET !== '1') {
      throw new Error('覆盖服务地址时必须设置 DEMO_ALLOW_RESET=1，确认这是可重置演示账号的隔离测试库。')
    }
  }
  if (mode === 'stop') {
    await run('docker', [...compose, 'stop'])
    return
  }
  // Fail before starting containers when the application ports are occupied.
  if (mode !== 'test') {
    await assertFree(3000)
    await assertFree(5173)
    await assertFree(5174)
  }
  // CI supplies isolated service containers at the same fixed local addresses.
  if (!usesLocalServices) await run('docker', [...compose, 'up', '-d', '--wait'])
  if (closing) return

  const baseEnv = { ...process.env, AICHAR_SKIP_DOTENV: '1', CI: '1' }
  if (mode === 'test') {
    console.log('仅重置 gacha_test.public；保留 gacha_demo。')
    await run(process.execPath, [require.resolve('vitest/vitest.mjs'), 'run'], {
      cwd: resolve(root, 'apps/api-server'),
      env: { ...baseEnv, NODE_ENV: 'test', TEST_DATABASE_URL: testDatabaseUrl, TEST_REDIS_URL: 'redis://127.0.0.1:56379/15' },
    })
    return
  }

  await run(process.execPath, ['--import', 'tsx', 'scripts/build.ts'], {
    cwd: resolve(root, 'packages/design-tokens'), env: baseEnv,
  })
  const demoEnv = {
    ...baseEnv, NODE_ENV: 'development', API_HOST: '127.0.0.1', PORT: '3000',
    STORE_DRIVER: 'pg', DATABASE_URL: databaseUrl, SEED: '1',
    REDIS_URL: redisUrl, REDIS_PREFIX: 'gacha-demo:', RATE_LIMIT: 'redis',
    JWT_KEYS: `demo:${randomBytes(32).toString('hex')}`, JWT_ACTIVE_KID: 'demo',
    TRUST_PROXY: '0', RATE_LIMIT_RULES: '', PENDING_DELAY_MS: '0', JWT_SECRET: '',
  }
  const api = start(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: resolve(root, 'apps/api-server'), env: demoEnv,
  })
  await waitFor('http://127.0.0.1:3000/api/v1/app/bootstrap', api)
  if (closing) return
  const uniBin = resolve(dirname(userRequire.resolve('@dcloudio/vite-plugin-uni/package.json')), 'bin/uni.js')
  const web = start(process.execPath, [uniBin, '-p', 'h5', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
    cwd: resolve(root, 'apps/user-uniapp'),
    env: { ...baseEnv, NODE_ENV: 'development', VITE_USE_MOCK: '0', VITE_API_BASE: 'http://127.0.0.1:3000' },
  })
  await waitFor('http://127.0.0.1:5173', web)
  const adminBin = resolve(dirname(adminRequire.resolve('vite/package.json')), 'bin/vite.js')
  const admin = start(process.execPath, [adminBin, '--host', '127.0.0.1', '--port', '5174', '--strictPort'], {
    cwd: resolve(root, 'apps/admin-web'),
    env: { ...baseEnv, NODE_ENV: 'development', VITE_USE_MOCK: '0', VITE_API_BASE: 'http://127.0.0.1:3000' },
  })
  await waitFor('http://127.0.0.1:5174', admin)
  if (isE2E) {
    // The existing suite resets only u_10001 in this isolated demonstration DB.
    await run(process.execPath, [require.resolve('@playwright/test/cli'), 'test'], {
      env: { ...demoEnv, E2E_BASE: 'http://127.0.0.1:5173', E2E_ADMIN_BASE: 'http://127.0.0.1:5174' },
    })
    await run(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '--config', 'playwright.admin.config.ts'], {
      env: { ...demoEnv, ADMIN_E2E: '1', E2E_BASE: 'http://127.0.0.1:5173', E2E_ADMIN_BASE: 'http://127.0.0.1:5174' },
    })
    if (process.env.DEMO_RECORD === '1') {
      await run(process.execPath, [resolve(root, 'tools/record-admin-demo.mjs')], {
        env: { ...demoEnv, E2E_ADMIN_BASE: 'http://127.0.0.1:5174', E2E_API_BASE: 'http://127.0.0.1:3000' },
      })
    }
    stopChildren()
  } else {
    console.log('\n演示：http://127.0.0.1:5173 ｜13800008888 + 任意4–6位数字（模拟登录，不发送短信）')
    console.log('后台：http://127.0.0.1:5174 ｜使用页面标注的模拟管理员登录')
    console.log('仅供本机演示，不要用隧道或端口转发公开；Ctrl+C 停止应用。')
    await Promise.race([once(api, 'exit'), once(web, 'exit'), once(admin, 'exit')])
    if (!closing) throw new Error('应用进程已退出，停止另一个进程。')
  }
}

main().catch((error) => {
  if (!closing) {
    console.error(`[demo] ${error.message}`)
    process.exitCode = 1
  }
  stopChildren()
})
