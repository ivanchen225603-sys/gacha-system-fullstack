/**
 * 运营内容模块（只读 + 已读标记）。
 *
 * 与其它业务模块的差别：本模块**不写业务数据**，唯一副作用是
 * `store.announcementRead`（公告已读）。因此不需要 `AssetService` / `UserLock`。
 */
import { Module } from '@nestjs/common'
import { ContentController } from './content.controller.js'
import { ContentService } from './content.service.js'

@Module({
  controllers: [ContentController],
  providers: [ContentService],
})
export class ContentModule {}
