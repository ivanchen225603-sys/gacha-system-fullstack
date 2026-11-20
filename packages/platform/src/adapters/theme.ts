/**
 * 主题适配器（01 §1.6.2 的落地写法）。
 *
 * 三端统一：**只返回根 view 的 class**（`.theme-xxx`）。
 * H5/App 额外可以把主题同步到 `<html data-theme>` 作为可选增强（影响浏览器 UI 色），
 * **绝不依赖 `:root` 承载变量**——小程序 WXSS 对 `:root` 支持不完整。
 */
import { DEFAULT_THEME, normalizeThemeId, themeClass } from '@aichar/shared/constants'
import type { StorageAdapter, ThemeCapability } from '../types.js'
import { STORAGE_KEYS } from './storage.js'

export function createTheme(storage: StorageAdapter, kind: 'web' | 'uni'): ThemeCapability {
  let currentThemeId = normalizeThemeId(storage.get<string>(STORAGE_KEYS.THEME_ID) ?? DEFAULT_THEME)

  return {
    getThemeClass(themeId: string): string {
      return themeClass(themeId)
    },
    applyTheme(themeId: string): void {
      currentThemeId = normalizeThemeId(themeId)
      storage.set(STORAGE_KEYS.THEME_ID, currentThemeId)
      if (kind === 'web') {
        const doc = (globalThis as unknown as { document?: Document }).document
        doc?.documentElement?.setAttribute?.('data-theme', currentThemeId)
      }
      // 小程序：什么都不做，由页面根 view 的 :class 承载
    },
    getCurrentThemeId(): string {
      return currentThemeId
    },
  }
}
