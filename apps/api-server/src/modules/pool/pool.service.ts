/**
 * 卡池与概率公示的查询域（U01 ~ U05）。
 *
 * ## 为什么这一层全是"只读 + 翻译"
 *
 * 卡池的展示态（在售/预告/已结束/已关闭）**不落库**，它由 `startAt/endAt` 与
 * `usedCount vs totalLimit` 派生（01 §3.2）。派生规则只允许存在一处，否则会出现
 * "列表页显示在售、点进去说已关闭"这种自相矛盾；所以这里一律经 `ViewService`
 * 拿展示态，本层只负责补"卡牌维度的静态信息"（UP 预览、卡池内容、概率公示）。
 *
 * ## 游客态
 *
 * 五个接口全部 `@Public()`：未登录也能逛首页看公示（合规要求概率可查）。
 * 差别只在账号级字段（`usedCount` / `pityProgress` / `freeToday` / `isOwned`），
 * 未登录时一律给"零值"而不是拒绝 —— 拒绝会让首屏直接白屏。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  BootstrapSchema,
  ERROR_CODE,
  PoolCardItemSchema,
  PoolDetailSchema,
  PoolListSchema,
  PoolRatesSchema,
  PoolSummarySchema,
  cursorPage,
} from '@aichar/shared/schema'
import type {
  Bootstrap,
  CursorPage,
  PoolCardItem,
  PoolDetail,
  PoolList,
  PoolRates,
  PoolSummary,
  PityProgress,
} from '@aichar/shared/schema'
import type { PoolDisplayStatus } from '@aichar/shared/types'
import {
  ANNOUNCEMENTS,
  RULES,
  THEMES,
  requireCard,
  type PoolFixture,
} from '@aichar/game-config'
import { nowTs, paginate } from '../../common/envelope.js'
import { AppError, notFound } from '../../common/errors.js'
import { optInt, pageSize } from '../../common/validate.js'
import { AssetService } from '../../infra/asset.service.js'
import { RuntimeConfigService } from '../../infra/runtime-config.service.js'
import { keyOf } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { ViewService } from '../../infra/view.service.js'

/** 查询串（Nest 的 `@Query()` 原样透传，类型上就是"字符串或没有"） */
export type RawQuery = Record<string, string | undefined>

/** 未登录 / 未设置主题时的默认主题（与 `themes.json` 的首项一致） */
const DEFAULT_THEME = 'goldcloth'

/** 展示态白名单：脏参数必须报错，静默忽略会让前端"筛选无效但不报错" */
const DISPLAY_STATUSES: readonly PoolDisplayStatus[] = ['on', 'upcoming', 'ended', 'closed']

/** 卡池类型白名单（1 常驻 / 2 限定 / 3 新手 / 4 活动） */
const POOL_TYPES: readonly number[] = [1, 2, 3, 4]

/** U04 的出参 schema：`cursorPage` 是工厂，实例化一次即可复用 */
const PoolCardPageSchema = cursorPage(PoolCardItemSchema)

@Injectable()
export class PoolService {
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(ViewService) private readonly view: ViewService,
    @Inject(RuntimeConfigService) private readonly config: RuntimeConfigService,
    @Inject(AssetService) private readonly asset: AssetService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  // ---------------------------------------------------------------------------
  // U01 启动聚合
  // ---------------------------------------------------------------------------

  /**
   * 首屏唯一请求：主题 + 置顶公告 + 在售卡池 + 合规参数。
   *
   * `defaultTheme` 取用户设置而不是常量：主题是"账号偏好"，游客才用默认值，
   * 否则每次冷启动都会闪回默认主题（客户端首帧就用这个字段渲染）。
   */
  bootstrap(userId: string | null): Bootstrap {
    const at = nowTs()
    const theme = userId ? this.store.settings.get(userId)?.theme : undefined
    const active = this.view
      .allPools()
      .map((pool) => this.summaryOf(userId, pool, at))
      .filter((item) => item.displayStatus === 'on')

    return BootstrapSchema.parse({
      themes: THEMES.map((item) => ({ id: item.id, name: item.name, swatches: item.swatches })),
      defaultTheme: theme && theme.length > 0 ? theme : DEFAULT_THEME,
      // 只下发置顶公告：首屏弹窗多条会互相叠加，等于没有置顶
      announcements: ANNOUNCEMENTS.filter((item) => item.pin).map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        pin: item.pin,
      })),
      activePools: active.map((item) => ({ id: item.id, name: item.name })),
      compliance: {
        // 首版不强制实名（合规开关由运营配置，当前口径为 false）
        realnameRequired: false,
        warnThresholds: RULES.warnThresholds,
      },
      serverTime: at,
    })
  }

  // ---------------------------------------------------------------------------
  // U02 卡池列表
  // ---------------------------------------------------------------------------

  /**
   * 四分组列表。**先过滤再分组**，且四组都从同一个已排序数组切片而来，
   * 这样每组内部的相对顺序与 `allPools()` 的 `sortWeight` 完全一致
   * （分两次遍历会让"组内首位"在两次发布之间漂移）。
   */
  listPools(userId: string | null, query: RawQuery): PoolList {
    const at = nowTs()
    const typeFilter = this.typeFilterOf(query.type)
    const statusFilter = this.statusFilterOf(query.status)

    const summaries = this.view
      .allPools()
      .map((pool) => this.summaryOf(userId, pool, at))
      .filter((item) => (typeFilter === null ? true : item.type === typeFilter))
      .filter((item) => (statusFilter === null ? true : item.displayStatus === statusFilter))

    const pick = (status: PoolDisplayStatus): PoolSummary[] =>
      summaries.filter((item) => item.displayStatus === status)

    return PoolListSchema.parse({
      on: pick('on'),
      upcoming: pick('upcoming'),
      ended: pick('ended'),
      closed: pick('closed'),
    })
  }

  // ---------------------------------------------------------------------------
  // U03 卡池详情
  // ---------------------------------------------------------------------------

  /**
   * 详情页：摘要 + 费用 + 排期 + UP 列表 + 保底进度。
   *
   * `usedCount` / `totalLimit` 必须取自同一次 `summaryOf` 调用 —— 分别取会让
   * "已抽 50/50 但显示还差 1 次"在并发抽卡时出现（两个字段来自两次读）。
   */
  poolDetail(userId: string | null, code: string): PoolDetail {
    const at = nowTs()
    const pool = this.resolvePool(code)
    const RULE = this.config.ruleOf(pool.id)
    const summary = this.summaryOf(userId, pool, at)

    // UP 名额均分 UP 权重：`upRate / 该稀有度 UP 数量`，保证同稀有度 UP 卡合计 = upRate
    const up5Count = Math.max(1, pool.up5.length)
    const up4Count = Math.max(1, pool.up4.length)
    const toUpCard = (cardId: string, rarity: 5 | 4) => {
      const card = requireCard(cardId)
      return {
        cardId: card.id,
        name: card.name,
        rarity,
        weight: 1,
        rate: RULE.upRate / (rarity === 5 ? up5Count : up4Count),
      }
    }

    return PoolDetailSchema.parse({
      pool: summary,
      poolVersion: this.config.versionOf(pool.id),
      costType: pool.costType,
      costSingle: pool.costSingle,
      costTen: pool.costTen,
      schedule: {
        startAt: summary.startAt,
        endAt: summary.endAt,
        timezone: RULES.timezone,
        // 新手池不进"预告"位：新手池对老用户无意义，提前曝光只会造成困惑
        isVisibleBefore: pool.type !== 3,
      },
      up5: pool.up5.map((cardId) => toUpCard(cardId, 5)),
      up4: pool.up4.map((cardId) => toUpCard(cardId, 4)),
      pityProgress: userId ? this.view.toPityProgress(userId, pool) : this.guestPityProgress(pool),
      hasFree: pool.hasFree,
      // 免费次数只对登录用户有意义；游客给 0，客户端据此隐藏"免费"角标
      freeToday: userId ? this.asset.walletOf(userId).freeToday : 0,
      totalLimit: summary.totalLimit,
      usedCount: summary.usedCount,
      ruleVersion: pool.ruleVersion,
      desc: pool.desc,
    })
  }

  // ---------------------------------------------------------------------------
  // U04 卡池内容
  // ---------------------------------------------------------------------------

  /**
   * 卡池内容一览（未获得展示剪影）。
   *
   * 卡牌集合按 `pool5/pool4/pool3` 去重合并 —— 这是**卡池实际可出**的范围，
   * 直接读全量卡表会把"本池抽不到"的卡也展示出来（误导性公示）。
   */
  poolCards(userId: string | null, code: string, query: RawQuery): CursorPage<PoolCardItem> {
    const pool = this.resolvePool(code)
    const rarityFilter = optInt(query.rarity)
    const upIds = new Set<string>([...pool.up5, ...pool.up4])
    // N 卡（pool2）也必须公示：它确实能被抽出，缺了就是"公示不全"（合规问题）。
    // `?? []` 只为兜底旧配置里缺 `pool2` 的池（与 `infra/rule.ts` 同一口径），不改变语义。
    const cardIds = [
      ...new Set([...pool.pool5, ...pool.pool4, ...pool.pool3, ...(pool.pool2 ?? [])]),
    ]

    const items: PoolCardItem[] = cardIds
      .map((cardId) => requireCard(cardId))
      .filter((card) => (rarityFilter === null ? true : card.rarity === rarityFilter))
      .map((card) =>
        PoolCardItemSchema.parse({
          cardId: card.id,
          name: card.name,
          title: card.title,
          rarity: card.rarity,
          series: card.series,
          attr: card.attr,
          style: card.style,
          color: card.color,
          thumbUrl: card.thumbUrl,
          isUp: upIds.has(card.id),
          // 图鉴归属是账号级信息：游客一律 false，不能靠游客态泄露他人/全局持有情况
          isOwned: userId ? this.store.owned.has(keyOf(userId, card.id)) : false,
        }),
      )

    return PoolCardPageSchema.parse(paginate(items, query.cursor, pageSize(query.size)))
  }

  // ---------------------------------------------------------------------------
  // U05 概率公示
  // ---------------------------------------------------------------------------

  /**
   * 概率公示（合规页）。
   *
   * `ruleVersion` 取**卡池**上的版本而不是 `RULES.ruleVersion`：灰度期两个池可能跑
   * 不同规则版本，公示必须与玩家实际抽的那个池对应，否则公示失真。
   */
  poolRates(userId: string | null, code: string): PoolRates {
    const pool = this.resolvePool(code)
    const RULE = this.config.ruleOf(pool.id)
    const up5Count = Math.max(1, pool.up5.length)
    const up4Count = Math.max(1, pool.up4.length)

    // t3「浏览概率公示」的触发点刻意放在**读接口**里（卡池校验通过之后、组装返回之前）：
    //  - `asset.taskOf` 是 get-or-create 的幂等读，`bumpTask` 内部 `Math.min(target, …)` 夹取
    //    且 `completedAt` 只写一次，本任务 `targetValue=1`，所以翻十次公示页进度仍是 1，
    //    **不会重复计数**，"GET 里写库"不是 bug；
    //  - 好处是任何一次 GET 都顺带带回最新任务进度，前端"首页红点"无需额外轮询任务接口。
    // 未登录**不推进**：游客没有 tasks 行，`taskOf` 会为他凭空建一条脏数据。
    if (userId) this.asset.bumpTask(userId, 't3')

    return PoolRatesSchema.parse({
      ruleVersion: pool.ruleVersion,
      effectiveAt: this.config.snapshot(pool.id).pool.updatedAt,
      scope: RULES.scope,
      rarityRates: [
        { rarity: 5, label: 'SSR', baseRate: RULE.baseRate5, comprehensiveRate: this.config.simulationOf(pool.id).ssrRate, pityNote: `${RULE.hardAt} 抽硬保底；${RULE.softStartAt} 抽起软保底` },
        { rarity: 4, label: 'SR', baseRate: RULE.baseRate4, comprehensiveRate: this.config.simulationOf(pool.id).srRate, pityNote: `${RULE.srInterval} 抽间隔保底` },
        { rarity: 3, label: 'R', baseRate: RULE.baseRate3, comprehensiveRate: this.config.simulationOf(pool.id).rRate, pityNote: '' },
        { rarity: 2, label: 'N', baseRate: Math.max(0, 1 - RULE.baseRate5 - RULE.baseRate4 - RULE.baseRate3), comprehensiveRate: this.config.simulationOf(pool.id).nRate, pityNote: '' },
      ],
      up5: pool.up5.map((cardId) => {
        const card = requireCard(cardId)
        return {
          cardId,
          name: card.name,
          weight: 1,
          // 单张 UP 的综合出货率 = 5 星基础概率 × UP 占比
          rate: (RULE.baseRate5 * RULE.upRate) / up5Count,
          shareOfSsr: RULE.upRate / up5Count,
        }
      }),
      up4: pool.up4.map((cardId) => {
        const card = requireCard(cardId)
        return { cardId, name: card.name, share: RULE.upRate / up4Count }
      }),
      guaranteeText: [`最多 ${RULE.hardAt} 抽获得 SSR`, `第 ${RULE.softStartAt} 抽起进入软保底`, `每 ${RULE.srInterval} 抽至少获得 ${RULE.srIntervalMinRarity} 星及以上`],
      inheritanceNote: RULES.inheritanceNote,
      // fixtures 里叫 `simulation`、契约里叫 `simulated`：显式改名而不是把整块透传，
      // 否则前端按 `simulated` 取会拿到 undefined（公示页的置信区间直接空白）
      simulated: {
        sampleSize: this.config.simulationOf(pool.id).totalDraws,
        simulatedAt: this.config.simulationOf(pool.id).simulatedAt,
        ci95: '综合概率为当前发布配置的固定 seed 100000 抽样本估计；不是理论概率或置信区间',
      },
    })
  }

  // ---------------------------------------------------------------------------
  // 内部工具
  // ---------------------------------------------------------------------------

  /**
   * 卡池摘要（U01 / U02 / U03 共用的唯一装配入口）。
   *
   * `upPreview` 由 `ViewService.toPoolSummary` **原生提供**，本层不再二次拼装 ——
   * 否则"前端拿到的 UP 预览"会有两个真源，将来 slice 规则一改就对不上。
   *
   * 这里显式再过一次 `PoolSummarySchema`：`toPoolSummary` 的返回类型是编译期断言，
   * 只有 parse 才能在运行时发现"字段少给/多给"（本项目的统一门禁手段）。
   */
  private summaryOf(userId: string | null, pool: PoolFixture, at: number): PoolSummary {
    return PoolSummarySchema.parse(this.view.toPoolSummary(userId, pool, at))
  }

  /** 游客的保底进度：全 0，但规则口径（硬保/软保/间隔保底）必须照实下发 */
  private guestPityProgress(pool: PoolFixture): PityProgress {
    const RULE = this.config.ruleOf(pool.id)
    return {
      pityGroup: pool.pityGroup,
      poolId: pool.id,
      totalDrawCount: 0,
      sinceLastSsr: 0,
      hardAt: RULE.hardAt,
      softStartAt: RULE.softStartAt,
      softActive: false,
      upReady: false,
      upMissCount: 0,
      usedCount: 0,
      totalLimit: pool.totalLimit,
      closed: false,
      sinceLastSrAbove: 0,
      srInterval: RULE.srInterval,
      srIntervalMinRarity: RULE.srIntervalMinRarity,
    }
  }

  /** 路径参数同时接受 id 与 code（`findPool` 两种都认），找不到一律 404 */
  private resolvePool(codeOrId: string): PoolFixture {
    const pool = this.config.findPool(codeOrId)
    if (!pool) throw notFound('卡池不存在')
    return pool
  }

  /** `type` 过滤：非数字或越界视为非法参数（而非"忽略筛选"） */
  private typeFilterOf(raw: string | undefined): number | null {
    if (raw === undefined || raw === '') return null
    const parsed = optInt(raw)
    if (parsed === null || !POOL_TYPES.includes(parsed)) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, 'type 必须是 1~4')
    }
    return parsed
  }

  /** `status` 过滤：只接受契约里的四个展示态 */
  private statusFilterOf(raw: string | undefined): PoolDisplayStatus | null {
    if (raw === undefined || raw === '') return null
    const matched = DISPLAY_STATUSES.find((status) => status === raw)
    if (!matched) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, 'status 必须是 on/upcoming/ended/closed')
    }
    return matched
  }
}
