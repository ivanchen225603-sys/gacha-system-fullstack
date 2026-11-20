/**
 * 常驻演示数据重置 worker（仅供 UI 按钮审计使用，不参与生产运行）。
 *
 * driver.mjs 通过 stdin 每写一行触发一次「清空演示账号 + 重新播种」，
 * stdout 回一行 OK / ERR。避免每个按钮 spawn 一次 node+tsx（约 0.85s/次）。
 * 刻意不跑 migrate：表结构在测试前已由 db:reset-demo 建好。
 */
import 'reflect-metadata'
import { APP_CONFIG } from '../src/config.js'
import { createPool } from '../src/infra/pg/database.js'
import { PgUnitOfWork } from '../src/infra/pg/uow.js'
import { DEMO_USER_ID } from '../src/infra/seed.js'
import { AdminStateService } from '../src/modules/admin/admin.state.js'

async function main(): Promise<void> {
  if (!APP_CONFIG.databaseUrl) throw new Error('缺少 DATABASE_URL')
  const pool = createPool(APP_CONFIG.databaseUrl, 2)
  const uow = new PgUnitOfWork(pool, new AdminStateService())
  process.stdout.write('READY\n')

  let buf = ''
  let busy = false
  const queue: string[] = []

  async function run(): Promise<void> {
    if (busy || queue.length === 0) return
    busy = true
    const line = queue.shift() as string
    try {
      await uow.purgeUser(DEMO_USER_ID)
      await uow.ensureSeeded(true)
      process.stdout.write(`OK ${line}\n`)
    } catch (error) {
      process.stdout.write(`ERR ${String(error instanceof Error ? error.message : error).slice(0, 160)}\n`)
    } finally {
      busy = false
      void run()
    }
  }

  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => {
    buf += chunk
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line) queue.push(line)
    }
    void run()
  })
  process.stdin.on('end', () => { void pool.end() })
}

main().catch((error: unknown) => {
  process.stdout.write(`FATAL ${String(error instanceof Error ? error.message : error)}\n`)
  process.exit(1)
})
