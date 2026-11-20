/**
 * 保底触发类型的展示文案（抽卡域内共用）。
 *
 * 为什么单独一个文件：演出舞台（RevealStage）和结果总览（result）都要给"这张卡吃了哪种保底"
 * 打标，文案必须是同一份，否则同一张卡在两个位置会出现"硬保底 / 大保底"两种说法。
 *
 * 说明：`@aichar/shared/types` 里有 `PITY_TYPE` 数值口径与 `TEN_PULL` 的历史命名说明，
 * 但没有中文标签表；这里只做"数值 → 展示文案"的映射，不含任何判定逻辑
 * （是否触发保底由服务端 `isPityTriggered` 决定，前端不算）。
 */
import { PITY_TYPE } from '@aichar/shared/types'

const PITY_TRIGGER_LABEL: Record<number, string> = {
  [PITY_TYPE.SOFT]: '软保底',
  [PITY_TYPE.HARD]: '硬保底',
  [PITY_TYPE.UP_GUARANTEE]: 'UP 大保底',
  /** 值 4 在 DB 里叫 TEN_PULL，语义是"每 N 抽必出 ≥SR（跨抽口径）" */
  [PITY_TYPE.TEN_PULL]: '间隔保底',
}

/** 保底触发文案；`0`（未触发）或未知值返回空串，调用方据此决定是否渲染徽标 */
export function pityTriggerLabel(pityType: number): string {
  return PITY_TRIGGER_LABEL[pityType] ?? ''
}
