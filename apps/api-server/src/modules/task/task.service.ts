/**
 * 任务域（U20 列表 / U21 领取）的领域逻辑。
 *
 * ## 为什么进度与领取要分成两件事
 *
 * `AssetService.bumpTask` 只负责把 `progress` 推到 `targetValue` 并写 `completedAt`，
 * **绝不发奖**；发奖只发生在用户点"领取"这条路径上（U21）。这样做的理由是
 * 幂等与"账实相符"：如果推进即发奖，抽卡链路（可能被重试、可能并发）就会成为
 * 一条发奖链路，重复推进 = 重复入账，且没有第二个可幂等的锚点。
 *
 * ## 为什么所有写操作都在 UserLock 内
 *
 * U21 是"读进度行 → 判完成 → 写 claimedAt → 发奖"的复合操作。放开并发就是
 * "双击领取按钮发两份奖励" —— Nest 的 async 处理会让两个请求在 `await` 点交错。
 * 按 userId 串行后，第二个请求进锁时看到的必然是 `claimedAt != null`，于是走回放分支。
 * 语义等价于生产上的 `SELECT ... FOR UPDATE`。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  ClaimRequestSchema,
  ClaimResultSchema,
  ERROR_CODE,
  TaskListSchema,
} from '@aichar/shared/schema'
import type { ClaimResult, TaskList } from '@aichar/shared/schema'
import { CURRENCY, type CurrencyType, type RewardType } from '@aichar/shared/types'
import { TASKS, type TaskFixture } from '@aichar/game-config'
import { nextMidnight, nowTs } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import { keyOf, type TaskProgressEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { UserLock } from '../../infra/user-lock.js'

/**
 * 任务奖励类型 → 钱包币种。
 *
 * 两套编号是**故意不同**的：`reward_type` 是运营配置口径（1 抽卡券 / 2 星尘 / 3 钻石），
 * `currency` 是账本口径（1 钻石 / 2 抽卡券 / 3 星尘）。写错一位就会"领了券却到账钻石"，
 * 所以映射表集中放在这里，只此一处。
 */
const REWARD_CURRENCY: Record<RewardType, CurrencyType> = {
  1: CURRENCY.TICKET,
  2: CURRENCY.DUST,
  3: CURRENCY.DIAMOND,
}

@Injectable()
export class TaskService {
  /**
   * `@Inject` 是**必须**的，不是冗余写法。
   *
   * 本仓库用 `tsx`（esbuild）直跑 TS，而 esbuild 不支持
   * `emitDecoratorMetadata` —— `design:paramtypes` 为空，Nest 只能按"0 参构造"
   * 调 `new TaskService()`，三个依赖全是 `undefined`（运行时才炸，编译期看不出来）。
   * 显式 token 后既不依赖元数据，换成 tsc/swc 编译也照样工作。
   */
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(AssetService) private readonly asset: AssetService,
    @Inject(UserLock) private readonly lock: UserLock,
  ) {}

  private get store() {
    return this.storeService.store
  }

  /**
   * U20 任务列表。
   *
   * 只列 `enabled` 的任务（下架任务不该出现在玩家视野里），按 `sortWeight` 降序 ——
   * 与商店/卡池一致，权重是运营唯一需要理解的排序字段。
   * `unclaimedCount` 由服务端算好：红点逻辑三端都要用，放在前端会各写一遍。
   */
  list(userId: string): TaskList {
    const at = nowTs()

    const list = TASKS.filter((task) => task.enabled)
      .slice()
      .sort((left, right) => right.sortWeight - left.sortWeight)
      .map((task) => {
        // `taskOf` 是"取或建"：首次访问的用户也会拿到 0 进度的行，列表不需要区分
        const row = this.asset.taskOf(userId, task)
        return {
          taskId: task.id,
          group: task.group,
          groupLabel: task.groupLabel,
          name: task.name,
          desc: task.desc,
          rewardType: task.rewardType,
          rewardAmount: task.rewardAmount,
          rewardText: task.rewardText,
          progress: row.progress,
          // target 取自配置而非进度行：进度行会随周期重建，配置才是真源
          target: task.targetValue,
          completed: row.completedAt !== null,
          claimed: row.claimedAt !== null,
          action: task.action,
        }
      })

    return TaskListSchema.parse({
      list,
      dailyResetAt: nextMidnight(at),
      unclaimedCount: list.filter((item) => item.completed && !item.claimed).length,
    })
  }

  /**
   * U21 任务领取（幂等）。
   *
   * `requestId` 只做契约校验：进度行没有 requestId 列，真正的幂等锚点是
   * `claimedAt` —— 一个任务在一个周期内只可能被领一次，时间戳就足够唯一。
   * 保留 requestId 是为了将来加"领取流水反查"时不必改接口。
   */
  async claim(userId: string, taskId: string, body: unknown): Promise<ClaimResult> {
    parseOrThrow(ClaimRequestSchema, body)
    return this.lock.run(userId, () => Promise.resolve(this.claimInLock(userId, taskId)))
  }

  /** 锁内执行：这里不允许出现第二个 await，否则串行失效 */
  private claimInLock(userId: string, taskId: string): ClaimResult {
    const task = TASKS.find((item) => item.id === taskId)
    // 下架任务按"不存在"处理：避免前端缓存了旧列表还能继续领
    if (!task || !task.enabled) throw new AppError(ERROR_CODE.NOT_FOUND, '任务不存在')

    // 只认当前周期的进度行。没有行 = 这个周期从未被推进过，按"不存在"处理（不是"未完成"）
    const row = this.currentProgressOf(userId, task)
    if (!row) throw new AppError(ERROR_CODE.NOT_FOUND, '任务进度不存在')
    if (row.completedAt === null) throw new AppError(ERROR_CODE.TASK_NOT_COMPLETED)

    const at = nowTs()
    // 幂等：已领取不报错（弱网重试会走到这里），奖励不再发第二次
    if (row.claimedAt === null) {
      row.claimedAt = at
      const currency = REWARD_CURRENCY[task.rewardType]
      this.asset.grant(userId, currency, task.rewardAmount, 'task', task.id, `任务：${task.name}`)
    }

    const wallet = this.asset.walletOf(userId)
    return ClaimResultSchema.parse({
      taskId: task.id,
      rewardType: task.rewardType,
      rewardAmount: task.rewardAmount,
      currency: { diamond: wallet.diamond, ticket: wallet.ticket, dust: wallet.dust },
      // 回放时用首次领取的时间，客户端据此判断"这是同一笔奖励"
      claimedAt: row.claimedAt ?? at,
    })
  }

  /**
   * 查当前周期的进度行（**只读，不创建**）。
   *
   * 故意不用 `asset.taskOf`：它是"取或建"，在这里会把"从未推进过"写成
   * "已存在但 0 进度"，凭空多出一行脏数据，也让 404 / 30012 的语义变得不可测。
   */
  private currentProgressOf(userId: string, task: TaskFixture): TaskProgressEntity | undefined {
    return this.store.tasks.get(keyOf(userId, task.id, this.asset.periodKeyOf(task)))
  }
}
