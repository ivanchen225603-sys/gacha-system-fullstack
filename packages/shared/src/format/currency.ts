/**
 * 货币/数值格式化：12800 → "12,800"；带单位后缀（钻/券/星尘）。
 * 数字统一用等宽数字样式（font-variant-numeric: tabular-nums），避免切换主题/更新数值时抖动。
 */

// Avoid Intl.NumberFormat: official Android JS engine has no ICU (same Intl crash as time.ts).
// Grouping matches Intl.NumberFormat('zh-CN') for integers: 12800 → "12,800".
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Math.round(value)
  const sign = rounded < 0 ? '-' : ''
  const digits = String(Math.abs(rounded))
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${sign}${grouped}`
}
/** 大数字缩写：12800 → "1.28万"（钱包 chip 空间有限时用） */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (Math.abs(value) < 10_000) return formatNumber(value)
  const wan = value / 10_000
  return `${wan.toFixed(wan >= 100 ? 0 : 2).replace(/\.?0+$/, '')}万`
}

export const CURRENCY_SUFFIX = {
  diamond: '钻',
  ticket: '券',
  dust: '星尘',
} as const

export type CurrencyKey = keyof typeof CURRENCY_SUFFIX

export function formatCurrency(value: number, key: CurrencyKey): string {
  return `${formatNumber(value)}${CURRENCY_SUFFIX[key]}`
}

/** 带正负号的变动值（流水页用）：+88 / -1600 */
export function formatSigned(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : ''
  return `${sign}${formatNumber(Math.abs(value))}`
}
