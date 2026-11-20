/**
 * mock server：`installMock(httpClient)` 按路径表路由到 handler（02 §5.1 / §5.3）。
 *
 * 调用点只有一处：`platform/adapters/request.ts` 里 `if (USE_MOCK) installMock(client)`。
 * **页面与 store 里不允许出现 `if (USE_MOCK)`。**
 */
import { ERROR_CODE, fail, type ApiResponse } from '@aichar/shared/schema'
import type { HttpClient, HttpRequest, HttpResponse, QueryValue } from '@aichar/shared/api'
import { matchRoute, ROUTES } from './router.js'
import { withDelay } from './delay.js'
import { getScenario, parseScenario, setScenario } from './scenario.js'
import { seedStore } from './seed.js'
import { getStore, replaceStore, type MockStore } from './store.js'
import { clearPersistedStore, loadPersistedStore, persistStore } from './persist.js'
import { resetAuthState } from './handlers/auth.js'
import type { MockRequest } from './handler-types.js'

function normalizeQuery(query: HttpRequest['query']): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue
    out[key] = String(value as QueryValue)
  }
  return out
}

/** 单次请求分发（纯函数式：入参 → 出参，副作用只在 store 上） */
export async function dispatch(request: HttpRequest): Promise<HttpResponse<unknown>> {
  const at = Date.now()

  /**
   * H5 生产包可能把 `@aichar/api-mock` 打成两份模块，
   * `bootstrapMock()` 种的是 A 实例，请求拦截走 B 实例（wallet.freeDate 仍是空串），
   * U16 的 WalletSchema 就会抛 too_small，登录卡在「refreshWallet」。
   * 这里按「未播种」再种一次，幂等且只影响尚未初始化的那份 store。
   */
  if (!getStore().wallet.freeDate) {
    const saved = loadPersistedStore()
    if (saved) replaceStore(saved)
    else seedStore()
  }


  // `?force=error` / `?force=empty` 用于三态走查
  if (getScenario() === 'error') {
    return fail(ERROR_CODE.INTERNAL, at)
  }

  const matched = matchRoute(request.method, request.path)
  if (!matched) {
    return fail(ERROR_CODE.NOT_FOUND, at)
  }

  const mockRequest: MockRequest = {
    method: request.method,
    path: request.path,
    params: matched.params,
    query: normalizeQuery(request.query),
    headers: request.headers ?? {},
    body: request.body,
  }

  const response = await withDelay(() => matched.route.handler(mockRequest))
  persistStore(getStore())
  return response
}


/** 安装到 platform 的请求适配器上（唯一入口） */
export function installMock(client: HttpClient): void {
  client.setMockHandler(dispatch)
}

export function uninstallMock(client: HttpClient): void {
  client.setMockHandler(null)
}

export interface BootstrapMockOptions {
  /** 传入 `location.search` 即可自动解析 `?force=` */
  search?: string
  /** 直接指定场景（小程序没有 URL query 时用） */
  scenario?: string
  /** 已有 store 时是否强制重置 */
  force?: boolean
}

/**
 * 装载初始数据（应用启动时调用一次；刷新页面即重置）。
 * 返回 store 便于调试与测试断言。
 */
export function bootstrapMock(options: BootstrapMockOptions = {}): MockStore {
  if (options.search) parseScenario(options.search)
  else if (options.scenario) setScenario(options.scenario)
  if (options.force) {
    clearPersistedStore()
    resetAuthState()
    const seeded = seedStore()
    persistStore(seeded)
    return seeded
  }
  const saved = loadPersistedStore()
  if (saved) {
    resetAuthState()
    return replaceStore(saved)
  }
  resetAuthState()
  const seeded = seedStore()
  persistStore(seeded)
  return seeded
}

/** 完全重置（测试用 / 设置页「重置模拟数据」） */
export function resetMock(): MockStore {
  clearPersistedStore()
  resetAuthState()
  const seeded = seedStore()
  persistStore(seeded)
  return seeded
}

export function currentStore(): MockStore {
  return getStore()
}

/** 自检：路由表条数必须 = 32 U + 3 A */
export function routeCount(): { total: number; u: number; a: number } {
  const u = ROUTES.filter((route) => route.id.startsWith('U')).length
  const a = ROUTES.filter((route) => route.id.startsWith('A')).length
  return { total: ROUTES.length, u, a }
}

export type { MockStore }
