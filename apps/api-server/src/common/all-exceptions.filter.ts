/**
 * 全局异常过滤器（01 §5.1）。
 *
 * 三类异常都要收敛成统一包络，**不能漏出框架默认的 500 页面**：
 *  1. `AppError`：业务错误，`code` 原样返回，HTTP 状态按错误域决定（多为 200）；
 *  2. `ZodError`：入参/出参契约不符 → 10001，并带 issues 详情（仅非生产返回）；
 *  3. 其他未知异常 → 50001，打全栈日志（否则线上只能看到"服务器开小差"）。
 */
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common'
import type { Response } from 'express'
import { ZodError } from 'zod'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError, httpStatusOf } from './errors.js'
import { fail } from './envelope.js'
import type { TracedRequest } from './trace.middleware.js'

@Catch()
@Injectable()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception')

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const request = ctx.getRequest<TracedRequest>()
    const response = ctx.getResponse<Response>()
    const traceId = request.traceId ?? 'server'

    if (exception instanceof AppError) {
      response.status(httpStatusOf(exception.code)).json(fail(exception.code, traceId, exception.message))
      return
    }

    if (exception instanceof ZodError) {
      const detail = exception.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      this.logger.warn(`入参契约校验失败 ${traceId}: ${detail.join(' | ')}`)
      response
        .status(200)
        .json(fail(ERROR_CODE.PARAM_INVALID, traceId, '参数校验失败', detail))
      return
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const code =
        status === 401
          ? ERROR_CODE.UNAUTHORIZED
          : status === 403
            ? ERROR_CODE.NO_PERMISSION
            : status === 429
              ? ERROR_CODE.TOO_FREQUENT
              : ERROR_CODE.INTERNAL
      response.status(status).json(fail(code, traceId, exception.message))
      return
    }

    const message = exception instanceof Error ? exception.message : String(exception)
    this.logger.error(`未捕获异常 ${traceId}: ${message}`, exception instanceof Error ? exception.stack : undefined)
    response.status(500).json(fail(ERROR_CODE.INTERNAL, traceId, '服务内部错误'))
  }
}
