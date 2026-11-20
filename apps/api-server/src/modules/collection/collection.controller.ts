/**
 * 收集与转化接口（U12 / U13 / U14 / U15）。
 *
 * 只做三件事：取登录态、取参数、转调 service，然后 `return` 裸 DTO
 * ——包络由全局 `ResponseInterceptor` 统一处理，业务错误由 `AppError` 抛。
 *
 * ★ 路由顺序有硬约束：`mine` 必须声明在 `:cardId` 之前。Express 按注册顺序
 *   匹配，反了的话 `GET /api/v1/cards/mine` 会被当成 `cardId = "mine"` 的详情请求，
 *   表现为"图鉴页 404 / 卡牌不存在"。
 */
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common'
import type {
  CardDetail,
  ConvertResult,
  MarkReadResult,
  MyCardList,
} from '@aichar/shared/schema'
import { CurrentUser } from '../../common/auth.guard.js'
import { CollectionService, type MyCardQuery } from './collection.service.js'

@Controller('api/v1/cards')
export class CollectionController {
  // 显式 `@Inject`：tsx(esbuild) 不实现 `emitDecoratorMetadata`，controller 的
  // 构造参数同样拿不到 paramtypes，否则 service 会是 undefined。
  constructor(
    @Inject(CollectionService) private readonly collectionService: CollectionService,
  ) {}

  /** U12 我的图鉴（必须排在 `:cardId` 之前） */
  @Get('mine')
  mine(
    @CurrentUser({ required: true }) userId: string,
    @Query() query: MyCardQuery,
  ): MyCardList {
    return this.collectionService.listMine(userId, query)
  }

  /** U13 卡牌详情（未拥有的卡也可查看，用于图鉴未点亮格子） */
  @Get(':cardId')
  detail(
    @CurrentUser({ required: true }) userId: string,
    @Param('cardId') cardId: string,
  ): CardDetail {
    return this.collectionService.detail(userId, cardId)
  }

  /** U14 重复卡转化（幂等：userId + requestId 只结算一次） */
  @Post('convert')
  async convert(
    @CurrentUser({ required: true }) userId: string,
    @Body() body: unknown,
  ): Promise<ConvertResult> {
    return this.collectionService.convert(userId, body)
  }

  /** U15 清除新卡标记（天然幂等） */
  @Post('mark-read')
  markRead(
    @CurrentUser({ required: true }) userId: string,
    @Body() body: unknown,
  ): MarkReadResult {
    return this.collectionService.markRead(userId, body)
  }
}
