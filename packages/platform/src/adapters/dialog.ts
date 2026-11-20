/**
 * 弹层适配器：toast / confirm（01 §6.5 第 7 项）。
 *
 * toast 用"订阅式"实现而不是直接调 `uni.showToast`：
 * 这样 ui/base/Toast.vue 能统一渲染（7 套主题下都吃 token），小程序也就不用原生的黑色提示框。
 */
import type { ConfirmOptions, DialogAdapter, ToastAdapter, ToastPayload } from '../types.js'
import { getUni } from './uni-env.js'

export const DEFAULT_TOAST_DURATION = 1600

/** Dismiss a native wx/uni toast (empty-title success icons can linger in the MP simulator). */
function hideNativeToast(): void {
  try {
    getUni()?.hideToast?.()
  } catch {
    // hideToast is missing on some web/H5 stubs
  }
}

export function createToast(): ToastAdapter {
  const listeners = new Set<(payload: ToastPayload | null) => void>()
  let timer: ReturnType<typeof setTimeout> | null = null

  const emit = (payload: ToastPayload | null): void => {
    hideNativeToast()
    for (const listener of listeners) listener(payload)
  }

  return {
    show(message: string, options?: { tone?: ToastPayload['tone']; durationMs?: number }): void {
      if (!message.trim()) return
      const payload: ToastPayload = {
        message,
        tone: options?.tone ?? 'info',
        durationMs: options?.durationMs ?? DEFAULT_TOAST_DURATION,
      }
      if (timer) clearTimeout(timer)
      emit(payload)
      timer = setTimeout(() => emit(null), payload.durationMs)
    },
    subscribe(listener: (payload: ToastPayload | null) => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function createDialog(kind: 'web' | 'uni', toast: ToastAdapter): DialogAdapter {
  return {
    toast,
    confirm(options: ConfirmOptions): Promise<boolean> {
      if (kind === 'uni') {
        return new Promise((resolve) => {
          const uni = getUni()
          if (!uni?.showModal) {
            resolve(true)
            return
          }
          uni.showModal({
            title: options.title,
            content: options.desc ?? '',
            confirmText: options.confirmText ?? '确定',
            cancelText: options.cancelText ?? '取消',
            success: (res: { confirm?: boolean }) => resolve(Boolean(res.confirm)),
            fail: () => resolve(false),
          })
        })
      }
      const native = (globalThis as unknown as { confirm?: (message: string) => boolean }).confirm
      if (!native) return Promise.resolve(true)
      return Promise.resolve(native(`${options.title}\n${options.desc ?? ''}`))
    },
  }
}
