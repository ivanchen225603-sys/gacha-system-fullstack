/**
 * 用户服务：U29 分享卡 / U30 个人资料 / U31 设置 / U32 保底进度（01 §5.2.6 + §5.2.7）。
 *
 * 两个职责边界：
 *  - **资料/设置只读现有实体**，唯一的写路径是 U31 的局部覆盖；
 *  - **`profileOf` 是全系统装配 profile 的唯一入口**（登录响应也复用它），
 *    避免"登录里的 profile 与 U30 的 profile 字段不一致"这类漂移。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  ERROR_CODE,
  PityListSchema,
  ShareCardSchema,
  UpdateSettingsRequestSchema,
  UpdateSettingsResultSchema,
  UserProfileSchema,
} from '@aichar/shared/schema'
import type { PityList, ShareCard, UpdateSettingsResult, UserProfile } from '@aichar/shared/schema'
import { DEFAULT_THEME, isThemeId } from '@aichar/shared/constants'
import { maskPhone } from '@aichar/shared/validate'
import { findCard } from '@aichar/game-config'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { keyOf, type SettingsEntity, type UserEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { AssetService } from '../../infra/asset.service.js'
import { ViewService } from '../../infra/view.service.js'

/** 分享图/小程序码的静态占位前缀（真实实现由内容服务生成后回 CDN 地址） */
const SHARE_STATIC_BASE = '/static/share'
/** 图鉴详情页路由：三端统一，分享出去必须能直接打开 */
const CARD_DETAIL_ROUTE = '/pages/collection/detail'

@Injectable()
export class UserService {
  /**
   * `@Inject` 是**必须**的：本仓库用 `tsx`（esbuild）直跑 TS，esbuild 不产出
   * `design:paramtypes`，靠类型推导的注入会拿到 `undefined`（运行时才炸）。
   */
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(AssetService) private readonly asset: AssetService,
    @Inject(ViewService) private readonly view: ViewService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  /** 取用户实体；缺用户说明 token 指向了不存在的账号，按未登录处理 */
  requireUser(userId: string): UserEntity {
    const user = this.store.users.get(userId)
    if (!user) throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号不存在')
    return user
  }

  /**
   * 取设置；缺行时按默认值补齐。
   *
   * 为什么要懒建：老账号（例如只被后台导入过的用户）可能没有设置行，
   * 读一次就补一次比在登录链路上强校验更稳，也不会让 U30 直接 500。
   */
  settingsOf(userId: string): SettingsEntity {
    const existing = this.store.settings.get(userId)
    if (existing) return existing

    const created: SettingsEntity = {
      userId,
      theme: DEFAULT_THEME,
      reduceMotion: false,
      vibration: true,
      skipDefault: false,
      sound: true,
    }
    this.store.settings.set(userId, created)
    return created
  }

  /** U30 个人资料（登录响应的 `profile` 也用它，保证两处逐字段一致） */
  profileOf(userId: string): UserProfile {
    const user = this.requireUser(userId)
    // walletOf 顺带完成"跨天重置免费次数"，profile 里的 currency 必须是最新值
    const wallet = this.asset.walletOf(userId)
    const settings = this.settingsOf(userId)

    return UserProfileSchema.parse({
      userId: user.userId,
      nickname: user.nickname,
      // avatar 允许空串（schema 只约束类型），前端用默认头像兜底
      avatar: user.avatar,
      uid: user.uid,
      phoneMasked: maskPhone(user.phone),
      badge: user.badge,
      realnameStatus: user.realnameStatus,
      currency: {
        diamond: wallet.diamond,
        ticket: wallet.ticket,
        dust: wallet.dust,
      },
      settings: {
        theme: settings.theme,
        reduceMotion: settings.reduceMotion,
        vibration: settings.vibration,
        skipDefault: settings.skipDefault,
        sound: settings.sound,
      },
      createdAt: user.createdAt,
    })
  }

  /**
   * U29 分享卡。
   *
   * 必须校验"已拥有"：分享链接是公开可点的，若未拥有的卡也能生成分享图，
   * 等于把付费内容的视觉资产无条件开放（且图鉴页会出现"我分享了自己没有的卡"）。
   */
  shareCard(userId: string, rawCardId: unknown): ShareCard {
    const cardId = typeof rawCardId === 'string' ? rawCardId.trim() : ''
    if (!cardId) throw new AppError(ERROR_CODE.PARAM_INVALID, 'cardId 不能为空')

    const card = findCard(cardId)
    if (!card) throw new AppError(ERROR_CODE.NOT_FOUND, '卡牌不存在')

    if (!this.store.owned.has(keyOf(userId, card.id))) {
      throw new AppError(ERROR_CODE.NO_PERMISSION, '尚未获得该卡牌，无法分享')
    }

    return ShareCardSchema.parse({
      cardId: card.id,
      shareImageUrl: `${SHARE_STATIC_BASE}/${card.id}.png`,
      miniProgramCodeUrl: `${SHARE_STATIC_BASE}/${card.id}-qrcode.png`,
      sharePath: `${CARD_DETAIL_ROUTE}?cardId=${card.id}`,
      title: `${card.name} · ${card.title}`,
      desc: card.tagline,
    })
  }

  /**
   * U31 设置更新。
   *
   * 语义是"只覆盖传了的字段"（patch 语义）：schema 已保证至少传一个字段，
   * 所以不会出现空请求把设置整体清空的可能；`theme` 必须命中主题表，
   * 否则前端会拿到一套不存在的 CSS 变量、整页透明。
   */
  updateSettings(userId: string, body: unknown): UpdateSettingsResult {
    const input = parseOrThrow(UpdateSettingsRequestSchema, body)
    const settings = this.settingsOf(userId)

    if (input.theme !== undefined) {
      if (!isThemeId(input.theme)) {
        throw new AppError(ERROR_CODE.PARAM_INVALID, `主题不存在：${input.theme}`)
      }
      settings.theme = input.theme
    }
    if (input.reduceMotion !== undefined) settings.reduceMotion = input.reduceMotion
    if (input.vibration !== undefined) settings.vibration = input.vibration
    if (input.skipDefault !== undefined) settings.skipDefault = input.skipDefault
    if (input.sound !== undefined) settings.sound = input.sound

    return UpdateSettingsResultSchema.parse({
      settings: {
        theme: settings.theme,
        reduceMotion: settings.reduceMotion,
        vibration: settings.vibration,
        skipDefault: settings.skipDefault,
        sound: settings.sound,
      },
    })
  }

  /**
   * U32 保底进度。
   *
   * **刻意按 poolId 逐池返回、不按 `pityGroup` 去重**：共享保底组的多个池返回的是同一份
   * 状态，前端按 `poolId` 索引取用；去重会导致某些池在页面里"查不到进度"。
   */
  pityList(userId: string): PityList {
    this.requireUser(userId)
    const list = this.view.allPools().map((pool) => this.view.toPityProgress(userId, pool))
    return PityListSchema.parse({ list })
  }
}
