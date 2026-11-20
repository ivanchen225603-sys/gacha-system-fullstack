/**
 * zod → 表单校验规则派生（后台与用户端共用同一份校验口径，01 §1.8 共享边界）。
 * 规则：**只有一个真源**，页面不写正则，后台表单也从同一 schema 派生。
 */
import type { ZodTypeAny } from 'zod'

export interface ValidationOutcome<T> {
  ok: boolean
  data: T | null
  /** 第一条错误的中文文案（可直接展示在输入框下方） */
  message: string | null
  /** 出错字段路径，便于表单定位 */
  path: Array<string | number>
}

export function validateWith<T>(schema: ZodTypeAny, value: unknown): ValidationOutcome<T> {
  const result = schema.safeParse(value)
  if (result.success) {
    return { ok: true, data: result.data as T, message: null, path: [] }
  }
  const first = result.error.issues[0]
  return {
    ok: false,
    data: null,
    message: first?.message ?? '校验失败',
    path: (first?.path ?? []) as Array<string | number>,
  }
}

export interface FieldRule {
  validate(value: unknown): string | null
}

/** 给 UI 表单组件用的单字段规则 */
export function rulesFromZod(schema: ZodTypeAny): FieldRule {
  return {
    validate(value: unknown): string | null {
      const outcome = validateWith(schema, value)
      return outcome.ok ? null : outcome.message
    },
  }
}

/** 常用字段正则（手机号/验证码/身份证），只在这里出现一次 */
export const PATTERNS = {
  phone: /^1[3-9]\d{9}$/,
  smsCode: /^\d{4,6}$/,
  idCard: /^\d{17}[\dXx]$/,
} as const

export function isPhone(value: string): boolean {
  return PATTERNS.phone.test(value)
}

export function maskPhone(phone: string): string {
  if (phone.length < 7) return phone
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`
}

export function maskIdCard(idCard: string): string {
  if (idCard.length < 8) return idCard
  return `${idCard.slice(0, 4)}**********${idCard.slice(-4)}`
}

export function maskName(name: string): string {
  if (name.length <= 1) return name
  return name[0] + '*'.repeat(Math.max(1, name.length - 1))
}
