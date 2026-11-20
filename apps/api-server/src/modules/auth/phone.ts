/**
 * 登录入参 → 手机号自然键（auth.service 与 PG 工作单元共用，保证"按哪个手机号加锁"
 * 与"按哪个手机号建档"是同一套规则）。
 */
import { createHash } from 'node:crypto'

/**
 * 微信登录的确定性伪手机号：同一 `wxCode` 必得同一号码（等价于 openid → user 映射）。
 * 将来接真实微信登录时替换本函数即可。
 */
export function syntheticPhoneOf(wxCode: string): string {
  const digits = createHash('sha256').update(wxCode).digest('hex').replace(/\D/g, '')
  return `139${digits.padEnd(8, '0').slice(0, 8)}`
}

/** 尽力从登录请求体里取手机号（不校验；校验仍由 AuthService 负责并给出 10001） */
export function phoneOfLoginBody(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const input = body as { type?: unknown; phone?: unknown; wxCode?: unknown }
  if (input.type === 'wechat') {
    const wxCode = typeof input.wxCode === 'string' ? input.wxCode.trim() : ''
    return wxCode ? syntheticPhoneOf(wxCode) : null
  }
  const phone = typeof input.phone === 'string' ? input.phone.trim() : ''
  return /^1\d{10}$/.test(phone) ? phone : null
}
