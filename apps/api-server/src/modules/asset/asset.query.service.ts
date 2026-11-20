/**
 * 资源域**查询**服务（U16 钱包 / U17 货币流水 / U18 券包 / U19 背包）。
 *
 * ## 为什么这个模块几乎只读
 *
 * 资产的所有写入口已经收敛到 `infra/asset.service.ts`（`grant` / `deduct` / `pushLedger`）。
 * 一旦查询侧也持有"改余额"的能力，迟早有人在这里直接 `wallet.diamond -= x`，
 * 结果是"余额对得上、流水对不上"，事后无法对账。所以本文件唯一的副作用是
 * **券状态回写**：它不动余额，只是把"读时判定出来的过期"落成事实，避免每次列表重算。
 *
 * ## 为什么类名叫 `AssetQueryService`
 *
 * `infra/asset.service.ts` 里已有一个 `AssetService`（全局资产写入口，由 @Global 的
 * CoreModule 注入）。同名会让 import 打架，也会让调用方分不清"这次是查还是改"，
 * 因此查询侧显式带 `Query` 后缀。`AssetModule` / `AssetController` 名字保持契约不变。
 *
 * ## 多用户隔离
 *
 * 旧 mock（`packages/api-mock/src/handlers/resource.ts`）是单用户全局单例，直接照搬会
 * 让 A 用户看到 B 用户的流水/券/道具。这里所有读取都先按 `userId` 过滤，
 * 语义上等价于"按 user_id 分片后只读本分片"。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  CouponListSchema,
  ItemListSchema,
  LedgerListSchema,
  WalletSchema,
} from '@aichar/shared/schema'
import type {
  Coupon,
  CouponList,
  Item,
  ItemList,
  LedgerItem,
  LedgerList,
  Wallet,
} from '@aichar/shared/schema'
import { bizTypeName } from '@aichar/shared/constants'
import { CURRENCY_LABEL, RARITY } from '@aichar/shared/types'
import { nowTs, paginate, todayKey } from '../../common/envelope.js'
import { optInt, pageSize } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import type { CouponEntity, ItemEntity, LedgerEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'

/** U17 查询参数：全部可选；脏值按"未传"处理，避免一个错参数把整页打挂 */
export interface LedgerQuery {
  /** 1 钻石 / 2 抽卡券 / 3 星尘 */
  currency?: string
  /** 业务类型（draw / convert / task / shop / compensation / gift / free） */
  bizType?: string
  /** 游标分页游标（不透明串，客户端只回传） */
  cursor?: string
  /** 每页条数（1~100，默认 20） */
  size?: string
}

/** 背包道具类型 → 中文名（01 §5.2.5：文案由服务端下发，前端不维护映射表） */
const ITEM_TYPE_NAME: Record<ItemType, string> = {
  1: '抽卡券',
  2: '徽章',
  3: '自选卡',
  4: '头像框',
  5: '券包',
}

type ItemType = 1 | 2 | 3 | 4 | 5

/** schema 里 `itemType` 是 union literal，越界记录必须过滤而不是硬转 */
function isItemType(value: number): value is ItemType {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

/**
 * 会"消耗星尘"的业务类型。
 * 抽卡不花星尘（只花免费次数/抽卡券/钻石），所以星尘支出只有商店兑换与重复卡转化。
 */
const DUST_COST_BIZ_TYPES: readonly string[] = ['shop', 'convert']

/** 券包里承载的券类型：只收"可直接抵扣抽卡次数"的券（schema 冻结为 literal(1)） */
const COUPON_TYPE_DRAW = 1

@Injectable()
export class AssetQueryService {
  constructor(
    // 显式 `@Inject` 而不是靠类型推导：本仓库用 tsx(esbuild) 直跑，esbuild 不输出
    // `design:paramtypes`，纯类型推导式注入在运行时会把依赖注成 undefined。
    // `@Inject` 只覆盖 token，与 tsc/swc 构建并存，不改变类签名与契约。
    @Inject(StoreService) private readonly storeService: StoreService,
    /** 全局资产写入口：这里只用 `walletOf()`，它负责跨天重置 `freeToday` */
    @Inject(AssetService) private readonly asset: AssetService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  // ---------------------------------------------------------------------------
  // U16 钱包 / 资源总览
  // ---------------------------------------------------------------------------

  /**
   * 钱包快照 + 抽卡统计 + 今日消耗。
   *
   * 余额一律经 `asset.walletOf(userId)` 取：只有它会在跨天时把 `freeToday` 回满，
   * 直接读 `store.wallets.get()` 会漏掉重置（表现为"新的一天免费次数还是 0"）。
   */
  walletOf(userId: string): Wallet {
    const at = nowTs()
    const wallet = this.asset.walletOf(userId)

    const records = this.store.records.filter((row) => row.userId === userId)
    const totalDraws = records.length
    const ssrCount = records.filter((row) => row.rarity === RARITY.SSR).length
    // 平均出货间隔：总抽数 / SSR 数。没抽过或没出过 SSR 时给 0，避免出现 Infinity
    const avgPity = totalDraws > 0 && ssrCount > 0 ? Number((totalDraws / ssrCount).toFixed(1)) : 0

    return WalletSchema.parse({
      diamond: wallet.diamond,
      ticket: wallet.ticket,
      dust: wallet.dust,
      freeToday: wallet.freeToday,
      freeDate: wallet.freeDate,
      drawStats: { totalDraws, ssrCount, avgPity },
      todayCost: this.todayCostOf(userId, at),
    })
  }

  /**
   * 今日消耗（按配置时区切日，与 `todayKey()` 同口径）。
   *
   * 钻石/抽卡券从**批次**聚合：批次是"一次付费行为"的真源（含 payType 与金额），
   * 比反查流水更直接，也不会把"任务奖励消耗"混进来。
   * 星尘没有抽卡入口，只能从流水取今天 shop/convert 的支出。
   */
  private todayCostOf(
    userId: string,
    at: number,
  ): { diamond: number; ticket: number; dust: number } {
    const day = todayKey(at)

    let diamond = 0
    let ticket = 0
    for (const batch of this.store.batches) {
      if (batch.userId !== userId) continue
      if (todayKey(batch.createdAt) !== day) continue
      // payType=1（免费次数）不花钱，只有 2 抽卡券 / 3 钻石计入消耗
      if (batch.payType === 3) diamond += batch.costAmount
      else if (batch.payType === 2) ticket += batch.costAmount
    }

    let dust = 0
    for (const row of this.store.ledger) {
      if (row.userId !== userId) continue
      if (row.currency !== 3) continue
      if (todayKey(row.createdAt) !== day) continue
      if (!DUST_COST_BIZ_TYPES.includes(row.bizType)) continue
      // 流水带符号，支出为负；消耗口径用绝对值
      dust += Math.abs(row.changeAmount)
    }

    return { diamond, ticket, dust }
  }

  // ---------------------------------------------------------------------------
  // U17 货币流水
  // ---------------------------------------------------------------------------

  /** 货币流水分页：只读自己的，`currency` / `bizType` 为可选过滤条件 */
  ledgerOf(userId: string, query: LedgerQuery = {}): LedgerList {
    const currency = optInt(query.currency)
    const bizType =
      typeof query.bizType === 'string' && query.bizType.length > 0 ? query.bizType : null

    const rows = this.store.ledger
      .filter((row) => row.userId === userId)
      .filter((row) => (currency === null ? true : row.currency === currency))
      .filter((row) => (bizType === null ? true : row.bizType === bizType))
      .map((row) => this.toLedgerItem(row))

    // 内存 store 的 ledger 是 unshift 写入，天然"新在前"；换成 DB 时由 ORDER BY id DESC 保证
    const paged = paginate(rows, query.cursor ?? null, pageSize(query.size))
    return LedgerListSchema.parse(paged)
  }

  /** 实体 → DTO：`currencyName` / `bizTypeName` 在服务端翻译（前端不维护映射表） */
  private toLedgerItem(row: LedgerEntity): LedgerItem {
    return {
      ledgerId: row.ledgerId,
      currency: row.currency,
      currencyName: CURRENCY_LABEL[row.currency],
      bizType: row.bizType,
      bizTypeName: bizTypeName(row.bizType),
      changeAmount: row.changeAmount,
      balanceAfter: row.balanceAfter,
      // schema 里 refId 是 `z.string()`（非 nullable），"无关联单据"用空串表达
      refId: row.refId ?? '',
      remark: row.remark,
      createdAt: row.createdAt,
    }
  }

  // ---------------------------------------------------------------------------
  // U18 券包
  // ---------------------------------------------------------------------------

  /**
   * 券包列表。
   *
   * 两个取舍写在代码里而不是文档里：
   *  1. **过期读时判定 + 回写**：`status='valid'` 且已过 `expireAt` 视为 `expired`；
   *     `used` 不回写成 `expired`（已用掉的券过期后仍是"已用"，否则用户会以为券没用就被吞了）。
   *     没有定时任务扫表的情况下，"读时判定"是最不会被漏掉的实现。
   *  2. **只承载 type=1（抽卡券）**：seed 里有一条 type=2 的"星尘礼包券"，它本质是道具
   *     （进背包、兑换成星尘），不属于"抵扣抽卡次数"的券包语义；且契约的
   *     `CouponSchema.type` 已冻结为 `z.literal(1)`，混进来直接 parse 失败。故过滤。
   */
  couponsOf(userId: string): CouponList {
    const at = nowTs()
    const list: Coupon[] = []

    for (const coupon of this.store.coupons) {
      if (coupon.userId !== userId) continue
      if (coupon.type !== COUPON_TYPE_DRAW) continue

      this.expireIfNeeded(coupon, at)

      list.push({
        couponId: coupon.couponId,
        name: coupon.name,
        type: COUPON_TYPE_DRAW,
        amount: coupon.amount,
        expireAt: this.normalizeExpireAt(coupon.expireAt),
        status: coupon.status,
        source: coupon.source,
      })
    }

    // 按过期时间升序（快过期的排前面），永久有效（null）排最后
    list.sort(
      (a, b) => (a.expireAt ?? Number.MAX_SAFE_INTEGER) - (b.expireAt ?? Number.MAX_SAFE_INTEGER),
    )

    return CouponListSchema.parse({
      list,
      totalValid: list.filter((coupon) => coupon.status === 'valid').length,
    })
  }

  /**
   * 读时过期判定（就地回写）。
   * `expireAt` 为 0 / 非法值时视为永久有效；`used` 不降级为 `expired`。
   */
  private expireIfNeeded(coupon: CouponEntity, at: number): void {
    if (coupon.status !== 'valid') return
    if (!Number.isFinite(coupon.expireAt) || coupon.expireAt <= 0) return
    if (coupon.expireAt <= at) coupon.status = 'expired'
  }

  /** 实体用 0/无效值表示"永久有效"，契约用 null 表达同一语义 */
  private normalizeExpireAt(expireAt: number): number | null {
    return Number.isFinite(expireAt) && expireAt > 0 ? expireAt : null
  }

  // ---------------------------------------------------------------------------
  // U19 背包
  // ---------------------------------------------------------------------------

  /**
   * 背包列表（与券包区分：券包是"抽卡可用凭证"，背包是徽章/自选卡/头像框/券包道具）。
   * 契约是 `{list}`、不分页 —— 单个用户的道具种类是个位数量级，分页只会增加前端分支。
   */
  itemsOf(userId: string): ItemList {
    const list: Item[] = []

    for (const row of this.store.items) {
      if (row.userId !== userId) continue
      // schema 的 itemType 是 union literal(1..5)，越界记录过滤而非强转
      if (!isItemType(row.itemType)) continue

      list.push({
        itemId: row.itemId,
        itemType: row.itemType,
        itemTypeName: ITEM_TYPE_NAME[row.itemType],
        itemRefId: row.itemRefId,
        name: row.name,
        count: this.normalizeCount(row),
        expireAt: this.normalizeExpireAt(row.expireAt ?? 0),
        iconUrl: row.iconUrl,
      })
    }

    // 稳定顺序：先类型后 id，避免"每次刷新顺序都变"的观感问题
    list.sort((a, b) => a.itemType - b.itemType || a.itemId.localeCompare(b.itemId))

    return ItemListSchema.parse({ list })
  }

  /** `count` 语义是非负整数；脏数据（负数/NaN）归零而不是让整页 parse 失败 */
  private normalizeCount(row: ItemEntity): number {
    if (!Number.isFinite(row.count) || row.count < 0) return 0
    return Math.trunc(row.count)
  }
}
