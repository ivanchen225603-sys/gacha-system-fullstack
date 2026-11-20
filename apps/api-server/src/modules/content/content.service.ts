/**
 * 运营内容（U24 公告列表 / U25 公告详情 / U26 FAQ）。
 *
 * ## 为什么公告是"公开但可带登录态"
 *
 * 公告与 FAQ 属于游客也能看的公示内容（合规要求：概率与规则在登录前就能查），
 * 所以 controller 上标 `@Public()`。但列表项的 `isRead` 与 `unreadCount` 依赖
 * 用户态，于是 `@CurrentUser()` 无参使用 —— 未登录返回 `null`，此时一律按未读算，
 * 绝不因为"没有 userId"而报 401（否则公告页在 token 过期后会白屏）。
 *
 * ## 为什么正文是结构化 block 而不是 HTML
 *
 * 小程序 `rich-text` 对 HTML 的样式支持极不稳定，且裸 HTML 是 XSS 的主要入口。
 * fixtures 里存的就是 `p/h/ul/kv` 四种 block，服务端原样透传，三端用同一个渲染器。
 *
 * ## 为什么"详情即已读"
 *
 * 未读角标挂在列表上，只有点进详情才算真正消费了这条公告。旧 mock 漏了这一步，
 * 这里补在服务端：客户端不需要额外打一个 mark-read 接口，也就不会漏调。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  AnnouncementDetailSchema,
  AnnouncementListSchema,
  FaqListSchema,
} from '@aichar/shared/schema'
import type {
  AnnouncementDetail,
  AnnouncementList,
  FaqList,
} from '@aichar/shared/schema'
import { ANNOUNCEMENT_TYPE_LABEL } from '@aichar/shared/types'
import {
  ANNOUNCEMENTS,
  FAQ,
  type AnnouncementFixture,
} from '@aichar/game-config'
import { nowTs, paginate } from '../../common/envelope.js'
import { notFound } from '../../common/errors.js'
import { optInt, pageSize } from '../../common/validate.js'
import { StoreService } from '../../infra/store.service.js'

/**
 * 公告的"上线"状态值。
 *
 * 注意与卡池的 `PoolStatus`（0 草稿/1 灰度/2 上线/3 下线/4 归档）**不是同一套**
 * ——公告 fixtures 用 1 表示已发布（全部 4 条都是 1），卡池才用 2 表示上线。
 * 这里显式写常量并注释，避免后来人按卡池口径改成 `=== 2` 导致公告列表全空。
 */
const ANNOUNCEMENT_STATUS_PUBLISHED = 1

/** U24 查询参数 */
export interface ContentQuery {
  /** 公告类型过滤（1 版本 / 2 公告 / 3 活动 / 4 合规），不传表示全部 */
  type?: string
  cursor?: string
  size?: string
}

/** 客服入口文案（服务端下发，三端一致，避免各端各写一版） */
const CUSTOMER_SERVICE = {
  entry: 'support@aichar.example',
  hours: '每日 09:00-21:00',
} as const

@Injectable()
export class ContentService {
  // 显式 `@Inject`：tsx(esbuild) 不实现 `emitDecoratorMetadata`，
  // 类型推导式注入在运行时拿不到 paramtypes（详见 collection.service.ts 的说明）。
  constructor(@Inject(StoreService) private readonly storeService: StoreService) {}

  private get store() {
    return this.storeService.store
  }

  // ---------------------------------------------------------------------------
  // U24 公告列表
  // ---------------------------------------------------------------------------

  /**
   * 公告列表：置顶在前，再按发布时间降序。
   *
   * `unreadCount` 是**当前可见集合的全部未读数**（不是当前页），因为它是给
   * tab 角标用的；类型筛选时按筛选后的集合统计，与列表所见保持一致。
   */
  listAnnouncements(userId: string | null, query: ContentQuery): AnnouncementList {
    const at = nowTs()
    const type = optInt(query.type)
    const readIds = this.readSetOf(userId)

    const visible = this.visibleAnnouncements(at).filter((item) =>
      type === null ? true : item.type === type,
    )

    const rows = visible.map((item) => ({
      id: item.id,
      type: item.type,
      typeName: item.typeName || ANNOUNCEMENT_TYPE_LABEL[item.type],
      title: item.title,
      summary: item.summary,
      pin: item.pin,
      publishAt: item.publishAt,
      isRead: readIds.has(item.id),
    }))

    const paged = paginate(rows, query.cursor, pageSize(query.size))

    return AnnouncementListSchema.parse({
      ...paged,
      unreadCount: rows.filter((item) => !item.isRead).length,
    })
  }

  // ---------------------------------------------------------------------------
  // U25 公告详情
  // ---------------------------------------------------------------------------

  /**
   * 公告详情（副作用：标记已读）。
   *
   * 未发布或已过期的公告一律 404 —— 下架公告还留着详情页，等于把已撤下的
   * 运营内容继续暴露给用户。
   */
  announcementDetail(userId: string | null, id: string): AnnouncementDetail {
    const at = nowTs()
    const item = this.visibleAnnouncements(at).find((entry) => entry.id === id)
    if (!item) throw notFound('公告不存在')

    this.markAnnouncementRead(userId, item.id)

    return AnnouncementDetailSchema.parse({
      id: item.id,
      type: item.type,
      typeName: item.typeName || ANNOUNCEMENT_TYPE_LABEL[item.type],
      title: item.title,
      body: item.body,
      publishAt: item.publishAt,
      version: item.version,
    })
  }

  // ---------------------------------------------------------------------------
  // U26 FAQ
  // ---------------------------------------------------------------------------

  /** FAQ：按 `order` 升序（运营用 order 控制"最常见问题靠前"） */
  faqList(): FaqList {
    return FaqListSchema.parse({
      list: [...FAQ].sort((a, b) => a.order - b.order),
      customerService: { ...CUSTOMER_SERVICE },
    })
  }

  // ---------------------------------------------------------------------------
  // 内部工具
  // ---------------------------------------------------------------------------

  /** 可见公告（上线 + 未过期），已按"置顶优先、发布时间降序"排好 */
  private visibleAnnouncements(at: number): AnnouncementFixture[] {
    return ANNOUNCEMENTS.filter(
      (item) => item.status === ANNOUNCEMENT_STATUS_PUBLISHED,
    )
      .filter((item) => item.expireAt === null || item.expireAt > at)
      .sort((a, b) => Number(b.pin) - Number(a.pin) || b.publishAt - a.publishAt)
  }

  /** 已读集合：游客返回空集（只读视图，不落库） */
  private readSetOf(userId: string | null): Set<string> {
    if (!userId) return new Set<string>()
    return this.store.announcementRead.get(userId) ?? new Set<string>()
  }

  /** 写入已读标记；游客没有用户态可写，直接跳过 */
  private markAnnouncementRead(userId: string | null, announcementId: string): void {
    if (!userId) return
    const existing = this.store.announcementRead.get(userId)
    if (existing) {
      existing.add(announcementId)
      return
    }
    this.store.announcementRead.set(userId, new Set<string>([announcementId]))
  }
}
