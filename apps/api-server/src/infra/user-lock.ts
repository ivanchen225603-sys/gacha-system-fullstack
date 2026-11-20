/**
 * 按用户串行执行器。
 *
 * 为什么需要它：抽卡是"读保底状态 → 判定 → 扣费 → 写保底状态"的复合操作。
 * 生产上用 `{u:userId}` Redis Cluster hash tag 把同一用户固定在同一 slot，
 * 借 Lua 单线程天然串行（01 §2.1，零分布式锁）。内存实现里等价物就是
 * 这里：同一 userId 的任务排成一条链，前一个结束（无论成败）才跑下一个。
 *
 * ★ 注意：这是**应用内**串行，多实例部署时必须换成 Redis 原子脚本，
 *   否则两台机器的锁互不可见。`DRAW_ENGINE=redis` 时走 Lua 路径。
 */
export class UserLock {
  private readonly tails = new Map<string, Promise<unknown>>()

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    // 前一个任务失败不能卡死后续任务，所以两条分支都接上 task
    const next = previous.then(task, task)
    // 尾巴上挂一个"永不 reject"的引用，避免未处理拒绝 + 内存泄漏
    this.tails.set(
      key,
      next.then(
        () => undefined,
        () => undefined,
      ),
    )
    return next
  }

  /** 仅供测试：等待所有在途任务结束 */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.tails.values()])
  }
}
