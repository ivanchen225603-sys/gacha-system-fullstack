/**
 * 路由参数读取（三端统一）。
 *
 * 页面数据仍以 `platform.router.currentRoute()` 为主，这样 H5 hash 与
 * 小程序路径都能解析成同一种 `{ key: value }`。
 *
 * 小程序上 Vue 的 `onMounted` / `onShow` 可能早于页栈 `options` 就绪，
 * 只读 currentRoute 会得到空 query，详情/抽卡页就会显示「缺少卡池参数」。
 * 因此这里还会合并：
 *  1. 官方 `getCurrentPages()[last].options` / `$page.fullPath`
 *  2. `onLoad` 里通过 `rememberLoadQuery` 记下的参数
 */
import { onLoad } from '@dcloudio/uni-app'
import { getPlatform } from '@aichar/platform'

export type RouteQuery = Record<string, string>

let loadQuery: RouteQuery = {}

function decodeQuery(search: string): RouteQuery {
  const out: RouteQuery = {}
  for (const pair of search.split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const rawKey = eq >= 0 ? pair.slice(0, eq) : pair
    const rawVal = eq >= 0 ? pair.slice(eq + 1) : ''
    try {
      out[decodeURIComponent(rawKey)] = decodeURIComponent(rawVal)
    } catch {
      out[rawKey] = rawVal
    }
  }
  return out
}

function stackQuery(): RouteQuery {
  try {
    const globalFn = (globalThis as { getCurrentPages?: () => Array<{ options?: Record<string, unknown>; $page?: { fullPath?: string } }> }).getCurrentPages
    const pages = globalFn?.()
    const last = pages && pages.length ? pages[pages.length - 1] : undefined
    if (!last) return {}
    const fromOptions: RouteQuery = {}
    if (last.options) {
      for (const [key, value] of Object.entries(last.options)) {
        if (value == null || value === '') continue
        fromOptions[key] = String(value)
      }
    }
    const fullPath = last.$page?.fullPath ?? ''
    const q = fullPath.indexOf('?')
    const fromPath = q >= 0 ? decodeQuery(fullPath.slice(q + 1)) : {}
    return { ...fromOptions, ...fromPath }
  } catch {
    return {}
  }
}

/** 在页面 `onLoad` 里调用，避免首次 mounted 时 query 还是空的。 */
export function rememberLoadQuery(query?: Record<string, unknown>): void {
  const next: RouteQuery = {}
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null || value === '') continue
      next[key] = String(value)
    }
  }
  loadQuery = next
}

/** 绑定官方 onLoad，拿到 query 后立刻回调（通常是 reload/load）。 */
export function bindRouteQueryReload(reload: () => void): void {
  onLoad((query) => {
    rememberLoadQuery(query as Record<string, unknown> | undefined)
    reload()
  })
}

/** 取当前路由的 path（不含 query） */
export function readRoutePath(): string {
  const route = getPlatform().router.currentRoute()
  const index = route.indexOf('?')
  return index >= 0 ? route.slice(0, index) : route
}

/** 取当前路由的 query（同名参数取最后一个） */
export function readRouteQuery(): RouteQuery {
  const route = getPlatform().router.currentRoute()
  const index = route.indexOf('?')
  const fromRoute = index >= 0 ? decodeQuery(route.slice(index + 1)) : {}
  return { ...loadQuery, ...stackQuery(), ...fromRoute }
}
