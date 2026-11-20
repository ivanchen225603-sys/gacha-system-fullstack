/**
 * 支付方式选择（01 §4.6 / §6.5.1）。
 *
 * 固定优先级：**免费 > 抽卡券 > 钻石**。不允许跨币种混合扣减
 * （`times=10` 且券只有 6 张时，不做"6 券 + 4 钻"，直接判定券不足）。
 *
 * 三端差异只通过 `capabilities` 进入：iOS 小程序 `{free:true,ticket:true,diamond:false}`。
 * 组件按 `capabilities` **不渲染**钻石按钮（v-if），服务端还会再拦一次（30011）。
 */
import { ERROR_CODE } from '../schema/common.js'
import { PAY_TYPE, type PayType } from '../types/enums.js'

export interface PayCapabilities {
  free: boolean
  ticket: boolean
  diamond: boolean
}

export interface WalletBalances {
  /** 今日剩余免费单抽次数（0/1） */
  freeToday: number
  ticket: number
  diamond: number
}

export type PaySelection =
  | { ok: true; payType: PayType; costAmount: number }
  | { ok: false; code: number; reason: string }

export interface PayOption {
  payType: PayType
  label: string
  /** 本次会扣除的数量（免费为 0） */
  costAmount: number
  available: boolean
  /** 不可用原因（直接展示给用户） */
  reason: string | null
}

/**
 * 服务端口径的"这笔请求能用哪种资源支付"。
 *
 * 默认优先级：免费 > 抽卡券 > 钻石（不混扣）。
 * 若客户端传入 `expectPayType` 且该方式在当前端能力 + 余额下可用，则**尊重用户选择**
 * （例如身上有券，仍可主动选钻石十连）。不可用时返回对应错误，而不是悄悄改成另一种支付。
 */
export function pickPayMethod(input: {
  balances: WalletBalances
  times: 1 | 10
  costSingle: number
  capabilities: PayCapabilities
  expectPayType?: PayType
}): PaySelection {
  const { balances, times, costSingle, capabilities, expectPayType } = input
  const diamondCost = times * costSingle

  const tryFree = (): PaySelection | null => {
    if (times === 1 && capabilities.free && balances.freeToday > 0) {
      return { ok: true, payType: PAY_TYPE.FREE, costAmount: 0 }
    }
    return null
  }
  const tryTicket = (): PaySelection | null => {
    if (capabilities.ticket && balances.ticket >= times) {
      return { ok: true, payType: PAY_TYPE.TICKET, costAmount: times }
    }
    return null
  }
  const tryDiamond = (): PaySelection | null => {
    if (!capabilities.diamond) return null
    if (balances.diamond >= diamondCost) {
      return { ok: true, payType: PAY_TYPE.DIAMOND, costAmount: diamondCost }
    }
    return null
  }

  if (expectPayType === PAY_TYPE.FREE) {
    const ok = tryFree()
    if (ok) return ok
    return {
      ok: false,
      code: ERROR_CODE.PARAM_INVALID,
      reason: times > 1 ? '免费次数仅限单抽' : '今日免费次数已用完',
    }
  }
  if (expectPayType === PAY_TYPE.TICKET) {
    const ok = tryTicket()
    if (ok) return ok
    if (!capabilities.ticket) {
      return { ok: false, code: ERROR_CODE.PAY_NOT_SUPPORTED, reason: '当前端不支持该支付方式' }
    }
    return { ok: false, code: ERROR_CODE.TICKET_NOT_ENOUGH, reason: '抽卡券不足' }
  }
  if (expectPayType === PAY_TYPE.DIAMOND) {
    const ok = tryDiamond()
    if (ok) return ok
    if (!capabilities.diamond) {
      return { ok: false, code: ERROR_CODE.PAY_NOT_SUPPORTED, reason: '当前端不支持钻石支付，请使用免费次数或抽卡券' }
    }
    return { ok: false, code: ERROR_CODE.DIAMOND_NOT_ENOUGH, reason: '钻石不足' }
  }

  // 未指定时按默认优先级
  return tryFree() ?? tryTicket() ?? tryDiamond() ?? (
    !capabilities.diamond && balances.diamond >= diamondCost
      ? { ok: false, code: ERROR_CODE.PAY_NOT_SUPPORTED, reason: '当前端不支持钻石支付，请使用免费次数或抽卡券' }
      : capabilities.ticket && balances.ticket < times
        ? { ok: false, code: ERROR_CODE.TICKET_NOT_ENOUGH, reason: '抽卡券不足' }
        : { ok: false, code: ERROR_CODE.DIAMOND_NOT_ENOUGH, reason: '钻石不足' }
  )
}

/**
 * UI 用的支付选项清单：只返回能力允许的项（能力为 false 的**不出现**在数组里，
 * 这样弹窗可以直接 `v-for`，天然满足"不渲染 = DOM 里不存在"）。
 */
export function availablePayOptions(input: {
  balances: WalletBalances
  times: 1 | 10
  costSingle: number
  capabilities: PayCapabilities
}): PayOption[] {
  const { balances, times, costSingle, capabilities } = input
  const options: PayOption[] = []
  const diamondCost = times * costSingle

  if (capabilities.free) {
    const usable = times === 1 && balances.freeToday > 0
    options.push({
      payType: PAY_TYPE.FREE,
      label: '免费次数',
      costAmount: 0,
      available: usable,
      reason: usable ? null : times > 1 ? '免费次数仅限单抽' : '今日免费次数已用完',
    })
  }
  if (capabilities.ticket) {
    options.push({
      payType: PAY_TYPE.TICKET,
      label: `抽卡券 ×${times}`,
      costAmount: times,
      available: balances.ticket >= times,
      reason: balances.ticket >= times ? null : '抽卡券不足',
    })
  }
  if (capabilities.diamond) {
    options.push({
      payType: PAY_TYPE.DIAMOND,
      label: `钻石 ×${diamondCost}`,
      costAmount: diamondCost,
      available: balances.diamond >= diamondCost,
      reason: balances.diamond >= diamondCost ? null : '钻石不足',
    })
  }
  return options
}

/** 默认选中项 = free > ticket > diamond 中第一个可用项 */
export function defaultPayOption(options: readonly PayOption[]): PayOption | null {
  return options.find((option) => option.available) ?? options[0] ?? null
}

export type PlatformKind = 'h5' | 'mp-weixin' | 'app'
export type OsKind = 'ios' | 'android' | 'other'

/**
 * 支付能力矩阵的唯一实现（01 §6.5.1）。
 * `platform/adapters/pay.ts` 只负责"探测当前端"，矩阵本身在这里，mock 与服务端复用同一份。
 */
export function resolvePayCapabilities(platform: PlatformKind, os: OsKind): PayCapabilities {
  if (platform === 'mp-weixin' && os === 'ios') {
    // 微信平台规则：iOS 端小程序禁止虚拟支付，也不得引导外部支付
    return { free: true, ticket: true, diamond: false }
  }
  return { free: true, ticket: true, diamond: true }
}
