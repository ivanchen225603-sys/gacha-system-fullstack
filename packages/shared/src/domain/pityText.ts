/**
 * 保底进度文案（三端一致，01 §4.4）。
 * 注意：文案里的"还差 N 抽"必须来自服务端算好的 `hardAt - sinceLastSsr`，不在前端反推概率。
 */
import { isSoftActive, upReady, computeLeftToHard } from './pity.js'
import type { PityRule, PityState } from './types.js'

/** 主标题："保底进度 · 已垫 N 抽" */
export function pityTitle(pity: PityState): string {
  return `保底进度 · 已垫 ${pity.sinceLastSsr} 抽`
}

/** 右侧："距 5 星硬保底 N 抽" */
export function pityLeftText(pity: PityState, rule: PityRule): string {
  const left = computeLeftToHard(pity, rule)
  if (left <= 0) return '下一抽必出 5 星'
  return `距 5 星硬保底 ${left} 抽`
}

/** 徽标："下次 5 星必为 UP" */
export function pityUpBadge(pity: PityState, rule: PityRule): string | null {
  if (!upReady(pity, rule)) return null
  return '下次 5 星必为 UP'
}

/** 软保底提示 */
export function pitySoftHint(pity: PityState, rule: PityRule): string | null {
  if (!isSoftActive(pity, rule)) return null
  return '已进入概率提升区间（综合概率见公示）'
}

/** 新手池之类的总次数提示 */
export function pityLimitText(pity: PityState): string | null {
  if (!pity.totalLimit) return null
  return `已抽 ${pity.usedCount}/${pity.totalLimit}`
}

/** 进度条百分比（0~100，宽度用百分比而非定宽，三端一致） */
export function pityPercent(pity: PityState, rule: PityRule): number {
  const ratio = pity.sinceLastSsr / rule.hardAt
  return Math.max(0, Math.min(100, Math.round(ratio * 100)))
}

/** 关闭态文案（新手池 50 抽用尽） */
export function pityClosedText(pity: PityState): string | null {
  if (!pity.closed) return null
  return '本卡池已完成，不可再抽取'
}
