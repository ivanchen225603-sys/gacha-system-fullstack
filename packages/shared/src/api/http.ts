/**
 * HttpClient 接口（由 `@aichar/platform` 注入具体实现）。
 *
 * 为什么要这一层：mock 拦截器要挂在"请求出口"上（02 §5.3），而页面/Store 只依赖这个接口，
 * 这样 `VITE_USE_MOCK` 切换时页面零改动。
 */
import type { ApiResponse } from '../schema/common.js'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export type QueryValue = string | number | boolean | undefined | null

export interface HttpRequest {
  method: HttpMethod
  /** 以 `/api/v1` 开头的路径 */
  path: string
  query?: Record<string, QueryValue>
  headers?: Record<string, string>
  body?: unknown
  timeoutMs?: number
}

export type HttpResponse<T> = ApiResponse<T>

export type MockHandler = (request: HttpRequest) => Promise<HttpResponse<unknown>> | HttpResponse<unknown>

export interface HttpClient {
  request<T>(request: HttpRequest): Promise<HttpResponse<T>>
  /** 安装 mock 拦截器（`installMock(httpClient)` 只调这一个方法） */
  setMockHandler(handler: MockHandler | null): void
  getBaseUrl(): string
}

/** 业务错误统一抛这个（HTTP 层仍可能是 200） */
export class HttpError extends Error {
  readonly code: number
  readonly traceId: string
  /** 业务错误的 data（如 U06 的 PENDING 载荷、U08 的当前状态） */
  readonly data: unknown

  constructor(message: string, code: number, traceId = '', data: unknown = null) {
    super(message)
    this.name = 'HttpError'
    this.code = code
    this.traceId = traceId
    this.data = data
  }
}
