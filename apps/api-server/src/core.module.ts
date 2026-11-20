import { AdminStateService } from './modules/admin/admin.state.js'
import { RuntimeConfigService } from './infra/runtime-config.service.js'
/**
 * 全局基础设施模块（仓储、视图翻译、用户串行锁）。
 *
 * 设为 `@Global()` 是因为每个业务模块都要用它，逐个 `imports` 只会制造噪音；
 * 代价是依赖关系不如显式声明清晰 —— 所以这里只放**真正全局**的三样东西。
 */
import { Global, Module } from '@nestjs/common'
import { StoreService } from './infra/store.service.js'
import { ViewService } from './infra/view.service.js'
import { AssetService } from './infra/asset.service.js'
import { UserLock } from './infra/user-lock.js'

@Global()
@Module({
  providers: [StoreService, ViewService, AssetService, UserLock, AdminStateService, RuntimeConfigService],
  exports: [StoreService, ViewService, AssetService, UserLock, AdminStateService, RuntimeConfigService],
})
export class CoreModule {}
