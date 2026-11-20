/**
 * 业务异常（01 §5.1）。
 *
 * 约定：
 *  - 业务错误一律 HTTP 200 + `code != 0`，只有鉴权失败 401、权限不足 403、限流 429；
 *  - `message` 是可直接展示给用户的中文文案，默认取 `ERROR_MESSAGE[code]`；
 *  - `detail` 只进日志/测试环境响应，不进生产响应体。
 */
import { ERROR_CODE, ERROR_MESSAGE } from '@aichar/shared/schema'
import type { ErrorCodeValue } from '@aichar/shared/schema'

export class AppError extends Error {
  readonly code: ErrorCodeValue
  readonly detail?: unknown

  constructor(code: ErrorCodeValue, message?: string, detail?: unknown) {
    super(message ?? ERROR_MESSAGE[code] ?? '请求失败')
    this.name = 'AppError'
    this.code = code
    this.detail = detail
  }
}

export function badRequest(message?: string, detail?: unknown): AppError {
  return new AppError(ERROR_CODE.PARAM_INVALID, message, detail)
}

export function notFound(message?: string): AppError {
  return new AppError(ERROR_CODE.NOT_FOUND, message)
}

export function unauthorized(message?: string): AppError {
  return new AppError(ERROR_CODE.UNAUTHORIZED, message)
}

export function forbidden(message?: string): AppError {
  return new AppError(ERROR_CODE.NO_PERMISSION, message)
}

export function tooFrequent(message?: string): AppError {
  return new AppError(ERROR_CODE.TOO_FREQUENT, message)
}

/** 业务错误 → HTTP 状态码（其余一律 200，避免网关/小程序对非 2xx 的处理差异） */
export function httpStatusOf(code: number): number {
  if (code === ERROR_CODE.UNAUTHORIZED || code === ERROR_CODE.TOKEN_EXPIRED) return 401
  if (code === ERROR_CODE.NO_PERMISSION) return 403
  if (code === ERROR_CODE.TOO_FREQUENT) return 429
  return 200
}
