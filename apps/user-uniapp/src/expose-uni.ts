/**
 * 强制引用官方 `uni.*` API，让 H5 构建把它们打进包并挂到全局 `uni`。
 *
 * `@aichar/platform` 不经过 uni-app 编译器，动态取值（`getUni().navigateTo`）
 * 会被 tree-shake。结果是 `window.uni` 一直是空对象 `{}`，路由适配器只能
 * 落到 `history.replaceState`，表现为地址栏变了、页面还停在闪屏。
 *
 * 必须写成 `uni.navigateTo` 这种静态成员访问，编译器才能收集到 API。
 * 这里只读取引用，不调用。
 */
export function exposeOfficialUni(): void {
  if (typeof uni === 'undefined') return

  void uni.navigateTo
  void uni.redirectTo
  void uni.reLaunch
  void uni.switchTab
  void uni.navigateBack
  // getCurrentPages 是全局函数，不在 uni 对象上
  void (typeof getCurrentPages === "function" ? getCurrentPages : undefined)
  void uni.showToast
  void uni.hideToast
  void uni.showModal
  void uni.getStorageSync
  void uni.setStorageSync
  void uni.removeStorageSync
  void uni.getSystemInfoSync
  void uni.getWindowInfo
  void uni.vibrateShort
  void uni.setClipboardData
  void uni.request

  // WeChat shows a persistent checkmark overlay when showToast is called
  // with an empty title (common automator / default-success pitfall).
  type ToastHost = {
    showToast?: (options?: Record<string, unknown>) => void
    hideToast?: () => void
  }

  const guardShowToast = (target: ToastHost | undefined): void => {
    if (!target || typeof target.showToast !== 'function') return
    const officialShow = target.showToast.bind(target)
    const wrapped = (options?: { title?: unknown } & Record<string, unknown>): void => {
      const title = typeof options?.title === 'string' ? options.title.trim() : ''
      if (!title) {
        target.hideToast?.()
        return
      }
      officialShow(options)
    }
    try {
      target.showToast = wrapped
    } catch {
      try {
        Object.defineProperty(target, 'showToast', {
          configurable: true,
          writable: true,
          value: wrapped,
        })
      } catch {
        // host uni/wx object may be non-configurable on some runtimes
      }
    }
  }

  guardShowToast(uni)
  const wxHost = (globalThis as unknown as { wx?: ToastHost }).wx
  guardShowToast(wxHost)
  try {
    uni.hideToast?.()
  } catch {
    // ignore missing hideToast
  }

  const g = globalThis as unknown as { uni: typeof uni }
  g.uni = uni
}
