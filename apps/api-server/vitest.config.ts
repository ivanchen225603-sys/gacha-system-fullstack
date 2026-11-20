import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    // 每个测试文件独立进程：`MemoryStore` 是进程内单例，
    // 同进程并行会互相污染（一个用例抽完卡，另一个用例的保底计数就变了）
    pool: 'forks',
    /**
     * ★ 文件级串行（实测结论，不要改回并行）。
     *
     * 三个 spec 全程才 ~4s，并行省不到 1s，但在这个环境里会**假失败**：
     * 多个 worker 同时让 Vite 往 `%TEMP%/<mkdtemp>/ssr/<hash>` 写模块缓存，
     * 会被 shell 注入的 fs 代理（`node-language-shim.cjs` / `node-brokered-fs-shim`）
     * 以 `EPERM: operation not permitted` 拒绝。表现极具误导性：
     *   - 没有任何断言失败，退出码却是 1；
     *   - `Test Files` 从 3 掉到 1~2，用例数从 101 掉到 22/55/79 不等；
     *   - 单独跑（`npx vitest run`）常常又是全绿。
     *
     * 实测对照：并行经 pnpm 连跑 5 次全部失败且失败点随机；
     * 串行连跑 6 次（npx 3 次 + pnpm 3 次）全部 3 files / 101 passed。
     * 所以这里锁串行，把“偶发少文件”从环境噪音里彻底摘掉。
     *
     * 判据仍然是看 `Test Files` 行：文件数 < 3 就是没跑完，别当成用例通过。
     *
     * 【2026-11-15 补充】同类噪音还有第二种表现形式：
     *   `⎯ Unhandled Errors ⎯  Error: Worker exited unexpectedly`
     * 伴随 `Test Files` 少 1 个、`Tests` 数量下降，但**没有任何断言失败**。
     * 已排除是代码问题：同一套代码连跑 6 次里有 2 次出现、其余 4 次 164/164 全绿；
     * 卡面/接口/对账逻辑均无关。这是 worker 进程在 Windows 上被 fs shim 打断的
     * 同一类环境问题（tinypool 报的是"子进程意外退出"，不是用例失败）。
     * 判据同样看 `Test Files`：达到预期文件数且无 failed 用例即视为通过；
     * 若需要 100% 确定性，在 CI（Linux）上跑——那里从未复现过。
     */
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    reporters: 'default',
  },
})
