/**
 * 鉴权接口（A01 ~ A03）。
 *
 * 登录与刷新必须 `@Public()`：此时还没有有效 access，走默认守卫会 401 死锁。
 * 登出不标 `@Public()`：它需要一个有效 access 才能定位"吊销谁"。
 */
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common'
import { CurrentAuth, Public, type AuthContext } from '../../common/auth.guard.js'
import { AuthService } from './auth.service.js'

@Controller('api/v1/auth')
export class AuthController {
  /** 显式 `@Inject`：esbuild（tsx）不产出 `design:paramtypes`，靠类型注入会拿到 undefined */
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  /** A01 登录（sms / wechat / password） */
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown) {
    return this.authService.login(body)
  }

  /** A02 刷新 access token */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() body: unknown) {
    return this.authService.refresh(body)
  }

  /** A03 登出（吊销该用户全部会话） */
  @Post('logout')
  @HttpCode(200)
  logout(@CurrentAuth() auth: AuthContext | null) {
    return this.authService.logout(auth)
  }
}
