/**
 * 记录模块（U09 ~ U11）。
 *
 * 只有 `StoreService` 一个依赖，来自 `CoreModule`（@Global），因此不写 `imports`。
 * 本模块不写任何数据 —— 记录由抽卡链路（`DrawService`）产生，这里只负责读与聚合，
 * 这个边界保证了"记录不可篡改"（没有写入入口）。
 */
import { Module } from '@nestjs/common'
import { RecordController } from './record.controller.js'
import { RecordService } from './record.service.js'

@Module({
  controllers: [RecordController],
  providers: [RecordService],
  exports: [RecordService],
})
export class RecordModule {}
