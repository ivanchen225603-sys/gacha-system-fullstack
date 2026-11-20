/**
 * 配置 → DTO 的翻译层（"服务端翻译"职责，01 §4.4 / §6.5.1）。
 *
 * 三条原则：
 *  1. **展示态、文案、支付能力全部由服务端算**，前端零计算。所以这里把
 *     `displayStatus` / `remainSeconds` / `pityProgress` / `rarityEffect` 都算好再下发；
 *  2. 每个函数只做确定性映射 + 读当前用户态，不做写操作（写操作在各自 service 里）；
 *  3. 保底状态一律经 `pityOf()` 读取 —— 它保证 `totalLimit` 与卡池配置同步，
 *     避免"卡池改了上限但老用户还按旧上限判定"。
 */
import { Inject, Injectable } from '@nestjs/common'
import { isSoftActive, toDrawPity as toDrawPityPure } from '@aichar/shared/domain'
import type { PityState, RolledDraw } from '@aichar/shared/domain'
import type {
  DrawPity,
  DrawnCard,
  PoolSummary,
  PityProgress,
  WalletSnapshot,
} from '@aichar/shared/schema'
import { POOL_TYPE_LABEL, RARITY, type PoolDisplayStatus } from '@aichar/shared/types'
import { RULES, requireCard, type PoolFixture } from '@aichar/game-config'
import { nowTs } from '../common/envelope.js'
import { keyOf } from './store.js'
import { StoreService } from './store.service.js'
import { RULE } from './rule.js'
import { RuntimeConfigService } from './runtime-config.service.js'

@Injectable()
export class ViewService {
  constructor(@Inject(StoreService) private readonly storeService: StoreService,
    @Inject(RuntimeConfigService) private readonly config: RuntimeConfigService) {}

  private get store() {
    return this.storeService.store
  }

  now(): number {
    return nowTs()
  }

  /**
   * 取（必要时创建）用户在某保底组的保底状态。
   *
   * 同一 `pityGroup` 的多个卡池**共享一条**状态（"限定池继承"就是靠这个），
   * 所以 key 是 `userId:pityGroup` 而不是 `userId:poolId`。
   */
  pityOf(userId: string, pool: PoolFixture): PityState {
    const key = keyOf(userId, pool.pityGroup)
    const existing = this.store.pity.get(key)

    if (!existing) {
      const created = {
        userId,
        pityGroup: pool.pityGroup,
        totalDrawCount: 0,
        usedCount: 0,
        sinceLastSsr: 0,
        sinceLastSrAbove: 0,
        softPityCounter: 0,
        upMissCount: 0,
        lastSsrCardId: null,
        closed: false,
        totalLimit: pool.totalLimit,
      }
      this.store.pity.set(key, created)
      return created
    }

    // 卡池上限变更后同步（新手池从 50 改成 30 时，老状态要立刻按 30 判关闭）
    if (existing.totalLimit !== pool.totalLimit) {
      existing.totalLimit = pool.totalLimit
      existing.closed = pool.totalLimit > 0 ? existing.usedCount >= pool.totalLimit : false
    }
    return existing
  }

  setPity(userId: string, pity: PityState): void {
    this.store.pity.set(keyOf(userId, pity.pityGroup), { userId, ...pity })
  }

  /** 解析当前生效时间窗（支持后台多时间窗排期轮换） */
  effectiveWindow(pool: PoolFixture, at = nowTs()): { startAt: number | null; endAt: number | null } {
    const windows = this.config.scheduleWindowsOf(pool.id)
    if (!windows || windows.length === 0) {
      return { startAt: pool.startAt, endAt: pool.endAt }
    }
    const sorted = [...windows].sort((a, b) => a.startAt - b.startAt)
    const active = sorted.find((w) => at >= w.startAt && at < w.endAt)
    if (active) return active
    const upcoming = sorted.find((w) => at < w.startAt)
    if (upcoming) return upcoming
    return sorted[sorted.length - 1]!
  }

  /** 卡池展示态：由时间窗 + total_limit 派生，不落库（01 §3.2） */
  poolDisplayStatus(pool: PoolFixture, usedCount: number, at = nowTs()): PoolDisplayStatus {
    if (pool.status !== 2) return 'ended'
    if (pool.totalLimit > 0 && usedCount >= pool.totalLimit) return 'closed'
    const win = this.effectiveWindow(pool, at)
    if (win.startAt !== null && at < win.startAt) return 'upcoming'
    if (win.endAt !== null && at >= win.endAt) return 'ended'
    return 'on'
  }

  remainSeconds(endAt: number | null, at = nowTs()): number {
    if (!endAt) return 0
    return Math.max(0, Math.floor((endAt - at) / 1000))
  }

  toPoolSummary(userId: string | null, pool: PoolFixture, at = nowTs()): PoolSummary {
    const usedCount = userId ? this.pityOf(userId, pool).usedCount : 0
    // 列表卡的 UP 预览由服务端 join 好：前端不做 N+1 查询（01 §6.5.1）
    const upPreview = [...pool.up5, ...pool.up4].slice(0, 3).map((cardId) => {
      const card = requireCard(cardId)
      return {
        cardId: card.id,
        name: card.name,
        rarity: card.rarity,
        thumbUrl: card.thumbUrl,
      }
    })
    return {
      id: pool.id,
      code: pool.code,
      name: pool.name,
      type: pool.type,
      typeLabel: POOL_TYPE_LABEL[pool.type],
      displayStatus: this.poolDisplayStatus(pool, usedCount, at),
      startAt: this.effectiveWindow(pool, at).startAt,
      endAt: this.effectiveWindow(pool, at).endAt,
      remainSeconds: this.remainSeconds(this.effectiveWindow(pool, at).endAt, at),
      hasFreeDraw: pool.hasFree,
      totalLimit: pool.totalLimit,
      usedCount,
      pityGroup: pool.pityGroup,
      shareWith: pool.shareWith,
      tagline: pool.tagline,
      coverUrl: pool.coverUrl,
      upPreview,
    }
  }

  toPityProgress(userId: string, pool: PoolFixture): PityProgress {
    const pity = this.pityOf(userId, pool)
    const RULE = this.config.ruleOf(pool.id)
    return {
      pityGroup: pity.pityGroup,
      poolId: pool.id,
      totalDrawCount: pity.totalDrawCount,
      sinceLastSsr: pity.sinceLastSsr,
      hardAt: RULE.hardAt,
      softStartAt: RULE.softStartAt,
      softActive: isSoftActive(pity, RULE),
      upReady: pity.upMissCount >= RULE.upMissThreshold,
      upMissCount: pity.upMissCount,
      usedCount: pity.usedCount,
      totalLimit: pity.totalLimit,
      closed: pity.closed,
      sinceLastSrAbove: pity.sinceLastSrAbove,
      srInterval: RULE.srInterval,
      srIntervalMinRarity: RULE.srIntervalMinRarity,
    }
  }

  toDrawPity(pity: PityState, poolId?: string): DrawPity {
    return toDrawPityPure(pity, poolId ? this.config.ruleOf(poolId) : RULE)
  }

  /** 抽卡判定结果 → DTO（补卡牌静态信息：style/color/tagline/rarityEffect） */
  toDrawnCard(draw: RolledDraw, seq: number, isNew: boolean): DrawnCard {
    const card = requireCard(draw.cardId)
    return {
      seq,
      cardId: card.id,
      name: card.name,
      title: card.title,
      rarity: draw.rarity,
      isUp: draw.isUp,
      isNew,
      isPityTriggered: draw.isPityTriggered,
      pityType: draw.pityType,
      style: card.style,
      color: card.color,
      tagline: card.tagline,
      rarityEffect: card.rarityEffect,
      imageUrl: card.imageUrl,
      thumbUrl: card.thumbUrl,
    }
  }

  /** 钱包快照（抽卡响应里的 `currency` 字段） */
  currencySnapshot(userId: string): WalletSnapshot {
    const wallet = this.store.wallets.get(userId)
    return {
      diamond: wallet?.diamond ?? 0,
      ticket: wallet?.ticket ?? 0,
      dust: wallet?.dust ?? 0,
      freeToday: wallet?.freeToday ?? 0,
    }
  }

  /** `SSR:1,SR:2,R:7` —— 列表页免 JOIN 的摘要口径 */
  raritySummary(cards: readonly DrawnCard[]): string {
    const count: Record<number, number> = { 3: 0, 4: 0, 5: 0 }
    for (const card of cards) count[card.rarity] = (count[card.rarity] ?? 0) + 1
    return `SSR:${count[RARITY.SSR]},SR:${count[RARITY.SR]},R:${count[RARITY.R]}`
  }

  /** 全部卡池（按 sortWeight 排序，列表页与 bootstrap 共用） */
  allPools(): PoolFixture[] {
    return this.config.allPools().sort((a, b) => b.sortWeight - a.sortWeight)
  }

  /** 理性消费弹窗文案（跨阈值判定用，`prev < T && prev + times >= T`） */
  warnCopyOf(level: number) {
    if (level <= 0) return null
    const copy = RULES.warnCopy[level === 1 ? '50' : '100']
    if (!copy) return null
    return { level: copy.level, title: copy.title, desc: copy.desc, actions: copy.actions }
  }
}
