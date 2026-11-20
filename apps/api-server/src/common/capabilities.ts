/**
 * 支付能力探测（01 §6.5.1 的唯一实现）。
 *
 * 矩阵本身在 `@aichar/shared/domain` 的 `resolvePayCapabilities`，这里只负责
 * "从请求头读出当前端是哪一端"。三端上报方式统一为两个头：
 *   `X-Platform: h5 | mp-weixin | app`
 *   `X-Os: ios | android | other`
 *
 * 为什么由服务端判定而不是让前端传"能不能用钻石"：能力位一旦可被客户端伪造，
 * iOS 小程序的合规红线就形同虚设。服务端必须自己算，并对超能力的请求回 30011。
 */
import type { Request } from 'express'
import { resolvePayCapabilities, type OsKind, type PayCapabilities, type PlatformKind } from '@aichar/shared/domain'

const PLATFORMS: PlatformKind[] = ['h5', 'mp-weixin', 'app']
const OSES: OsKind[] = ['ios', 'android', 'other']

function pick<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  const value = String(raw ?? '').toLowerCase()
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

/** 未知平台按 `h5` 处理（等价全能力），未知系统按 `other` */
export function capabilitiesFromHeaders(
  headers: Record<string, string | string[] | undefined>,
): PayCapabilities {
  const read = (name: string): string | undefined => {
    const raw = headers[name]
    return Array.isArray(raw) ? raw[0] : raw
  }
  const platform = pick(read('x-platform'), PLATFORMS, 'h5')
  const os = pick(read('x-os'), OSES, 'other')
  return resolvePayCapabilities(platform, os)
}

/** 从 express Request 读取（内部转调上者，保证只有一处判定逻辑） */
export function capabilitiesOf(request: Request): PayCapabilities {
  return capabilitiesFromHeaders({
    'x-platform': request.header('x-platform'),
    'x-os': request.header('x-os'),
  })
}
