/**
 * 路由适配器（01 §6.5 第 14 项）。
 *
 * ★★ 关键约束（踩过一次，别再踩）：
 *
 *  1. **H5 也必须走 uni 的页面栈 API**，不能直接 `history.pushState`。
 *     裸 history 只改地址栏，不会让 uni-app 挂载目标页 —— 表现为"URL 变成
 *     /pages/login/index 了，界面还停在闪屏转圈"（启动页就是死在这里）。
 *     uni-app 的 H5 运行时同样提供 `navigateTo / redirectTo / switchTab`，
 *     只要 `uni` 存在就必须优先用它。
 *
 *  2. **`navigateTo` / `redirectTo` 打不开 tabBar 页**（uni 会直接 fail）。
 *     卡池 / 图鉴 / 背包 / 我的 都是 tabBar 页，必须 `switchTab`。
 *     这里不在适配器里维护一份 tabBar 清单（会和 pages.json 漂移），
 *     而是用 `fail` 回调降级到 `switchTab`：打不开就换正确姿势，
 *     调用方（页面）因此不需要知道哪个页是 tab。
 *
 *  3. 小程序页面栈上限 10 层 → 栈深时 `to()` 降级为 `replace`，避免"点了没反应"。
 */
import type { RouterAdapter } from '../types.js'
import { getUni, type UniLike } from './uni-env.js'

const MAX_STACK = 10

interface PageRecord {
  route?: string
  $page?: { fullPath?: string }
  options?: Record<string, string>
}

/**
 * H5 的 `window.uni` 有 `navigateTo`，但 **没有** `uni.getCurrentPages`
 * （那是运行时全局函数 `getCurrentPages()`）。只问 `uni.getCurrentPages`
 * 会拿到空栈，`currentRoute()` 变成 `''`，详情页读不到 `?code=`。
 */
function listPages(uni: UniLike | null): PageRecord[] {
  const fromUni = uni?.getCurrentPages?.()
  if (Array.isArray(fromUni) && fromUni.length) return fromUni as PageRecord[]
  const globalFn = (globalThis as { getCurrentPages?: () => PageRecord[] }).getCurrentPages
  try {
    const fromGlobal = globalFn?.()
    if (Array.isArray(fromGlobal) && fromGlobal.length) return fromGlobal
  } catch {
    // 非 uni 运行时没有这个全局函数
  }
  return []
}

function currentStackDepth(uni: UniLike | null): number {
  const pages = listPages(uni)
  return pages.length ? pages.length : 1
}

function normalizePath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`
}

/** uni 页面栈实现（H5 / 小程序 / App 共用） */
function createUniRouter(uni: UniLike): RouterAdapter {
  /** tabBar 页用 switchTab 才能打开；这里把"打不开就换姿势"封装成统一入口 */
  function openPage(url: string, primary: 'navigateTo' | 'redirectTo'): void {
    uni[primary]?.({
      url,
      fail: () => {
        uni.switchTab?.({ url })
      },
    })
  }

  return {
    to(path: string): void {
      const url = normalizePath(path)
      if (currentStackDepth(uni) >= MAX_STACK) {
        openPage(url, 'redirectTo')
        return
      }
      openPage(url, 'navigateTo')
    },
    replace(path: string): void {
      openPage(normalizePath(path), 'redirectTo')
    },
    back(delta = 1): void {
      uni.navigateBack?.({ delta })
    },
    switchTab(path: string): void {
      uni.switchTab?.({ url: normalizePath(path) })
    },
    currentRoute(): string {
      // Array.prototype.at is missing on the official Android JS engine
      // (TypeError: er(...).at is not a function) and blanks pages that
      // read the route query via currentRoute().
      const stack = listPages(uni)
      const last = stack.length ? stack[stack.length - 1] : undefined
      if (!last) return ''
      if (last.$page?.fullPath) return last.$page.fullPath
      const route = last.route ?? ''
      const options = last.options
      if (options && Object.keys(options).length) {
        const q = Object.entries(options)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
        const path = route.startsWith('/') ? route : `/${route}`
        return q ? `${path}?${q}` : path
      }
      return route
    },
  }
}

interface VueRouterLike {
  push: (to: Record<string, unknown>) => unknown
  replace: (to: Record<string, unknown>) => unknown
  back?: () => void
  go?: (delta: number) => void
  resolve?: (to: { path: string }) => { meta?: { isTabBar?: boolean } }
  currentRoute?: { value?: { path?: string; fullPath?: string } }
}

/**
 * uni-app H5 把页面栈建在 Vue Router 上（app.$router.push({ force: true })）。
 * 官方 `uni.navigateTo` 只有被静态引用时才会挂到 `window.uni`；
 * 没挂上时，直接走这套 $router，效果与官方 API 相同。
 */
function getVueRouter(): VueRouterLike | null {
  const doc = (globalThis as unknown as { document?: { getElementById?: (id: string) => { __vue_app__?: { config?: { globalProperties?: { $router?: VueRouterLike } } } } } }).document
  const router = doc?.getElementById?.('app')?.__vue_app__?.config?.globalProperties?.$router
  if (router && typeof router.push === 'function' && typeof router.replace === 'function') {
    return router
  }
  return null
}

function splitUrl(path: string): { path: string; query: Record<string, string> } {
  const url = normalizePath(path)
  const q = url.indexOf('?')
  if (q < 0) return { path: url, query: {} }
  const query: Record<string, string> = {}
  for (const part of url.slice(q + 1).split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const key = eq < 0 ? part : part.slice(0, eq)
    const value = eq < 0 ? '' : part.slice(eq + 1)
    try {
      query[decodeURIComponent(key)] = decodeURIComponent(value)
    } catch {
      query[key] = value
    }
  }
  return { path: url.slice(0, q), query }
}

function isTabRoute(router: VueRouterLike, path: string): boolean {
  try {
    return Boolean(router.resolve?.({ path })?.meta?.isTabBar)
  } catch {
    return false
  }
}

function createVueRouterAdapter(router: VueRouterLike): RouterAdapter {
  function open(path: string, mode: 'push' | 'replace'): void {
    const target = splitUrl(path)
    if (isTabRoute(router, target.path)) {
      router.replace({ path: target.path, query: target.query, force: true })
      return
    }
    router[mode]({ path: target.path, query: target.query, force: true })
  }
  return {
    to(path: string): void {
      open(path, 'push')
    },
    replace(path: string): void {
      open(path, 'replace')
    },
    back(delta = 1): void {
      if (delta !== 1 && typeof router.go === 'function') {
        router.go(-delta)
        return
      }
      router.back?.()
    },
    switchTab(path: string): void {
      const target = splitUrl(path)
      router.replace({ path: target.path, query: target.query, force: true })
    },
    currentRoute(): string {
      // path 不含 query；readRouteQuery 要从 fullPath 解析 ?code=
      const current = router.currentRoute?.value
      return (current?.fullPath as string | undefined) ?? current?.path ?? ''
    },
  }
}

function createHistoryRouter(): RouterAdapter {
  const history = (globalThis as unknown as { history?: History }).history
  return {
    to(path: string): void {
      history?.pushState?.({}, '', normalizePath(path))
    },
    replace(path: string): void {
      history?.replaceState?.({}, '', normalizePath(path))
    },
    back(delta = 1): void {
      history?.go?.(-delta)
    },
    switchTab(path: string): void {
      history?.pushState?.({}, '', normalizePath(path))
    },
    currentRoute(): string {
      const location = (globalThis as unknown as { location?: Location }).location
      if (!location) return ''
      if (location.hash && location.hash.length > 1) {
        return location.hash.replace(/^#/, '')
      }
      return `${location.pathname}${location.search}`
    },
  }
}

export function createRouter(kind: 'web' | 'uni'): RouterAdapter {
  /**
   * 必须在**每次调用时**再取 uni，不能在工厂里一次性拍板。
   *
   * H5 的 `createH5Platform()` 把 kind 设为 `web`，且 getPlatform() 可能在
   * `window.uni` 注入之前就被 store / 页面 setup 调到。若此处提前落到
   * history.replaceState，就会出现"地址栏变成 /pages/login/index，界面仍停在闪屏"
   * （本文件顶部注释里写过的坑）。
   */
  const historyRouter = createHistoryRouter()

  function resolve(): RouterAdapter {
    const uni = getUni()
    if (uni && (kind === 'uni' || typeof uni.navigateTo === 'function')) {
      return createUniRouter(uni)
    }
    const vueRouter = getVueRouter()
    if (vueRouter) {
      return createVueRouterAdapter(vueRouter)
    }
    return historyRouter
  }

  return {
    to(path: string): void {
      resolve().to(path)
    },
    replace(path: string): void {
      resolve().replace(path)
    },
    back(delta = 1): void {
      resolve().back(delta)
    },
    switchTab(path: string): void {
      resolve().switchTab(path)
    },
    currentRoute(): string {
      // Mini-program / App (kind=uni): always prefer the uni page stack.
      // WeChat DevTools still exposes a dummy window.location (no ?code=);
      // trusting it made pool detail / draw show "缺少卡池参数".
      if (kind === 'uni') {
        const route = resolve().currentRoute()
        if (route) return route
      }
      // H5: the address-bar hash updates immediately on `page.goto` / a
      // typed URL, while vue-router and getCurrentPages() lag one tick.
      const hash = historyRouter.currentRoute()
      const vueRouter = getVueRouter()
      const fromVue = vueRouter ? createVueRouterAdapter(vueRouter).currentRoute() : ''
      if (hash && hash !== fromVue) return hash
      if (fromVue) return fromVue
      const route = resolve().currentRoute()
      if (route) return route
      return hash
    },
  }
}
