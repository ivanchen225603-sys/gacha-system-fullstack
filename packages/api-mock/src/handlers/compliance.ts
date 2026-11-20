/**
 * 合规 handler：U27 状态 / U28 实名（01 §5.2.6 + §4.7）。
 * 说明：警告阈值与文案全部来自 fixtures/rules.json（服务端配置化），前端零硬编码。
 */
import {
  ComplianceStatusSchema,
  ERROR_CODE,
  RealnameRequestSchema,
  RealnameResultSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { maskIdCard, maskName } from '@aichar/shared/validate'
import { RULES } from '../fixtures/index.js'
import { getStore } from '../store.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

const COMPLIANCE_RULES = [
  {
    key: 'probability',
    title: '概率公示',
    desc: '所有随机抽取道具的概率均在「概率公示」页公开，数据由服务端下发。',
  },
  {
    key: 'consume-warn',
    title: '理性消费提示',
    desc: '连续抽取达到阈值时会提示查看近期消耗，可随时选择先休息。',
  },
  {
    key: 'minor',
    title: '未成年人保护',
    desc: '完成实名认证后按年龄段应用相应限制，未实名按最严档位处理。',
  },
  {
    key: 'records',
    title: '记录可查',
    desc: '抽卡记录与货币流水可查询，保留期不少于 180 天。',
  },
]

/** U27 防沉迷与合规状态 */
export function complianceStatus(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const data = ComplianceStatusSchema.parse({
    realnameStatus: store.profile.realnameStatus,
    realnameRequired: false,
    isMinor: store.profile.isMinor,
    dailyLimit: 0,
    todayDraws: store.session.sessionDraws,
    sessionDraws: store.session.sessionDraws,
    warnThresholds: RULES.warnThresholds,
    warnLevel: store.session.warnLevel,
    restUntil: store.session.restUntil,
    minorNotice: '未成年人限制将在完成实名后生效，入口位于「合规与防沉迷」。',
    rules: COMPLIANCE_RULES,
  })
  return ok(data, at)
}

/** U28 实名认证（身份证号只存掩码 + 哈希，不入业务库） */
export function realname(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const parsed = RealnameRequestSchema.safeParse(request.body)
  if (!parsed.success) return fail(ERROR_CODE.PARAM_INVALID, at)
  const { realName, idCardNo } = parsed.data

  // 简易年龄段判定：18 位身份证第 7~10 位为出生年
  const birthYear = Number(idCardNo.slice(6, 10))
  const age = Number.isFinite(birthYear) && birthYear > 1900 ? new Date(at).getFullYear() - birthYear : 30
  const isMinor = age < 18

  store.profile.realnameStatus = 'verified'
  store.profile.isMinor = isMinor
  store.realname = {
    maskedName: maskName(realName),
    maskedIdCard: maskIdCard(idCardNo),
    verifiedAt: at,
  }

  const data = RealnameResultSchema.parse({
    status: 'verified',
    isMinor,
    verifiedAt: at,
    maskedName: store.realname.maskedName,
    maskedIdCard: store.realname.maskedIdCard,
  })
  return ok(data, at)
}
