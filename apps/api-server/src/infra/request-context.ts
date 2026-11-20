/**
 * 请求级上下文（AsyncLocalStorage）。
 *
 * `STORE_DRIVER=pg` 时，每个请求拿到一份**只装了当前用户数据**的 `MemoryStore`
 * （由 `infra/pg/uow.ts` 在用户锁内从 PG 装载），业务代码照旧同步读写 `storeService.store`；
 * 响应发出前把变更在同一事务里写回 PG。内存模式下没有上下文，回落到进程内单例。
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { MemoryStore } from './store.js'

export interface RequestScope {
  published?: import('../modules/admin/admin.state.js').PublishedPool[]
  store: MemoryStore
}

export const requestScope = new AsyncLocalStorage<RequestScope>()
