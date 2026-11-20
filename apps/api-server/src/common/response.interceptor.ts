/**
 * 响应包装拦截器：controller 只管 `return data`，包装成统一包络。
 *
 * 为什么要拦截而不是每个 controller 手写 `ok(...)`：
 *   - 少一处手写就少一处漏包（漏包会让前端 `response.data` 直接拿到裸对象）；
 *   - traceId / serverTime 由框架统一注入，controller 不该关心。
 *
 * 已经成形的包络（带 `code` 与 `traceId` 的对象）原样透传，避免二次包装。
 *
 * ★ 状态码统一为 200（含 POST/PUT）。
 *   Nest 默认给 POST 回 201、PUT 回 200，但本项目的契约是"HTTP 只表达传输层结果，
 *   业务结果一律看 body 里的 `code`"（01 §5.1：业务错误也是 200）。如果 POST 回 201、
 *   失败回 200，前端就会被迫写 `if (status === 201 || code === 0)` 这种双重判断，
 *   而三端封装层（H5/小程序/App）对非 2xx 的处理完全不同 —— 这是三端一致性的坑。
 *   所以在这里一次性压平成 200，而不是让每个 `@Post` 去加 `@HttpCode(200)`。
 *   真正的异常状态码（401/403/429/500）走 `AllExceptionsFilter`，不经过这里。
 */
import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common'
import type { Response } from 'express'
import type { Observable } from 'rxjs'
import { map } from 'rxjs/operators'
import type { ApiResponse } from '@aichar/shared/schema'
import { nowTs } from './envelope.js'
import type { TracedRequest } from './trace.middleware.js'

function isEnvelope(value: unknown): value is ApiResponse<unknown> {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.code === 'number' && typeof candidate.traceId === 'string'
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp()
    const request = http.getRequest<TracedRequest>()
    const response = http.getResponse<Response>()
    const traceId = request.traceId ?? 'server'

    return next.handle().pipe(
      map((payload) => {
        // 唯一一处状态码口径：成功一律 200（见文件头注释）
        response.status(200)
        if (isEnvelope(payload)) return payload
        return {
          code: 0,
          message: 'ok',
          data: payload ?? null,
          traceId,
          serverTime: nowTs(),
        }
      }),
    )
  }
}
