/**
 * 记录与统计域（U09 / U10 / U11）。
 *
 * ## 三条数据纪律
 *
 * 1. **只读自己的**：所有查询都先按 `row.userId === userId` 过滤。越权与"不存在"
 *    返回同一个 404，不泄露他人记录的存在性。
 * 2. **不重排记录**：`store.records` 的写入方式就是"跨批次新在前、批内 seq 升序"
 *    （与前端按批次分组渲染直接对齐）。这里再按 `createdAt` 排序会把同一批十连
 *    拆散（同批 10 条时间戳相同，排序不稳定），表现为"十连结果顺序乱跳"。
 * 3. **不编造统计**：没有样本就给 0（例如没有任何 SSR 时平均垫抽 = 0），
 *    统计页面的数字一旦是"猜的"，理性消费提示就失去意义。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  DrawRecordDetailSchema,
  DrawRecordItemSchema,
  DrawRecordListSchema,
  DrawStatsSchema,
} from '@aichar/shared/schema'
import type {
  CursorPage,
  DrawRecordDetail,
  DrawRecordItem,
  DrawRecordList,
  DrawStats,
} from '@aichar/shared/schema'
import { PAY_TYPE, RARITY } from '@aichar/shared/types'
import { ALL_CARD_IDS } from '@aichar/game-config'
import { paginate } from '../../common/envelope.js'
import { notFound } from '../../common/errors.js'
import { optInt, pageSize } from '../../common/validate.js'
import { RuntimeConfigService } from '../../infra/runtime-config.service.js'
import { AssetService } from '../../infra/asset.service.js'
import { StoreService } from '../../infra/store.service.js'
import type { RecordEntity } from '../../infra/store.js'
import type { RawQuery } from '../pool/pool.service.js'

@Injectable()
export class RecordService {
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(RuntimeConfigService) private readonly config: RuntimeConfigService,
    @Inject(AssetService) private readonly asset: AssetService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  // ---------------------------------------------------------------------------
  // U09 抽卡记录列表
  // ---------------------------------------------------------------------------

  /**
   * 游标分页记录列表。
   *
   * 过滤在**原始数组上**做（保持存储顺序），映射只做字段裁剪 ——
   * 如果把过滤写在 map 之后，顺序虽不变，但每页都要先把全部记录转成 DTO，
   * 记录量大时是纯浪费。
   *
   * 同时是 t6「查看一次抽卡记录」的触发点。
   */
  listRecords(userId: string, query: RawQuery): DrawRecordList {
    const rarityFilter = optInt(query.rarity)
    const poolFilter = query.poolId ? this.config.findPool(query.poolId)?.id ?? query.poolId : null

    const rows = this.store.records
      .filter((row) => row.userId === userId)
      .filter((row) => (rarityFilter === null ? true : row.rarity === rarityFilter))
      .filter((row) => (poolFilter === null ? true : row.poolId === poolFilter))
      .map((row) => this.toItem(row))

    // t6「查看一次抽卡记录」：读接口里推进任务进度，放在"过滤完自己的记录"之后。
    // 为什么在 GET 里写进度不算 bug：`asset.taskOf` 是 get-or-create 的幂等读，
    // `bumpTask` 用 `Math.min(target, …)` 夹取且 `completedAt` 只写一次，本任务
    // `targetValue=1`，所以翻十页进度仍是 1、绝不会重复计数；
    // 换来的好处是任务进度随任何一次 GET 自然带出，前端"红点"无需额外轮询接口。
    // 本方法强制登录（`@CurrentUser({required:true})`），userId 必然非空，无需判空。
    this.asset.bumpTask(userId, 't6')

    const page: CursorPage<DrawRecordItem> = paginate(rows, query.cursor, pageSize(query.size))
    return DrawRecordListSchema.parse(page)
  }

  // ---------------------------------------------------------------------------
  // U10 流水详情
  // ---------------------------------------------------------------------------

  /**
   * 单条记录详情：把"可复现判定"的四要素（seed / algorithmVersion / poolVersion /
   * pitySnapshot）一并给出，事后能重算这一抽。
   *
   * 审计四要素里 `seed`/`algorithmVersion`/`poolVersion` 以**批次**为准（批次是结算单位），
   * `pitySnapshot` 取记录自带的快照 —— 批次结构里不冗余保存抽前状态，记录才是快照的
   * 唯一真源；两者混用会读到"已推进后"的保底值，重放必然对不上。
   */
  recordDetail(userId: string, recordId: string): DrawRecordDetail {
    const record = this.store.records.find(
      (row) => row.recordId === recordId && row.userId === userId,
    )
    if (!record) throw notFound('记录不存在')

    const batch = this.store.batches.find(
      (item) => item.batchId === record.batchId && item.userId === userId,
    )
    const snapshot = record.pitySnapshot

    return DrawRecordDetailSchema.parse({
      record: this.toItem(record),
      seed: batch?.seed ?? record.seed,
      algorithmVersion: batch?.algorithmVersion ?? record.algorithmVersion,
      pitySnapshot: {
        pityGroup: snapshot.pityGroup,
        sinceLastSsr: snapshot.sinceLastSsr,
        sinceLastSrAbove: snapshot.sinceLastSrAbove,
        upMissCount: snapshot.upMissCount,
        usedCount: snapshot.usedCount,
      },
      // 契约要求正整数：历史批次缺版本号时兜底为 1（0 会被 schema 直接拒掉）
      poolVersion: Math.max(1, batch?.poolVersion ?? record.poolVersion),
      ruleVersion: record.ruleVersion ?? batch?.ruleVersion ?? null,
      drawIndex: record.drawIndex,
    })
  }

  // ---------------------------------------------------------------------------
  // U11 抽卡统计
  // ---------------------------------------------------------------------------

  /**
   * 统计页 + 理性消费"查看统计"出口共用。
   *
   * `totalDiamondCost` / `totalTicketCost` 走**批次**而不是记录：扣费发生在批次上
   * （一单一次扣），按记录累加会把十连算成 10 次扣费。
   * 免费次数（`payType=1`）不计入任何一个消耗口径 —— 它不是"花掉的资产"。
   */
  stats(userId: string): DrawStats {
    const rows = this.store.records.filter((row) => row.userId === userId)

    const ssrCount = rows.filter((row) => row.rarity === RARITY.SSR).length
    const srCount = rows.filter((row) => row.rarity === RARITY.SR).length
    const rCount = rows.filter((row) => row.rarity === RARITY.R).length
    const nCount = rows.filter((row) => row.rarity === RARITY.N).length
    const totalDraws = rows.length

    const cost = this.store.batches
      .filter((batch) => batch.userId === userId)
      .reduce(
        (acc, batch) => {
          if (batch.payType === PAY_TYPE.DIAMOND) acc.diamond += batch.costAmount
          else if (batch.payType === PAY_TYPE.TICKET) acc.ticket += batch.costAmount
          return acc
        },
        { diamond: 0, ticket: 0 },
      )

    // `owned` 的 key 是 `${userId}:${cardId}`，key 前缀不能反查归属，必须按实体字段过滤
    const owned = [...this.store.owned.values()].filter((item) => item.userId === userId).length
    const total = ALL_CARD_IDS.length

    return DrawStatsSchema.parse({
      totalDraws,
      ssrCount,
      srCount,
      rCount,
      nCount,
      ssrRate: totalDraws > 0 ? ssrCount / totalDraws : 0,
      avgPityForSsr: this.avgPityOf(rows.filter((row) => row.rarity === RARITY.SSR)),
      totalDiamondCost: cost.diamond,
      totalTicketCost: cost.ticket,
      collectRate: {
        owned,
        total,
        percent: total > 0 ? owned / total : 0,
      },
      byRarity: { r2: nCount, r3: rCount, r4: srCount, r5: ssrCount },
      byPool: this.byPoolOf(rows),
    })
  }

  // ---------------------------------------------------------------------------
  // 内部工具
  // ---------------------------------------------------------------------------

  /**
   * 逐抽记录 → U09/U10 的 item 形状。
   *
   * 显式列字段而不是 `{ ...row }`：`RecordEntity` 里的 `userId` / `seed` /
   * `pitySnapshot` / `poolVersion` / `drawIndex` 属于内部审计字段，混进列表会
   * 让客户端误以为可以依赖它们，也让 DTO 变得无法收敛。
   */
  private toItem(row: RecordEntity): DrawRecordItem {
    return DrawRecordItemSchema.parse({
      recordId: row.recordId,
      batchId: row.batchId,
      seq: row.seq,
      poolId: row.poolId,
      poolName: row.poolName,
      cardId: row.cardId,
      cardName: row.cardName,
      rarity: row.rarity,
      isUp: row.isUp,
      isNew: row.isNew,
      isPityTriggered: row.isPityTriggered,
      pityType: row.pityType,
      createdAt: row.createdAt,
    })
  }

  /**
   * 平均垫抽：把 SSR 的 `drawIndex` 排序后求**相邻差值**均值。
   *
   * 为什么不是"drawIndex 均值"：垫抽的定义是"两次 SSR 之间抽了多少次"，
   * 直接对位置求均值会被第一个 SSR 之前的抽数污染（新号第一个 SSR 抽了 5 次，
   * 会被算成垫抽 5，之后每 80 抽一个的都白算了）。
   * 只有一个 SSR 时只能取它自己的位置（此时它就是"首个 SSR 的垫抽数"）。
   */
  private avgPityOf(ssrRows: readonly RecordEntity[]): number {
    if (ssrRows.length === 0) return 0

    // drawIndex 按保底组独立累计，必须按 pityGroup 分组求间隔，避免跨池相减失真
    const byGroup = new Map<string, number[]>()
    for (const row of ssrRows) {
      const group = row.pitySnapshot?.pityGroup ?? row.poolId
      const list = byGroup.get(group) ?? []
      list.push(row.drawIndex)
      byGroup.set(group, list)
    }

    const gaps: number[] = []
    for (const indexes of byGroup.values()) {
      const sorted = [...indexes].sort((a, b) => a - b)
      if (sorted.length === 1) {
        gaps.push(sorted[0] ?? 0)
        continue
      }
      for (let index = 1; index < sorted.length; index += 1) {
        gaps.push((sorted[index] ?? 0) - (sorted[index - 1] ?? 0))
      }
    }

    if (gaps.length === 0) return 0
    const mean = gaps.reduce((acc, gap) => acc + gap, 0) / gaps.length
    // 保留 1 位小数：垫抽均值给到小数位就够，多给会让前端排版抖动
    return Number(mean.toFixed(1))
  }

  /** 按卡池聚合：`draws` 为该池抽数，`ssr` 为其中 SSR 数（顺序 = 首次出现顺序） */
  private byPoolOf(rows: readonly RecordEntity[]): DrawStats['byPool'] {
    const map = new Map<string, { poolId: string; poolName: string; draws: number; ssr: number }>()
    for (const row of rows) {
      const current = map.get(row.poolId) ?? {
        poolId: row.poolId,
        poolName: row.poolName,
        draws: 0,
        ssr: 0,
      }
      current.draws += 1
      if (row.rarity === RARITY.SSR) current.ssr += 1
      map.set(row.poolId, current)
    }
    return [...map.values()]
  }
}
