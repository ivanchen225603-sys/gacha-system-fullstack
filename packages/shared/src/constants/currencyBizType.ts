/**
 * 货币流水的业务类型 → 中文文案（01 §3.3：`bizTypeName` 由服务端翻译，前端也保留一份兜底）。
 */
export const CURRENCY_BIZ_TYPE = {
  draw: '抽卡消耗',
  convert: '重复转化',
  task: '任务奖励',
  shop: '商店兑换',
  compensation: '补偿发放',
  gift: '运营赠送',
  free: '免费次数',
} as const

export type CurrencyBizType = keyof typeof CURRENCY_BIZ_TYPE

export function bizTypeName(bizType: string): string {
  return (CURRENCY_BIZ_TYPE as Record<string, string>)[bizType] ?? '其他变动'
}
