/**
 * 应用根模块：把 35 条用户端接口按域拆成 11 个子模块。
 *
 * 为什么分这么细：每个域的数据源与不变量完全不同（抽卡要串行、内容只读、
 * 资源要账实相符），拆开后一个域的重构不会牵动另一个域。
 * 后台接口（B01~B17）在 `modules/admin`，鉴权体系与用户端隔离。
 * 观测端点 `/metrics` 在 `modules/metrics`：它**不鉴权、不限流、不参与自统计**
 * （Prometheus 抓取不带 token，抓取本身也不该被算成业务流量）。
 */
import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { CoreModule } from './core.module.js'
import { AuthGuard } from './common/auth.guard.js'
import { AuthModule } from './modules/auth/auth.module.js'
import { PoolModule } from './modules/pool/pool.module.js'
import { DrawModule } from './modules/draw/draw.module.js'
import { RecordModule } from './modules/record/record.module.js'
import { CollectionModule } from './modules/collection/collection.module.js'
import { AssetModule } from './modules/asset/asset.module.js'
import { TaskModule } from './modules/task/task.module.js'
import { ShopModule } from './modules/shop/shop.module.js'
import { ContentModule } from './modules/content/content.module.js'
import { ComplianceModule } from './modules/compliance/compliance.module.js'
import { UserModule } from './modules/user/user.module.js'
import { AdminModule } from './modules/admin/admin.module.js'
import { MetricsModule } from './modules/metrics/metrics.module.js'

@Module({
  imports: [
    CoreModule,
    AuthModule,
    PoolModule,
    DrawModule,
    RecordModule,
    CollectionModule,
    AssetModule,
    TaskModule,
    ShopModule,
    ContentModule,
    ComplianceModule,
    UserModule,
    AdminModule,
    MetricsModule,
  ],
  providers: [
    // 全局守卫：默认要求登录，`@Public()` 放行
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
