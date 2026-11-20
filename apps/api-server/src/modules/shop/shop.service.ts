/**
 * 商店域（U22 列表 / U23 兑换）的领域逻辑。
 *
 * ## 三个必须守住的点
 *
 * 1. **币种只有星尘**：`priceDust` 是星尘价，扣款走 `asset.deduct(userId, 3, ...)`，
 *    流水 `refId` 指向订单号 —— 否则"这笔星尘花在哪一单"事后查不出来。
 * 2. **限量口径是"已购数量"不是"订单条数"**：`stockType=2` 的商品允许一次买多件，
 *    按订单条数判限量会让"买 10 张券（1 单）"绕过"每账号 1 件"的限制。
 * 3. **幂等锚点是 `userId + requestId`**：弱网重试必须回放首次订单，不能第二次扣款；
 *    但回放的余额字段取**当前值**（用户可能在这期间又花了星尘），否则前端余额条会倒退。
 *
 * ## 为什么兑换要在 UserLock 内
 *
 * "查已购 → 判限量 → 判余额 → 扣款 → 发放"同样是复合操作。并发下两个请求都能通过
 * 限量校验，随后各扣一次钱 —— 表现为"限量 1 件的商品买了 2 次"。按 userId 串行
 * 等价于生产上的 `SELECT ... FOR UPDATE` + 唯一索引兜底。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  ERROR_CODE,
  RedeemRequestSchema,
  RedeemResultSchema,
  ShopListSchema,
} from '@aichar/shared/schema'
import type { RedeemRequest, RedeemResult, ShopList } from '@aichar/shared/schema'
import { CURRENCY } from '@aichar/shared/types'
import { SHOP } from '@aichar/game-config'
import { nowTs } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import type { ItemEntity, ShopOrderEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { UserLock } from '../../infra/user-lock.js'

/** 抽卡券类商品：直接进钱包（可立刻抽卡），其余类型进背包 */
const SHOP_TYPE_TICKET = 1

/** 库存类型：2 每账号限 N 件 */
const STOCK_TYPE_LIMITED = 2

/** 库存类型：3 未开放（商品留在列表里，但不可兑换） */
const STOCK_TYPE_CLOSED = 3

@Injectable()
export class ShopService {
  /**
   * `@Inject` 是**必须**的：本仓库用 `tsx`（esbuild）直跑 TS，esbuild 不产出
   * `design:paramtypes`，靠类型推导的注入会拿到 `undefined`（运行时才炸）。
   * 显式 token 不依赖元数据，换 tsc/swc 编译也照常工作。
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
   * U22 商店列表。
   *
   * **不过滤**：未开放（`stockType=3`）与已下架（`enabled=false`）的商品也返回，
   * 由 `enabled` 字段告诉前端"能不能点"。过滤掉会让人误以为商品被删除，
   * 而运营的真实意图往往是"即将开放"（见 `stockText`）。
   */
  list(userId: string): ShopList {
    const boughtCounts = this.boughtCountsOf(userId)

    const list = SHOP.slice()
      .sort((left, right) => right.sortWeight - left.sortWeight)
      .map((item) => ({
        itemId: item.id,
        name: item.name,
        desc: item.desc,
        type: item.type,
        typeName: item.typeName,
        amount: item.amount,
        priceDust: item.priceDust,
        stockType: item.stockType,
        stockText: item.stockText,
        perUserLimit: item.perUserLimit,
        boughtCount: boughtCounts.get(item.id) ?? 0,
        // 未开放也算"不可购买"：前端只判这一个字段，不必再理解库存类型
        enabled: item.enabled && item.stockType !== STOCK_TYPE_CLOSED,
      }))

    return ShopListSchema.parse({ list })
  }

  /**
   * U23 兑换（幂等）。
   *
   * 校验顺序固定：幂等 → 商品存在 → 可售 → 限量 → 余额。提前扣款再校验会造出
   * "扣了星尘但发不出货"的账实不符。
   */
  async redeem(userId: string, body: unknown): Promise<RedeemResult> {
    const input = parseOrThrow(RedeemRequestSchema, body)
    return this.lock.run(userId, () => Promise.resolve(this.redeemInLock(userId, input)))
  }

  /** 锁内执行：不允许出现第二个 await */
  private redeemInLock(userId: string, input: RedeemRequest): RedeemResult {
    // ---- ① 幂等：同一 (userId, requestId) 只结算一次，直接回放首次订单
    const existing = this.store.orders.find(
      (order) => order.userId === userId && order.requestId === input.requestId,
    )
    if (existing) return this.replayOf(userId, existing)

    // ---- ② 商品存在性 / 可售性
    const item = SHOP.find((entry) => entry.id === input.itemId)
    if (!item) throw new AppError(ERROR_CODE.NOT_FOUND, '商品不存在')
    if (!item.enabled || item.stockType === STOCK_TYPE_CLOSED) {
      throw new AppError(ERROR_CODE.SHOP_ITEM_UNAVAILABLE)
    }

    // ---- ③ 每账号限量（按累计购买件数，不是订单条数）
    if (item.stockType === STOCK_TYPE_LIMITED) {
      const bought = this.boughtCountOf(userId, item.id)
      if (bought + input.quantity > item.perUserLimit) {
        throw new AppError(ERROR_CODE.SHOP_ITEM_UNAVAILABLE)
      }
    }

    // ---- ④ 余额（先算总价再判，避免 quantity 放大后少判）
    const priceDustTotal = item.priceDust * input.quantity
    const wallet = this.asset.walletOf(userId)
    if (wallet.dust < priceDustTotal) throw new AppError(ERROR_CODE.DUST_NOT_ENOUGH)

    const at = nowTs()
    // 订单号先出：流水的 refId 必须指向这笔订单，否则对账时找不到挂靠对象
    const orderNo = this.store.nextId('so')

    // ---- ⑤ 结算与发放
    this.asset.deduct(userId, CURRENCY.DUST, priceDustTotal, 'shop', orderNo, `兑换：${item.name}`)
    this.grant(userId, item.id, item.type, item.name, item.amount, input.quantity, orderNo)

    this.store.orders.unshift({
      orderNo,
      userId,
      itemId: item.id,
      quantity: input.quantity,
      priceDustTotal,
      requestId: input.requestId,
      createdAt: at,
    })

    return RedeemResultSchema.parse({
      orderNo,
      itemId: item.id,
      quantity: input.quantity,
      priceDustTotal,
      currency: { dust: this.asset.walletOf(userId).dust },
      item: {
        itemId: item.id,
        name: item.name,
        amount: item.amount * input.quantity,
        count: this.heldCountOf(userId, item.id, item.type),
      },
    })
  }

  /**
   * 发放：抽卡券直接进钱包，其余进背包（徽章 / 自选卡 / 头像框）。
   *
   * 进背包时按 `userId + itemRefId` 合并：背包是"每种道具一行 + count"，
   * 一件商品买两次不该在背包里出现两行 —— U19 的列表会因此出现重复卡片。
   */
  private grant(
    userId: string,
    itemRefId: string,
    itemType: number,
    name: string,
    amount: number,
    quantity: number,
    orderNo: string,
  ): void {
    if (itemType === SHOP_TYPE_TICKET) {
      this.asset.grant(userId, CURRENCY.TICKET, amount * quantity, 'shop', orderNo, `兑换：${name}`)
      return
    }

    const row = this.bagRowOf(userId, itemRefId)
    if (row) {
      // 数量按"件数"累加：非券类商品的 amount 恒为 1，quantity 就是件数
      row.count += quantity
      return
    }
    const created: ItemEntity = {
      itemId: this.store.nextId('it'),
      userId,
      itemType,
      itemRefId,
      name,
      count: quantity,
      expireAt: null,
      iconUrl: '',
    }
    this.store.items.push(created)
  }

  /** 幂等回放：订单金额与数量取首次快照，余额与持有量取**当前值** */
  private replayOf(userId: string, order: ShopOrderEntity): RedeemResult {
    const item = SHOP.find((entry) => entry.id === order.itemId)
    return RedeemResultSchema.parse({
      orderNo: order.orderNo,
      itemId: order.itemId,
      quantity: order.quantity,
      priceDustTotal: order.priceDustTotal,
      currency: { dust: this.asset.walletOf(userId).dust },
      item: {
        itemId: order.itemId,
        name: item?.name ?? order.itemId,
        amount: (item?.amount ?? 1) * order.quantity,
        count: this.heldCountOf(userId, order.itemId, item?.type ?? 2),
      },
    })
  }

  /** 该用户在 `store.items` 里的背包行（背包按 userId + itemRefId 唯一） */
  private bagRowOf(userId: string, itemRefId: string): ItemEntity | undefined {
    return this.store.items.find(
      (row) => row.userId === userId && row.itemRefId === itemRefId,
    )
  }

  /** 单件商品的累计已购**数量** */
  private boughtCountOf(userId: string, itemId: string): number {
    return this.store.orders.reduce(
      (sum, order) => (order.userId === userId && order.itemId === itemId ? sum + order.quantity : sum),
      0,
    )
  }

  /** 一次遍历算齐所有商品的已购数量：U22 是列表页，按商品逐个 reduce 会退化成 O(n·m) */
  private boughtCountsOf(userId: string): Map<string, number> {
    const counts = new Map<string, number>()
    for (const order of this.store.orders) {
      if (order.userId !== userId) continue
      counts.set(order.itemId, (counts.get(order.itemId) ?? 0) + order.quantity)
    }
    return counts
  }

  /**
   * 该商品的"当前持有量"，用于兑换结果里的 `item.count`。
   *
   * 抽卡券没有背包行（它们直接进钱包），因此用券余额表达持有量；
   * 否则前端刚兑完券就看到"持有 0"，会以为发货失败。
   */
  private heldCountOf(userId: string, itemRefId: string, itemType: number): number {
    if (itemType === SHOP_TYPE_TICKET) return this.asset.walletOf(userId).ticket
    return this.bagRowOf(userId, itemRefId)?.count ?? 0
  }
}
