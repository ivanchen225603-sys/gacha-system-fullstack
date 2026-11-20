/**
 * 数据库运维脚本：
 *   pnpm --filter @aichar/api-server db:migrate      # 应用 deploy/schema.pg.sql（幂等）+ 写种子
 *   pnpm --filter @aichar/api-server db:reset-demo   # 演示账号数据清空并重新播种（联调/自动化测试前用）
 * 连接串读 DATABASE_URL（apps/api-server/.env）。
 */
import 'reflect-metadata'
import { APP_CONFIG } from '../src/config.js'
import { createPool, migrate } from '../src/infra/pg/database.js'
import { PgUnitOfWork } from '../src/infra/pg/uow.js'
import { DEMO_USER_ID } from '../src/infra/seed.js'
import { AdminStateService } from '../src/modules/admin/admin.state.js'

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'migrate'
  if (!APP_CONFIG.databaseUrl) throw new Error('缺少 DATABASE_URL')
  const pool = createPool(APP_CONFIG.databaseUrl, 2)
  try {
    await migrate(pool)
    const uow = new PgUnitOfWork(pool, new AdminStateService())
    if (command === 'reset-demo') {
      await uow.purgeUser(DEMO_USER_ID)
      console.info(`已清空演示账号 ${DEMO_USER_ID} 的数据`)
    }
    const seeded = await uow.ensureSeeded(true)
    const { rows } = await pool.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
    )
    console.info(`迁移完成：${rows.length} 张表；种子写入 admin=${seeded.admin} demo=${seeded.demo}`)
  } finally {
    await pool.end()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
