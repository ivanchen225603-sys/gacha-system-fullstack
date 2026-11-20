/**
 * 统一响应包络（01 §5.1）+ 游标分页 + 时间辅助。
 *
 * 所有 controller 直接 `return data`，由 `ResponseInterceptor` 包成
 * `{code,message,data,traceId,serverTime}`；需要自定义错误时抛 `AppError`。
 */
import { ERROR_CODE, ERROR_MESSAGE } from '@aichar/shared/schema'
import type { ApiResponse, CursorPage } from '@aichar/shared/schema'
import { APP_CONFIG } from '../config.js'

export function nowTs(): number {
  return Date.now()
}

export function ok<T>(data: T, traceId = 'server'): ApiResponse<T> {
  return {
    code: ERROR_CODE.OK,
    message: ERROR_MESSAGE[ERROR_CODE.OK] ?? 'ok',
    data,
    traceId,
    serverTime: nowTs(),
  }
}

export function fail(
  code: number,
  traceId = 'server',
  message?: string,
  detail?: unknown,
): ApiResponse<unknown> {
  return {
    code,
    message: message ?? (ERROR_MESSAGE as Record<number, string>)[code] ?? '请求失败',
    data: detail === undefined ? null : { detail },
    traceId,
    serverTime: nowTs(),
  }
}

/**
 * 游标分页（01 §5.1：记录/流水/图鉴一律游标，避免深翻页变慢）。
 *
 * 游标格式刻意保持**不透明**：`base64(序号)`。客户端只回传，不解析；
 * 内部换成 offset 时也不需要改契约。
 */
export function encodeCursor(offset: number): string {
  return Buffer.from(`o:${offset}`, 'utf8').toString('base64url')
}

export function decodeCursor(cursor: string | undefined | null): number {
  if (!cursor) return 0
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8')
    const matched = /^o:(\d+)$/.exec(raw)
    return matched ? Number(matched[1]) : 0
  } catch {
    return 0
  }
}

/** 内存/DB 通用分页切片：返回游标分页契约 */
export function paginate<T>(rows: T[], cursor?: string | null, size = 20): CursorPage<T> {
  const offset = decodeCursor(cursor)
  // Callers normalize external query values once with pageSize().
  const slice = rows.slice(offset, offset + size)
  const nextOffset = offset + slice.length
  const hasMore = nextOffset < rows.length
  return {
    list: slice,
    nextCursor: hasMore ? encodeCursor(nextOffset) : null,
    hasMore,
  }
}

/** 服务端"今天"的日期串（按配置时区切日，任务每日重置用） */
export function todayKey(at = nowTs()): string {
  const shifted = new Date(at + APP_CONFIG.timezoneOffsetHours * 3600_000)
  return shifted.toISOString().slice(0, 10)
}

/** 下一个自然日 0 点（配置时区）的时间戳 */
export function nextMidnight(at = nowTs()): number {
  const offset = APP_CONFIG.timezoneOffsetHours * 3600_000
  const shifted = at + offset
  const dayStart = Math.floor(shifted / 86_400_000) * 86_400_000
  return dayStart + 86_400_000 - offset
}
