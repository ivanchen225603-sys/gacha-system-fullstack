/**
 * 主题常量（7 套，默认 goldcloth —— 与原型 store.js 的 settings.theme 一致，
 * 注意 themes.css 里的默认是 star，以 store.js 为准，01 §4.3）。
 */
export const THEME_IDS = ['goldcloth', 'star', 'sakura', 'cyber', 'ink', 'fresh', 'ocean'] as const

export type ThemeId = (typeof THEME_IDS)[number]

export const DEFAULT_THEME: ThemeId = 'goldcloth'

export const THEME_LABEL: Record<ThemeId, string> = {
  goldcloth: '黄金圣衣',
  star: '星穹暗夜',
  sakura: '樱花粉',
  cyber: '赛博霓虹',
  ink: '古风水墨',
  fresh: '清新浅色',
  ocean: '海洋蓝',
}

/** 根 view 上的类名（三端统一：小程序没有 document，只能走 class） */
export function themeClass(themeId: string): string {
  return `theme-${normalizeThemeId(themeId)}`
}

/** 非法/缺失主题一律回落默认值，避免"没有变量"导致的整页透明 */
export function normalizeThemeId(themeId: string | null | undefined): ThemeId {
  if (!themeId) return DEFAULT_THEME
  return (THEME_IDS as readonly string[]).includes(themeId) ? (themeId as ThemeId) : DEFAULT_THEME
}

export function isThemeId(value: string): value is ThemeId {
  return (THEME_IDS as readonly string[]).includes(value)
}
