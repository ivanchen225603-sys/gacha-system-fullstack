/**
 * 合规服务：U27 防沉迷状态 / U28 实名认证（01 §5.2.6 + §4.7）。
 *
 * 两条不可让步的规则：
 *  1. **实名信息只落掩码 + 哈希**：`realnameMasked` 供用户回看，`realnameHash`
 *     供"同一证件不可绑多个账号"的去重判定；明文姓名与证件号不写任何存储（01 §5.2.6）。
 *  2. **阈值与文案由服务端下发**：`warnThresholds` 取配置（当前 50 / 100），
 *     `warnLevel` 由会话内抽数派生 —— 前端不维护任何阈值常量。
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import {
  ComplianceStatusSchema,
  ERROR_CODE,
  RealnameRequestSchema,
  RealnameResultSchema,
} from '@aichar/shared/schema'
import type { ComplianceStatus, RealnameResult } from '@aichar/shared/schema'
import { RULES } from '@aichar/game-config'
import { nowTs, todayKey } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { keyOf } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'

/** 身份证号：15 位纯数字（旧版）或 18 位数字、末位可为 X/x */
const ID_CARD_PATTERN = /^(?:\d{15}|\d{17}[\dXx])$/

/** 未成年人提示语（U27 下发，前端直接展示） */
const MINOR_NOTICE = '未成年人请在监护人指导下理性消费。'

/** 合规说明条目（顺序即展示顺序：先讲规则，再讲保护，最后讲申诉） */
const COMPLIANCE_RULES: ReadonlyArray<{ key: string; title: string; desc: string }> = [
  {
    key: 'probability',
    title: '概率公示',
    desc: '所有随机抽取的概率均在「概率公示」页公开，数据由服务端实时下发，与线上判定同源。',
  },
  {
    key: 'consume-warn',
    title: '理性消费提示',
    desc: '今日累计抽取达到 50 抽与 100 抽时会提示查看近期消耗，你可以随时选择先休息。',
  },
  {
    key: 'minor',
    title: '未成年人保护',
    desc: '完成实名认证后按年龄段应用相应限制；未成年人请在监护人指导下理性消费。',
  },
  {
    key: 'support',
    title: '客服与申诉',
    desc: '对抽卡结果或扣费有异议，可在「设置 - 联系客服」提交工单，我们将在 24 小时内答复。',
  },
]

@Injectable()
export class ComplianceService {
  /**
   * `@Inject` 是**必须**的：本仓库用 `tsx`（esbuild）直跑 TS，esbuild 不产出
   * `design:paramtypes`，靠类型推导的注入会拿到 `undefined`（运行时才炸）。
   */
  constructor(@Inject(StoreService) private readonly storeService: StoreService) {}

  private get store() {
    return this.storeService.store
  }

  /** U27 合规与防沉迷状态 */
  status(userId: string): ComplianceStatus {
    const user = this.store.users.get(userId)
    if (!user) throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号不存在')

    // 会话计数与每日计数分开：前者跨卡池累计（理性消费提醒口径），后者按池累计
    const dateKey = todayKey()
    const session = this.store.counter.get(keyOf(userId, `s:${dateKey}`))
    const sessionDraws = session?.draws ?? 0

    return ComplianceStatusSchema.parse({
      realnameStatus: user.realnameStatus,
      // 首版不强制实名：先下发入口与说明，不阻断抽卡
      realnameRequired: false,
      isMinor: user.isMinor,
      // 0 表示"未配置硬限制"，柔性约束交给 warnLevel
      dailyLimit: 0,
      todayDraws: this.todayDrawsOf(userId, dateKey),
      sessionDraws,
      warnThresholds: RULES.warnThresholds,
      warnLevel: this.warnLevelOf(sessionDraws),
      restUntil: session?.restUntil ?? null,
      minorNotice: MINOR_NOTICE,
      rules: COMPLIANCE_RULES.map((rule) => ({ ...rule })),
    })
  }

  /**
   * U28 实名认证。
   *
   * 只做"格式 + 出生日期"的本地校验，不走三方实名源（M0 无外部依赖）；
   * 同一用户重复提交视为覆盖更新（结果与 `requestId` 无关，天然幂等）。
   */
  realname(userId: string, body: unknown): RealnameResult {
    const input = parseOrThrow(RealnameRequestSchema, body)

    const user = this.store.users.get(userId)
    if (!user) throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号不存在')

    const idCardNo = input.idCardNo.trim()
    if (!ID_CARD_PATTERN.test(idCardNo)) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, '身份证号格式不正确')
    }

    const birth = birthDateOf(idCardNo)
    if (!birth) throw new AppError(ERROR_CODE.PARAM_INVALID, '身份证号中的出生日期无效')

    const verifiedAt = nowTs()
    const isMinor = ageAt(birth, verifiedAt) < 18
    const maskedName = maskNameKeepEnds(input.realName.trim())
    const maskedIdCard = maskIdCardKeepEnds(idCardNo)

    const idHash = createHash('sha256').update(idCardNo).digest('hex')
    for (const other of this.store.users.values()) {
      if (other.userId !== userId && other.realnameHash === idHash) {
        throw new AppError(ERROR_CODE.PARAM_INVALID, '该身份证号已绑定其他账号')
      }
    }

    user.realnameStatus = 'verified'
    // 两个语义字段挤在一个 DB 列里的妥协：`user.realname_masked` 只有一列，
    // 所以用 `|` 拼成 `姓名掩码|证件掩码`。两段都由本服务生成，回读无歧义。
    // 将来若拆成 `realname_name_masked` + `realname_id_masked`，只需改 `seed.ts` 与本处两处。
    user.realnameMasked = `${maskedName}|${maskedIdCard}`
    user.realnameHash = idHash
    user.isMinor = isMinor

    return RealnameResultSchema.parse({
      status: 'verified',
      isMinor,
      verifiedAt,
      maskedName,
      maskedIdCard,
    })
  }

  // ---------------------------------------------------------------------------
  // 内部实现
  // ---------------------------------------------------------------------------

  /** 今日抽数：跨卡池汇总（`daily` 按 `userId:poolId:date` 分行，需累加） */
  private todayDrawsOf(userId: string, dateKey: string): number {
    let total = 0
    for (const row of this.store.daily.values()) {
      if (row.userId !== userId) continue
      // 历史日期的行不清理，所以必须按日期过滤，否则"今天抽数"会越用越大
      if (row.date !== dateKey) continue
      total += row.draws
    }
    return total
  }

  /**
   * 会话抽数 → 提醒等级（1 = 50 抽档，2 = 100 抽档）。
   *
   * 按配置阈值升序推导，而不是写死 50/100：阈值调整后前后端一起跟着变。
   */
  private warnLevelOf(sessionDraws: number): number {
    const thresholds = [...RULES.warnThresholds].sort((a, b) => a - b)
    let level = 0
    for (let index = 0; index < thresholds.length; index += 1) {
      if (sessionDraws >= thresholds[index]!) level = index + 1
    }
    return level
  }
}

/** 姓名掩码：保留首尾（`张三丰` → `张*丰`），两个字时保留姓氏（`张三` → `张*`） */
function maskNameKeepEnds(name: string): string {
  const chars = Array.from(name)
  if (chars.length === 0) return '*'
  if (chars.length <= 2) return `${chars[0]}*`
  return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`
}

/** 证件掩码：保留前 3 位与后 4 位（`110***********1234`，共 18 位） */
function maskIdCardKeepEnds(idCardNo: string): string {
  if (idCardNo.length <= 7) return '*'.repeat(idCardNo.length)
  return `${idCardNo.slice(0, 3)}${'*'.repeat(idCardNo.length - 7)}${idCardNo.slice(-4)}`
}

/**
 * 从身份证号解析出生日期。
 *
 * 18 位取第 7~14 位 `YYYYMMDD`；15 位取第 7~12 位 `YYMMDD`（旧证一律 19xx 年）。
 * 解析后用 `Date` 回读校验，拦掉 `20240230` 这类"格式合法但日期不存在"的号码。
 */
function birthDateOf(idCardNo: string): { year: number; month: number; day: number } | null {
  const segment = idCardNo.length === 15 ? idCardNo.slice(6, 12) : idCardNo.slice(6, 14)

  let year: number
  let month: number
  let day: number
  if (segment.length === 6) {
    year = 1900 + Number(segment.slice(0, 2))
    month = Number(segment.slice(2, 4))
    day = Number(segment.slice(4, 6))
  } else {
    year = Number(segment.slice(0, 4))
    month = Number(segment.slice(4, 6))
    day = Number(segment.slice(6, 8))
  }

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null

  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return { year, month, day }
}

/** 足岁年龄：未过生日要减 1，避免"生日当天刚好 18 岁"被判成未成年 */
function ageAt(birth: { year: number; month: number; day: number }, at: number): number {
  const now = new Date(at)
  const month = now.getMonth() + 1
  const day = now.getDate()
  let age = now.getFullYear() - birth.year
  if (month < birth.month || (month === birth.month && day < birth.day)) age -= 1
  return age
}
