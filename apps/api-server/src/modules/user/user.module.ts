/**
 * 用户模块。
 *
 * `UserService` 需要导出：`AuthModule` 的登录响应用它装配 profile（唯一装配入口）。
 * 其余依赖（仓储 / 资产 / 视图）来自 @Global 的 `CoreModule`，无需 import。
 */
import { Module } from '@nestjs/common'
import { ShareController, UserController } from './user.controller.js'
import { UserService } from './user.service.js'

@Module({
  controllers: [UserController, ShareController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
