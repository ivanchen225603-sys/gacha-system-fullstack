/**
 * 任务模块。
 *
 * 依赖全部来自 `CoreModule`（@Global）：仓储、资产写入口、用户串行锁。
 * 因此这里**不 imports 任何东西** —— 显式再 import 一次只会制造重复提供者。
 */
import { Module } from '@nestjs/common'
import { TaskController } from './task.controller.js'
import { TaskService } from './task.service.js'

@Module({
  controllers: [TaskController],
  providers: [TaskService],
  exports: [TaskService],
})
export class TaskModule {}
