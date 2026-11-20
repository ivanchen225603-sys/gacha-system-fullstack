/**
 * 概率格式化：0.006 → "0.600%"（固定三位小数，避免数值抖动，01 §4.5）。
 * 公示页要求"前端零计算"，这里的格式化只负责**显示**，不参与任何概率推导。
 */

export function formatRate(rate: number, digits = 3): string {
  if (!Number.isFinite(rate)) return '-'
  return `${(rate * 100).toFixed(digits)}%`
}

/** 已带百分号的字符串（服务端可能直接下发 "1.600%"），统一收敛为三位小数 */
export function normalizeRateText(text: string): string {
  const matched = /^([\d.]+)\s*%$/.exec(text.trim())
  if (!matched) return text
  return `${Number(matched[1]).toFixed(3)}%`
}

/** 万分比 → 百分比文案（配置层口径 10000 = 100%） */
export function formatBp(bp: number): string {
  return `${(bp / 100).toFixed(3)}%`
}
