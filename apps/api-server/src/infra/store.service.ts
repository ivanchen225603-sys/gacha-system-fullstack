/**
 * 仓储入口（Nest provider）。
 *
 * 这里刻意**不**为每个实体写 Repository 类：业务代码依赖的是 `store` 暴露的字段名
 * （与表名一一对应）。两种驱动：
 *  - `STORE_DRIVER=memory`（默认/测试）：进程内单例 `MemoryStore`，启动即播种；
 *  - `STORE_DRIVER=pg`：`store` 返回**当前请求**的工作集（AsyncLocalStorage），
 *    由 `infra/pg/uow.ts` 在 PG 事务 + 用户级 advisory 锁内装载/写回，多进程安全。
 */
import { Injectable } from '@nestjs/common'
import { APP_CONFIG } from '../config.js'
import { MemoryStore } from './store.js'
import { seedStore } from './seed.js'
import { requestScope } from './request-context.js'

@Injectable()
export class StoreService {
  private readonly base = new MemoryStore()

  constructor() {
    if (APP_CONFIG.storeDriver === 'memory') seedStore(this.base)
  }

  get store(): MemoryStore {
    return requestScope.getStore()?.store ?? this.base
  }
}
