/**
 * 动画适配器（01 §6.5 第 4 项）：`playReveal(el, opts)`。
 *
 * 硬约束：动画只用 `transform/opacity`（合成层），时长来自 design-tokens，
 * 且尊重"减少动效"设置（reduceMotion 时直接瞬时完成）。
 */
import type { AnimationAdapter } from '../types.js'

const DEFAULT_REVEAL_MS = 550

export interface AnimationOptions {
  durationMs?: number
  respectReduceMotion?: boolean
  /** 由调用方注入当前设置（settings.reduceMotion） */
  reduceMotion?: boolean
}

export function createAnimation(): AnimationAdapter {
  return {
    async playReveal(element: unknown, options: AnimationOptions = {}): Promise<void> {
      const duration = options.durationMs ?? DEFAULT_REVEAL_MS
      const reduceMotion = options.respectReduceMotion !== false && options.reduceMotion === true
      if (reduceMotion || duration <= 0) return

      const el = element as HTMLElement | null
      if (!el || typeof el.animate !== 'function') {
        // 小程序没有 Web Animations API：交给 CSS 类（时长由 tokens 的 --dur-reveal-* 决定）
        await new Promise((resolve) => setTimeout(resolve, duration))
        return
      }

      const animation = el.animate(
        [
          { transform: 'translateY(12px) scale(0.96)', opacity: 0 },
          { transform: 'translateY(0) scale(1)', opacity: 1 },
        ],
        { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' },
      )
      await animation.finished.catch(() => undefined)
    },
  }
}
