/**
 * 鉴权模块。
 *
 * 依赖 `UserModule` 只为一件事：登录响应里的 `profile` 必须与 U30 用同一套装配逻辑
 * （`UserService.profileOf`）。依赖方向是单向的（Auth → User），不会成环。
 */
import { Module } from '@nestjs/common'
import { AuthController } from './auth.controller.js'
import { AuthService } from './auth.service.js'
import { UserModule } from '../user/user.module.js'

@Module({
  imports: [UserModule],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
