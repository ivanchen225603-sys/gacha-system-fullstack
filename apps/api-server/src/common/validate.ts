/**
 * zod 校验桥（controller 入参 → 领域对象）。
 *
 * 为什么不用 Nest 的 `ValidationPipe`：本项目的契约真源是 zod（`@aichar/shared/schema`），
 * 全仓只有一套 schema；再引入 class-validator 会变成两套定义、两处维护，
 * 而三端一致性正是靠"单一契约真源"守住的（02 §2.1）。
 */
import { z } from 'zod'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError } from './errors.js'

/** 校验失败 → 10001 + 逐条 issue（`detail` 只进日志与测试环境的响应） */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {})
  if (result.success) return result.data
  throw new AppError(
    ERROR_CODE.PARAM_INVALID,
    undefined,
    result.error.issues.map((issue) => ({
      path: issue.path.join('.') || '(root)',
      message: issue.message,
    })),
  )
}

/** 路径参数/查询参数都是字符串，这里统一转数字并给出可读错误 */
export function toInt(raw: unknown, field: string, fallback?: number): number {
  if (raw === undefined || raw === null || raw === '') {
    if (fallback !== undefined) return fallback
    throw new AppError(ERROR_CODE.PARAM_INVALID, `${field} 不能为空`)
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) {
    throw new AppError(ERROR_CODE.PARAM_INVALID, `${field} 必须是数字`)
  }
  return Math.trunc(parsed)
}

/** 查询参数的可选数值（非法值视为未传，避免列表页因脏参数直接报错） */
export function optInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

/** 查询参数的分页大小（默认 20，夹在 1..100） */
export function pageSize(raw: unknown, fallback = 20): number {
  const parsed = optInt(raw)
  if (parsed === null) return fallback
  return Math.min(Math.max(parsed, 1), 100)
}
