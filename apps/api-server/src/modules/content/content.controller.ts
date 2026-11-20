/**
 * 运营内容接口（U24 / U25 / U26）。
 *
 * 三条都是公开接口（游客可看），所以标 `@Public()`；同时用无参 `@CurrentUser()`
 * 取**可选**登录态，供 `isRead` / `unreadCount` 使用（未登录返回 `null`）。
 *
 * 路径写成完整形式（`announcements` / `faq`），因为它们是 `/api/v1` 下的两个
 * 并列资源，拆成两个 controller 只会多一层壳，契约上并没有独立的 `/content` 前缀。
 */
import { Controller, Get, Inject, Param, Query } from '@nestjs/common'
import type {
  AnnouncementDetail,
  AnnouncementList,
  FaqList,
} from '@aichar/shared/schema'
import { CurrentUser, Public } from '../../common/auth.guard.js'
import { ContentService, type ContentQuery } from './content.service.js'

@Controller('api/v1')
export class ContentController {
  // 显式 `@Inject`：tsx(esbuild) 不实现 `emitDecoratorMetadata`，此处不写会让
  // contentService 变成 undefined（同 collection.controller.ts 的说明）。
  constructor(@Inject(ContentService) private readonly contentService: ContentService) {}

  /** U24 公告列表（置顶优先，含全部未读数） */
  @Public()
  @Get('announcements')
  announcements(
    @CurrentUser() userId: string | null,
    @Query() query: ContentQuery,
  ): AnnouncementList {
    return this.contentService.listAnnouncements(userId, query)
  }

  /** U25 公告详情（读到即标记已读，客户端无需再调 mark-read） */
  @Public()
  @Get('announcements/:id')
  announcement(
    @CurrentUser() userId: string | null,
    @Param('id') id: string,
  ): AnnouncementDetail {
    return this.contentService.announcementDetail(userId, id)
  }

  /** U26 FAQ / 客服入口 */
  @Public()
  @Get('faq')
  faq(): FaqList {
    return this.contentService.faqList()
  }
}
