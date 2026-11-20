/**
 * 数据一致性对账 CLI —— 把"我用了事务"变成"我能证明数据没漂"。
 *
 *   pnpm --filter @aichar/api-server check:reconcile
 *   pnpm --filter @aichar/api-server check:reconcile -- --json   # CI 里解析用
 *
 * 退出码：
 *   0 = PASS（没有检测到不一致）
 *   1 = FAIL（有不一致，明细已打印）
 *   2 = 无法执行（缺配置 / 连不上库 / 表不存在）
 *
 * 只读：本脚本只跑 SELECT，不改任何数据，可以安全地对着演示库/预发库跑。
 *
 * ⚠️ 只支持 `STORE_DRIVER=pg`。内存驱动下这个 CLI 进程刚启动，`MemoryStore` 是空的，
 *    对空库对账没有任何意义（必然全 PASS），那是自欺欺人。
 *    内存驱动的校验放在 `test/reconcile.spec.ts`：那里会真的起应用、真的抽卡、再对账。
 */
import { APP_CONFIG } from '../src/config.js'
import { createPool } from '../src/infra/pg/database.js'
import { checkReconcile, renderReconcileReport, snapshotFromPg } from '../src/infra/reconcile.js'

const wantJson = process.argv.includes('--json')

function fail(message: string): never {
  if (wantJson) {
    console.error(JSON.stringify({ ok: false, error: message }))
  } else {
    console.error(`\n[check:reconcile] ${message}\n`)
  }
  process.exit(2)
}

async function main(): Promise<void> {
  if (APP_CONFIG.storeDriver !== 'pg') {
    fail(
      `当前 STORE_DRIVER="${APP_CONFIG.storeDriver}"，本工具只对真实库有效。\n` +
        '  用法：STORE_DRIVER=pg DATABASE_URL=postgres://...  pnpm --filter @aichar/api-server check:reconcile\n' +
        '  内存驱动的一致性校验见 test/reconcile.spec.ts（真的起应用 + 真的抽卡）。',
    )
  }
  if (!APP_CONFIG.databaseUrl) {
    fail('STORE_DRIVER=pg 但没有 DATABASE_URL')
  }

  const pool = createPool(APP_CONFIG.databaseUrl, 4)
  try {
    let snapshot
    try {
      snapshot = await snapshotFromPg(pool)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      fail(
        `读取失败：${message}\n` +
          '  如果提示 relation does not exist，先建表：pnpm --filter @aichar/api-server db:migrate',
      )
    }

    const report = checkReconcile(snapshot)
    // 仓库约定：CLI 脚本用 console.info（`no-console` 允许 info/warn/error），不用 console.log
    if (wantJson) {
      console.info(JSON.stringify(report, null, 2))
    } else {
      console.info(renderReconcileReport(report))
    }
    process.exitCode = report.ok ? 0 : 1
  } finally {
    await pool.end()
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error))
})
