/**
 * 图鉴与重复卡转化（U12 / U13 / U14 / U15）。
 *
 * ## 为什么每个入口都按 `userId` 过滤
 *
 * 旧 mock 用的是全局单例 `store.inventory`（一个用户一张图鉴），迁移到服务端后
 * `store.owned` 的 key 是 `${userId}:${cardId}`。少一处过滤就是**跨用户数据串号**
 * ——A 的 SSR 出现在 B 的图鉴里，这类问题在联调时极难定位，所以本文件里
 * 每一次 `owned` / `records` / `converts` 的访问都带上 `userId` 判定，
 * 不做"先取全量再筛"以外的任何隐式假设。
 *
 * ## 为什么转化必须进 `UserLock`
 *
 * 转化是"读数量 → 校验 ≥1 → 扣数量 → 入账"的复合写。同一用户双击（同一个
 * requestId 之外还会出现两个不同 requestId）会让两条请求读到同一个 count，
 * 于是把同一张卡卖掉两次、发两笔钻石。锁的粒度与抽卡保持一致（用户级串行），
 * 语义上等价于生产上的 Redis 单 slot 串行。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  CardDetailSchema,
  ConvertRequestSchema,
  ConvertResultSchema,
  ERROR_CODE,
  MarkReadRequestSchema,
  MarkReadResultSchema,
  MyCardListSchema,
} from '@aichar/shared/schema'
import type {
  CardDetail,
  ConvertRequest,
  ConvertResult,
  MarkReadResult,
  MyCardItem,
  MyCardList,
} from '@aichar/shared/schema'
import { convertTotal } from '@aichar/shared/domain'
import { RARITY } from '@aichar/shared/types'
import { ALL_CARD_IDS, findCard, requireCard } from '@aichar/game-config'
import { nowTs, paginate } from '../../common/envelope.js'
import { AppError, notFound } from '../../common/errors.js'
import { optInt, pageSize, parseOrThrow } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import { keyOf, type OwnedCardEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { UserLock } from '../../infra/user-lock.js'
import { ViewService } from '../../infra/view.service.js'

/** U12 的排序口径：默认按最近获得，另两种是图鉴页的筛选条 */
type SortBy = 'obtainedAt' | 'rarity' | 'count'

/** U12 查询参数（Express 的 query 全是字符串，转数字统一交给 `optInt` / `pageSize`） */
export interface MyCardQuery {
  rarity?: string
  series?: string
  /** `'1'` 表示只看未读的新卡 */
  isNew?: string
  sortBy?: string
  cursor?: string
  size?: string
}

/** U13 详情页来源记录的展示条数 */
const SOURCE_LIMIT = 5

@Injectable()
export class CollectionService {
  // 每个参数都显式写 `@Inject(token)`：本仓库用 tsx(esbuild) 直跑，esbuild **不实现**
  // `emitDecoratorMetadata`，`design:paramtypes` 恒为 undefined，Nest 会按"零参构造"
  // 实例化，四个依赖全是 undefined（直到第一次 `this.store` 才炸）。
  // 显式 token 不依赖元数据，且在 tsc / swc 下同样有效。
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(ViewService) private readonly view: ViewService,
    @Inject(AssetService) private readonly asset: AssetService,
    @Inject(UserLock) private readonly lock: UserLock,
  ) {}

  private get store() {
    return this.storeService.store
  }

  // ---------------------------------------------------------------------------
  // U12 我的图鉴
  // ---------------------------------------------------------------------------

  /**
   * 我的图鉴（含收集率摘要）。
   *
   * `summary` 与筛选**解耦**，三个字段都是全量口径：
   *   - `total` = 配置里的全部卡牌数（分母，收集率要稳定）；
   *   - `owned` = 该用户拥有的**种数**（分子，不受 rarity/series/isNew 影响）；
   *   - `byRarity` = 按稀有度的**已拥有**种数，同样不受筛选影响。
   *
   * 为什么必须解耦（原实现这里算错了，`owned` 用的是筛选后的行数）：
   * 前端图鉴页用 `summary.total - summary.owned` 画"未获得剪影"格，
   * 一旦用户筛了 SSR，`owned` 从 12 掉到 1 → 剪影暴涨到 45 格；
   * 同时"已拥有 1/46"这种收集率是没意义的。筛选后的结果条数请读 `paged.total`。
   */
  listMine(userId: string, query: MyCardQuery): MyCardList {
    const rarity = optInt(query.rarity)
    const series = typeof query.series === 'string' && query.series.trim() !== ''
      ? query.series.trim()
      : null
    const onlyNew = query.isNew === '1' || query.isNew === 'true'
    const sortBy: SortBy =
      query.sortBy === 'rarity' || query.sortBy === 'count' ? query.sortBy : 'obtainedAt'

    const rows: MyCardItem[] = []
    // 摘要用全量聚合，与下面的筛选循环分开走：两者口径不同，混在一起就会重犯
    // "total 是全局、owned 是筛选后"的错误。
    const summary = { owned: 0, r2: 0, r3: 0, r4: 0, r5: 0 }
    for (const entity of this.store.owned.values()) {
      // 分表键在 key 前缀上，但 value 里也存了 userId —— 两者都要认，
      // 避免将来换成 MySQL 时只是 key 规则变了、过滤条件却没跟上。
      if (entity.userId !== userId) continue
      const card = requireCard(entity.cardId)

      summary.owned += 1
      if (card.rarity === RARITY.N) summary.r2 += 1
      else if (card.rarity === RARITY.R) summary.r3 += 1
      else if (card.rarity === RARITY.SR) summary.r4 += 1
      else if (card.rarity === RARITY.SSR) summary.r5 += 1

      if (rarity !== null && card.rarity !== rarity) continue
      if (series !== null && card.series !== series) continue
      if (onlyNew && !entity.isNew) continue
      rows.push(this.toMyCardItem(entity, card))
    }

    rows.sort((a, b) => {
      if (sortBy === 'rarity') return b.rarity - a.rarity || b.lastObtainedAt - a.lastObtainedAt
      if (sortBy === 'count') return b.count - a.count || b.lastObtainedAt - a.lastObtainedAt
      return b.lastObtainedAt - a.lastObtainedAt
    })

    // 图鉴读口是"事实可能已变化但没人通知任务系统"的兜底同步点：
    // 抽卡写路径已经同步过一次（draw.service），这里再同步一次是为了覆盖
    // 种子、兑换、以及历史数据等不经过抽卡的变更。`syncCollectionTask` 内部
    // 用 `ownedCountOf` 全量种数判定，**不受本次请求的筛选条件影响**
    // —— 早前用 `rows.length` 会在"筛选 rarity=2"时把种数算小，属真实缺陷。
    this.asset.syncCollectionTask(userId)

    const paged = paginate(rows, query.cursor, pageSize(query.size))

    return MyCardListSchema.parse({
      ...paged,
      summary: {
        total: ALL_CARD_IDS.length,
        owned: summary.owned,
        byRarity: { r2: summary.r2, r3: summary.r3, r4: summary.r4, r5: summary.r5 },
      },
    })
  }

  // ---------------------------------------------------------------------------
  // U13 卡牌详情
  // ---------------------------------------------------------------------------

  /**
   * 卡牌详情（含转化预览）。
   *
   * 未拥有的卡也要能打开：图鉴页的"未点亮"格子就是靠它拿静态信息的，
   * 所以 `card.firstObtainedAt` 用 `0` 而不是 `null`（契约里它是非空时间戳），
   * 真正的"是否拥有"看 `owned` 字段。
   *
   * ★ 这里有两个同名但**类型不同**的 `firstObtainedAt`，切勿"统一"：
   *   - `card.firstObtainedAt`：`MyCardItemSchema` 的字段，`zTs` 非负整数 → 未拥有填 `0`；
   *   - 顶层 `firstObtainedAt`：`zTs.nullable()` → 未拥有填 `null`（"从未获得"才是 null）。
   * 一个是"卡牌对象内的占位值"，一个是"可空的事实"，改成同一个值必有一边违约。
   */
  detail(userId: string, cardId: string): CardDetail {
    const card = findCard(cardId)
    if (!card) throw notFound('卡牌不存在')

    const record = this.store.owned.get(keyOf(userId, cardId))
    const owned = record !== undefined
    const count = record?.count ?? 0
    const preview = convertTotal(card.rarity, count, 1)

    // 来源记录：只看自己的抽卡记录，最近 5 条，新在前
    // （`records` 是 unshift 维护的，天然按 createdAt 降序）
    const sources = this.store.records
      .filter((row) => row.userId === userId && row.cardId === cardId)
      .slice(0, SOURCE_LIMIT)
      .map((row) => ({ poolId: row.poolId, poolName: row.poolName, obtainedAt: row.createdAt }))

    return CardDetailSchema.parse({
      card: {
        cardId: card.id,
        name: card.name,
        title: card.title,
        rarity: card.rarity,
        series: card.series,
        attr: card.attr,
        style: card.style,
        color: card.color,
        tagline: card.tagline,
        count,
        firstObtainedAt: record?.firstObtainedAt ?? 0,
        description: card.description,
        imageUrl: card.imageUrl ?? '',
        thumbUrl: card.thumbUrl ?? '',
        rarityEffect: card.rarityEffect,
      },
      owned,
      count,
      firstObtainedAt: record?.firstObtainedAt ?? null,
      sources,
      convertPreview: {
        diamond: preview.diamond,
        dust: preview.dust,
        convertibleCount: preview.maxConvertible,
        disabledReason: this.convertDisabledReason(owned, preview.maxConvertible),
      },
    })
  }

  /** 置灰原因：服务端给文案，三端按钮状态一致（前端不拼文案） */
  private convertDisabledReason(owned: boolean, maxConvertible: number): string | null {
    if (!owned) return '尚未获得该卡牌'
    if (maxConvertible === 0) return '仅有一张，不可转化'
    return null
  }

  // ---------------------------------------------------------------------------
  // U14 重复卡转化
  // ---------------------------------------------------------------------------

  /** 转化（幂等键：`userId + requestId`，同一键永远只结算一次） */
  async convert(userId: string, body: unknown): Promise<ConvertResult> {
    const input = parseOrThrow(ConvertRequestSchema, body)
    return this.lock.run(userId, async () => this.settleConvert(userId, input))
  }

  private settleConvert(userId: string, input: ConvertRequest): ConvertResult {
    // ---- ① 幂等回放：DONE 的请求直接给首次结果，绝不二次入账
    const settled = this.store.converts.find(
      (row) => row.userId === userId && row.requestId === input.requestId,
    )
    if (settled) {
      // `ConvertLogEntity` 只记收益不记余额快照，所以回放时用**当前**钱包与
      // 当前持有数补齐 `newCount` / `currency`：这两项是展示字段，收益金额才是
      // 结算事实，保证"同一 requestId 不会多发一次奖励"即可。
      const current = this.store.owned.get(keyOf(userId, settled.cardId))
      return ConvertResultSchema.parse({
        diamondGain: settled.diamondGain,
        dustGain: settled.dustGain,
        newCount: current?.count ?? 0,
        currency: this.walletSnapshot(userId),
      })
    }

    // ---- ② 数量校验：没拥有 / 只剩一张都不可转化（否则图鉴会变黑）
    const record = this.store.owned.get(keyOf(userId, input.cardId))
    if (!record || record.count - input.count < 1) {
      throw new AppError(ERROR_CODE.CARD_COUNT_NOT_ENOUGH)
    }

    const card = requireCard(input.cardId)
    const gain = convertTotal(card.rarity, record.count, input.count)
    const at = nowTs()

    // ---- ③ 扣持有数
    record.count -= input.count

    // ---- ④ 入账：必须走 AssetService，它内部写流水；直接改 wallet 会导致账实不符
    this.asset.grant(userId, 1, gain.diamond, 'convert', card.id, `${card.name} 重复转化`)
    this.asset.grant(userId, 3, gain.dust, 'convert', card.id, `${card.name} 重复转化`)

    // ---- ⑤ 记幂等事实（回放依据）
    this.store.converts.push({
      userId,
      cardId: card.id,
      count: input.count,
      diamondGain: gain.diamond,
      dustGain: gain.dust,
      requestId: input.requestId,
      createdAt: at,
    })

    return ConvertResultSchema.parse({
      diamondGain: gain.diamond,
      dustGain: gain.dust,
      newCount: record.count,
      currency: this.walletSnapshot(userId),
    })
  }

  // ---------------------------------------------------------------------------
  // U15 清除新卡标记
  // ---------------------------------------------------------------------------

  /**
   * 清除新卡标记。
   *
   * 天然幂等：只对 `isNew === true` 的行计数并翻转，重复调用第二次返回 `cleared: 0`。
   * 不在入参里做"必须存在"的校验 —— 客户端可能把整页 cardId 全传上来，
   * 其中夹着已下架或未拥有的卡，不该因此整单失败。
   */
  markRead(userId: string, body: unknown): MarkReadResult {
    const input = parseOrThrow(MarkReadRequestSchema, body)
    let cleared = 0
    for (const cardId of new Set(input.cardIds)) {
      const record = this.store.owned.get(keyOf(userId, cardId))
      if (record && record.isNew) {
        record.isNew = false
        cleared += 1
      }
    }
    return MarkReadResultSchema.parse({ cleared })
  }

  // ---------------------------------------------------------------------------
  // 内部映射
  // ---------------------------------------------------------------------------

  private toMyCardItem(entity: OwnedCardEntity, card: ReturnType<typeof requireCard>): MyCardItem {
    return {
      cardId: card.id,
      name: card.name,
      title: card.title,
      rarity: card.rarity,
      series: card.series,
      attr: card.attr,
      style: card.style,
      color: card.color,
      tagline: card.tagline,
      imageUrl: card.imageUrl ?? '',
      thumbUrl: card.thumbUrl ?? '',
      count: entity.count,
      isNew: entity.isNew,
      firstObtainedAt: entity.firstObtainedAt,
      lastObtainedAt: entity.lastObtainedAt,
    }
  }

  /** U14 出参只需要钻石与星尘两项，取快照避免手算余额口径不一致 */
  private walletSnapshot(userId: string): { diamond: number; dust: number } {
    const snapshot = this.view.currencySnapshot(userId)
    return { diamond: snapshot.diamond, dust: snapshot.dust }
  }
}
