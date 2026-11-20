/**
 * handler 的公共上下文类型（router 与各 handler 共用）。
 */
import type { ApiResponse } from '@aichar/shared/schema'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export interface MockRequest {
  method: HttpMethod
  /** 归一化后的路径，如 `/api/v1/pools/pool_star/cards` */
  path: string
  /** 路径参数（`:code` 之类） */
  params: Record<string, string>
  query: Record<string, string>
  /** 请求头（服务端用它判定 platform/os，从而决定支付能力矩阵） */
  headers: Record<string, string>
  body: unknown
}

export type MockHandler = (request: MockRequest) => ApiResponse<unknown>
