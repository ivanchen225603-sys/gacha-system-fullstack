/**
 * 通用契约：统一响应结构 / 游标分页 / 错误码（01 §5.1）。
 * 所有 DTO 由 zod schema 的 `z.infer` 导出，**不手写 interface**（02 §1.3）。
 */
import { z } from 'zod'

/** 主键：服务端为 BIGINT/雪花，JSON 传输一律字符串（避免 JS 精度丢失） */
export const zId = z.string().min(1)

/** 时间：默认毫秒时间戳（01 §5.1：小程序兼容性更好） */
export const zTs = z.number().int().nonnegative()

/** 概率：0~1 的小数 */
export const zRate = z.number().min(0).max(1)

/** 万分比整数（配置层口径，10000 = 100%） */
export const zBp = z.number().int().min(0).max(10000)

export const zNullableTs = zTs.nullable()

/** 统一响应包（业务错误也返回 HTTP 200 + code != 0） */
export const ApiResponseSchema = z.object({
  code: z.number().int(),
  message: z.string(),
  data: z.unknown(),
  traceId: z.string(),
  serverTime: zTs,
})

export type ApiResponseShape = z.infer<typeof ApiResponseSchema>

/** 泛型响应包：`ApiResponse<T>` 只是把 data 换成具体类型 */
export type ApiResponse<T> = Omit<ApiResponseShape, 'data'> & { data: T }

/** 游标分页（记录/流水/图鉴都用它，offset 分页会深翻页变慢） */
export const cursorPage = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    list: z.array(item),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })

export type CursorPage<T> = { list: T[]; nextCursor: string | null; hasMore: boolean }

/** 错误码（与 01 §5.1 表一一对应，前端只认 code，不认文案） */
export const ERROR_CODE = {
  OK: 0,
  PARAM_INVALID: 10001,
  TOO_FREQUENT: 10002,
  NOT_FOUND: 10003,
  UNAUTHORIZED: 20001,
  TOKEN_EXPIRED: 20002,
  ACCOUNT_BANNED: 20003,
  REALNAME_REQUIRED: 20004,
  POOL_NOT_OPEN: 30001,
  POOL_OFFLINE: 30002,
  DIAMOND_NOT_ENOUGH: 30003,
  TICKET_NOT_ENOUGH: 30004,
  DAILY_LIMIT: 30005,
  DUPLICATE_REQUEST: 30006,
  LIMITED_SOLD_OUT: 30007,
  DRAW_BUSY: 30008,
  CARD_COUNT_NOT_ENOUGH: 30009,
  POOL_TOTAL_LIMIT: 30010,
  PAY_NOT_SUPPORTED: 30011,
  TASK_NOT_COMPLETED: 30012,
  DUST_NOT_ENOUGH: 30013,
  SHOP_ITEM_UNAVAILABLE: 30014,
  DRAW_PENDING: 30015,
  NO_PERMISSION: 40001,
  CONFIG_INVALID: 40002,
  GRAY_IN_PROGRESS: 40003,
  RULE_IMMUTABLE: 40004,
  RATE_SIMULATION_MISMATCH: 40005,
  INTERNAL: 50001,
  DEPENDENCY_DOWN: 50002,
  DEGRADED: 50003,
} as const

export type ErrorCodeValue = (typeof ERROR_CODE)[keyof typeof ERROR_CODE]

/** 错误码 → 可直接展示的中文文案（服务端下发，前端不维护映射表） */
export const ERROR_MESSAGE: Record<number, string> = {
  [ERROR_CODE.OK]: 'ok',
  [ERROR_CODE.PARAM_INVALID]: '参数校验失败',
  [ERROR_CODE.TOO_FREQUENT]: '请求过于频繁，请稍后再试',
  [ERROR_CODE.NOT_FOUND]: '资源不存在',
  [ERROR_CODE.UNAUTHORIZED]: '未登录',
  [ERROR_CODE.TOKEN_EXPIRED]: '登录已过期，请重新登录',
  [ERROR_CODE.ACCOUNT_BANNED]: '账号被封禁',
  [ERROR_CODE.REALNAME_REQUIRED]: '请先完成实名认证',
  [ERROR_CODE.POOL_NOT_OPEN]: '卡池未开放',
  [ERROR_CODE.POOL_OFFLINE]: '卡池已下线',
  [ERROR_CODE.DIAMOND_NOT_ENOUGH]: '钻石不足',
  [ERROR_CODE.TICKET_NOT_ENOUGH]: '抽卡券不足',
  [ERROR_CODE.DAILY_LIMIT]: '超出每日上限',
  [ERROR_CODE.DUPLICATE_REQUEST]: '重复请求，处理中',
  [ERROR_CODE.LIMITED_SOLD_OUT]: '限量卡已售罄',
  [ERROR_CODE.DRAW_BUSY]: '抽卡服务繁忙，请稍后再试',
  [ERROR_CODE.CARD_COUNT_NOT_ENOUGH]: '卡牌数量不足，无法转化',
  [ERROR_CODE.POOL_TOTAL_LIMIT]: '已超出卡池总次数上限',
  [ERROR_CODE.PAY_NOT_SUPPORTED]: '当前端不支持该支付方式',
  [ERROR_CODE.TASK_NOT_COMPLETED]: '任务条件未达成',
  [ERROR_CODE.DUST_NOT_ENOUGH]: '星尘不足',
  [ERROR_CODE.SHOP_ITEM_UNAVAILABLE]: '商品已售罄或未开放',
  [ERROR_CODE.DRAW_PENDING]: '抽卡结果确认中',
  [ERROR_CODE.NO_PERMISSION]: '无操作权限',
  [ERROR_CODE.CONFIG_INVALID]: '配置校验失败',
  [ERROR_CODE.INTERNAL]: '内部错误',
}

/** 成功包 */
export function ok<T>(data: T, serverTime: number, traceId = 'mock-trace'): ApiResponse<T> {
  return {
    code: ERROR_CODE.OK,
    message: 'ok',
    data,
    traceId,
    serverTime,
  }
}

/** 业务失败包（HTTP 仍为 200，靠 code 区分） */
export function fail<T = null>(
  code: number,
  serverTime: number,
  extra?: T,
  traceId = 'mock-trace',
): ApiResponse<T | null> {
  return {
    code,
    message: ERROR_MESSAGE[code] ?? '请求失败',
    data: (extra ?? null) as T | null,
    traceId,
    serverTime,
  }
}
