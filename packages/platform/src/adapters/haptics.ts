/**
 * 触觉反馈（01 §6.5 第 18 项）：抽到 SSR 时轻微震动，可在设置里关闭。
 */
import type { HapticsAdapter } from '../types.js'
import { getUni } from './uni-env.js'

export function createHaptics(): HapticsAdapter {
  return {
    vibrateShort(): void {
      const uni = getUni()
      if (uni?.vibrateShort) {
        try {
          uni.vibrateShort({ type: 'light' })
          return
        } catch {
          /* fallthrough */
        }
      }
      const nav = (globalThis as unknown as { navigator?: { vibrate?: (ms: number) => boolean } }).navigator
      try {
        nav?.vibrate?.(15)
      } catch {
        /* 部分浏览器不支持，静默忽略 */
      }
    },
  }
}
