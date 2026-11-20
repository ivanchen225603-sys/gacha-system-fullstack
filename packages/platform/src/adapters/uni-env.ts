/**
 * `uni` 全局的安全访问层。
 *
 * 为什么不用 `@dcloudio/types`：M0 的 H5 预览也要能构建（未装 uni 运行时的情况下不能因为类型报错），
 * 这里用最小的结构化类型描述我们真正用到的 API，三端都安全。
 */

type AnyFn = (...args: never[]) => unknown

export interface UniLike {
  request?: (options: Record<string, unknown>) => unknown
  getStorageSync?: (key: string) => unknown
  setStorageSync?: (key: string, value: unknown) => void
  removeStorageSync?: (key: string) => void
  showToast?: (options: Record<string, unknown>) => void
  hideToast?: () => void
  showModal?: (options: Record<string, unknown>) => void
  navigateTo?: (options: Record<string, unknown>) => void
  redirectTo?: (options: Record<string, unknown>) => void
  navigateBack?: (options: Record<string, unknown>) => void
  switchTab?: (options: Record<string, unknown>) => void
  reLaunch?: (options: Record<string, unknown>) => void
  getWindowInfo?: () => Record<string, unknown>
  getSystemInfoSync?: () => Record<string, unknown>
  vibrateShort?: (options?: Record<string, unknown>) => void
  login?: (options: Record<string, unknown>) => void
  setClipboardData?: (options: Record<string, unknown>) => void
  getMenuButtonBoundingClientRect?: () => { top: number; height: number; bottom?: number; left?: number; right?: number; width?: number }
  getCurrentPages?: () => Array<{ route?: string }>
  onWindowResize?: (handler: (event: { size: { windowWidth: number; windowHeight: number } }) => void) => void
}

interface GlobalWithUni {
  uni?: UniLike
  wx?: UniLike
  plus?: unknown
}

function globalObject(): GlobalWithUni {
  return globalThis as unknown as GlobalWithUni
}

export function getUni(): UniLike | null {
  return globalObject().uni ?? globalObject().wx ?? null
}

export function hasUni(): boolean {
  return getUni() !== null
}

export type MenuButtonRect = {
  top: number
  height: number
  bottom?: number
  left?: number
  right?: number
  width?: number
}

/** Prefer `uni`, then `wx` — some runtimes expose the capsule API on only one of them. */
export function getMenuButtonRect(): MenuButtonRect | null {
  const g = globalObject()
  const candidates = [g.uni, g.wx]
  for (const api of candidates) {
    const fn = api?.getMenuButtonBoundingClientRect
    if (typeof fn !== 'function') continue
    try {
      const rect = fn()
      if (rect && rect.height > 0 && rect.top > 0) return rect
    } catch {
      /* try next */
    }
  }
  return null
}

export function safeCall<T>(fn: (() => T) | undefined, fallback: T): T {
  if (!fn) return fallback
  try {
    return fn()
  } catch {
    return fallback
  }
}

export type { AnyFn }
