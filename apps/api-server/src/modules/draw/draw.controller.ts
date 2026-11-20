/**
 * 抽卡接口（U06 / U07 / U08）。
 *
 * 唯一需要特殊处理的是 U06：它有两个"成功"形态 ——
 *   - 正常结算：`code=0`，`data` 是 `DrawExecuteResult`；
 *   - 弱网/异步：`code=30015`，`data` 是 `DrawRequestStatus`（state=PENDING）。
 * 后者不能靠"返回裸对象"表达（拦截器会包成 code=0），所以这里显式构造包络并
 * 让拦截器原样透传（它认 `code` + `traceId` 两个字段）。
 */
import { Body, Controller, Get, Headers, Inject, Param, Post, Req } from '@nestjs/common'
import { ERROR_CODE, ERROR_MESSAGE } from '@aichar/shared/schema'
import type { DrawExecuteResult, DrawRequestStatus } from '@aichar/shared/schema'
import { CurrentUser } from '../../common/auth.guard.js'
import { capabilitiesFromHeaders } from '../../common/capabilities.js'
import { nowTs } from '../../common/envelope.js'
import type { TracedRequest } from '../../common/trace.middleware.js'
import { DrawService } from './draw.service.js'

/** 判断 U06 的返回是"异步受理"而不是"结算结果" */
function isPending(value: DrawExecuteResult | DrawRequestStatus): value is DrawRequestStatus {
  return (value as DrawRequestStatus).state === 'PENDING'
}

@Controller('api/v1/draw')
export class DrawController {
  constructor(@Inject(DrawService) private readonly drawService: DrawService) {}

  /** U06 抽卡执行 */
  @Post('execute')
  async execute(
    @CurrentUser({ required: true }) userId: string,
    @Body() body: unknown,
    @Headers() headers: Record<string, string>,
    @Req() request: TracedRequest,
  ) {
    const result = await this.drawService.execute(
      userId,
      body,
      capabilitiesFromHeaders(headers as Record<string, string | undefined>),
    )

    if (isPending(result)) {
      // 30015 是"已受理、结果待确认"，不是失败：HTTP 仍 200，data 里带轮询参数
      return {
        code: ERROR_CODE.DRAW_PENDING,
        message: ERROR_MESSAGE[ERROR_CODE.DRAW_PENDING] ?? '抽卡结果确认中',
        data: result,
        traceId: request.traceId ?? 'server',
        serverTime: nowTs(),
      }
    }
    return result
  }

  /** U07 批次详情（结果页回查 / 记录详情跳转） */
  @Get('batches/:batchId')
  batch(@CurrentUser({ required: true }) userId: string, @Param('batchId') batchId: string) {
    return this.drawService.batchOf(userId, batchId)
  }

  /** U08 弱网回查（只读幂等键，绝不触发新抽卡） */
  @Get('requests/:requestId')
  requestStatus(
    @CurrentUser({ required: true }) userId: string,
    @Param('requestId') requestId: string,
  ) {
    return this.drawService.requestStatus(userId, requestId)
  }
}
