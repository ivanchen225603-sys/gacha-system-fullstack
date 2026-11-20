/**
 * 用户接口（U29 ~ U32）。
 *
 * 为什么一个文件里有两个 controller：U29 的路由是 `/api/v1/share/card`，与
 * `/api/v1/user/**` 不同前缀。`main.ts` 不设全局前缀，路由只能写在 controller 上，
 * 所以按前缀拆成两个类，共用一个 `UserService`（比为一个接口新建一个模块更省事）。
 *
 * 所有方法直接 `return` 裸 DTO，包络由全局 `ResponseInterceptor` 负责。
 */
import { Body, Controller, Get, Inject, Put, Query } from '@nestjs/common'
import { CurrentUser } from '../../common/auth.guard.js'
import { UserService } from './user.service.js'

@Controller('api/v1/user')
export class UserController {
  /** 显式 `@Inject`：esbuild（tsx）不产出 `design:paramtypes`，靠类型注入会拿到 undefined */
  constructor(@Inject(UserService) private readonly userService: UserService) {}

  /** U30 个人资料（含设置，避免二次请求） */
  @Get('profile')
  profile(@CurrentUser({ required: true }) userId: string) {
    return this.userService.profileOf(userId)
  }

  /** U31 设置更新（patch 语义：只覆盖传了的字段） */
  @Put('settings')
  updateSettings(@CurrentUser({ required: true }) userId: string, @Body() body: unknown) {
    return this.userService.updateSettings(userId, body)
  }

  /** U32 保底进度（多池一次返回） */
  @Get('pity')
  pity(@CurrentUser({ required: true }) userId: string) {
    return this.userService.pityList(userId)
  }
}

@Controller('api/v1/share')
export class ShareController {
  /** 显式 `@Inject`：同上，不依赖 `emitDecoratorMetadata` */
  constructor(@Inject(UserService) private readonly userService: UserService) {}

  /** U29 分享卡片（需已拥有该卡牌） */
  @Get('card')
  card(@CurrentUser({ required: true }) userId: string, @Query('cardId') cardId?: string) {
    return this.userService.shareCard(userId, cardId)
  }
}
