/**
 * 任务接口（U20 / U21）。
 *
 * 两条都要登录：任务进度是按 `userId` 分键的，没有登录态就没有"我的任务"这个概念。
 * controller 只做"取 userId + 转发"，返回裸 DTO 交给全局 `ResponseInterceptor` 包络；
 * 业务错误由 service 抛 `AppError`（HTTP 仍 200，`code != 0`）。
 */
import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common'
import { CurrentUser } from '../../common/auth.guard.js'
import { TaskService } from './task.service.js'

@Controller('api/v1/tasks')
export class TaskController {
  /** 显式 `@Inject`：esbuild（tsx）不产出 `design:paramtypes`，靠类型注入会拿到 undefined */
  constructor(@Inject(TaskService) private readonly taskService: TaskService) {}

  /** U20 任务列表（每日 + 成长，含进度与红点计数） */
  @Get()
  list(@CurrentUser({ required: true }) userId: string) {
    return this.taskService.list(userId)
  }

  /**
   * U21 任务领取。
   *
   * `taskId` 走路径而不是 body：领取的对象是路径上的"哪一个任务"，
   * `requestId` 才是 body 里的幂等键，两者语义不同不该混在一起。
   */
  @Post(':taskId/claim')
  claim(
    @CurrentUser({ required: true }) userId: string,
    @Param('taskId') taskId: string,
    @Body() body: unknown,
  ) {
    return this.taskService.claim(userId, taskId, body)
  }
}
