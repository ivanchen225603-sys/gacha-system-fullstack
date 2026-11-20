/**
 * 网络请求适配器（01 §6.5 第 12 项）。
 *
 * 统一口径：超时 8s；GET 失败重试 1 次；业务错误（code !== 0）统一抛 `HttpError`，
 * 调用方只需 try/catch 一次，不必到处判断 code。
 *
 * ★ mock 拦截器就挂在这里（02 §5.3）——整个仓库只有这一行 `if (USE_MOCK)`。
 */
import { HttpError, type HttpClient, type HttpRequest, type HttpResponse, type MockHandler } from '@aichar/shared/api'
import { ERROR_CODE } from '@aichar/shared/schema'
import { API_BASE, USE_MOCK } from '../env.js'
import type { OsName, PlatformName } from '../types.js'
import { getUni } from './uni-env.js'
import { installMock } from '@aichar/api-mock'

export const DEFAULT_TIMEOUT_MS = 8000
export const RETRY_GET_ONCE = true

/**
 * 登录态读写（由 compose 用 storage 实现注入）。
 *
 * 真后端除 `@Public()` 接口外一律要求 `Authorization: Bearer <access>`；
 * access 过期（401）时用 refresh 换新 access 并**自动重放一次**原请求，用户无感。
 */
export interface HttpAuthStore {
  getAccessToken(): string | null
  getRefreshToken(): string | null
  setAccessToken(token: string): void
  /** refresh 也失效：清掉本地登录态（页面随后按 401/40101 引导重新登录） */
  clear(): void
}

export interface HttpClientOptions {
  baseUrl?: string
  platform: PlatformName
  os: OsName
  useMock?: boolean
  timeoutMs?: number
  auth?: HttpAuthStore
}

const AUTH_FREE_PATHS = ['/api/v1/auth/login', '/api/v1/auth/refresh']

function buildQuery(query: HttpRequest['query']): string {
  // Avoid URLSearchParams: official Android JS engine has no WHATWG URL
  // (same class of crash as Intl). encodeURIComponent is ES5 and is enough
  // for our flat query objects.
  const parts: string[] = []
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
  }
  return parts.join('&')
}

function buildUrl(baseUrl: string, request: HttpRequest): string {
  const query = buildQuery(request.query)
  return `${baseUrl.replace(/\/$/, '')}${request.path}${query ? `?${query}` : ''}`
}
function headersOf(options: HttpClientOptions, request: HttpRequest): Record<string, string> {
  const token = AUTH_FREE_PATHS.includes(request.path) ? null : options.auth?.getAccessToken()
  return {
    'Content-Type': 'application/json',
    'X-Platform': options.platform,
    'X-Os': options.os,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(request.headers ?? {}),
  }
}

/** 401 统一抛这个，`request()` 据此决定是否走 refresh 重放 */
class UnauthorizedSignal extends HttpError {
  constructor() {
    super('登录已过期，请重新登录', ERROR_CODE.TOKEN_EXPIRED)
  }
}

async function fetchOnce(
  options: HttpClientOptions,
  request: HttpRequest,
): Promise<HttpResponse<unknown>> {
  // AbortController is missing on the official Android JS engine. App traffic
  // uses uni.request; this H5 path still needs a timeout that degrades safely.
  const timeoutMs = request.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timeout = setTimeout(() => controller?.abort(), timeoutMs)
  try {
    const response = await fetch(buildUrl(options.baseUrl ?? API_BASE, request), {
      method: request.method,
      headers: headersOf(options, request),
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      ...(controller ? { signal: controller.signal } : {}),
    })
    if (response.status === 401) {
      throw new UnauthorizedSignal()
    }
    return (await response.json()) as HttpResponse<unknown>
  } finally {
    clearTimeout(timeout)
  }
}

async function uniRequestOnce(
  options: HttpClientOptions,
  request: HttpRequest,
): Promise<HttpResponse<unknown>> {
  const uni = getUni()
  if (!uni?.request) return fetchOnce(options, request)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new HttpError('请求超时', ERROR_CODE.INTERNAL))
    }, request.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS)

    uni.request?.({
      url: buildUrl(options.baseUrl ?? API_BASE, request),
      method: request.method,
      header: headersOf(options, request),
      data: request.body,
      success: (res: { statusCode: number; data: unknown }) => {
        clearTimeout(timer)
        if (res.statusCode === 401) {
          reject(new UnauthorizedSignal())
          return
        }
        resolve(res.data as HttpResponse<unknown>)
      },
      fail: (error: { errMsg?: string }) => {
        clearTimeout(timer)
        reject(new HttpError(error?.errMsg ?? '网络异常', ERROR_CODE.INTERNAL))
      },
    })
  })
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  let mockHandler: MockHandler | null = null
  const baseUrl = options.baseUrl ?? API_BASE
  const useMock = options.useMock ?? USE_MOCK

  const sendRaw = async (request: HttpRequest): Promise<HttpResponse<unknown>> => {
    if (mockHandler) return mockHandler(request)
    if (options.platform === 'h5') return fetchOnce(options, request)
    return uniRequestOnce(options, request)
  }

  // refresh 单飞：多个请求同时 401 时只换一次 token
  let refreshing: { session: string; promise: Promise<boolean> } | null = null
  const tryRefresh = (): Promise<boolean> => {
    const auth = options.auth
    const refreshToken = auth?.getRefreshToken()
    if (!auth || !refreshToken) return Promise.resolve(false)
    if (refreshing?.session === refreshToken) return refreshing.promise
    const promise = sendRaw({ method: 'POST', path: '/api/v1/auth/refresh', body: { refreshToken } })
      .then((envelope) => {
        if (auth.getRefreshToken() !== refreshToken) return false
        if (envelope.code === ERROR_CODE.UNAUTHORIZED || envelope.code === ERROR_CODE.TOKEN_EXPIRED) return false
        const token = (envelope.data as { accessToken?: string } | null)?.accessToken
        if (envelope.code === ERROR_CODE.OK && token) {
          auth.setAccessToken(token)
          return true
        }
        throw new HttpError(envelope.message || '暂时无法刷新登录状态，请重试', envelope.code || ERROR_CODE.INTERNAL)
      })
      .catch((error: unknown) => {
        if (error instanceof UnauthorizedSignal) return false
        throw error
      })
      .finally(() => {
        if (refreshing?.promise === promise) refreshing = null
      })
    refreshing = { session: refreshToken, promise }
    return promise
  }

  const send = async (request: HttpRequest): Promise<HttpResponse<unknown>> => {
    const session = options.auth?.getRefreshToken()
    try {
      return await sendRaw(request)
    } catch (error) {
      if (!(error instanceof UnauthorizedSignal) || AUTH_FREE_PATHS.includes(request.path)) throw error
      if (session !== options.auth?.getRefreshToken()) throw error
      if (await tryRefresh() && session === options.auth?.getRefreshToken()) return sendRaw(request)
      if (session === options.auth?.getRefreshToken()) options.auth?.clear()
      throw error
    }
  }

  const client: HttpClient = {
    getBaseUrl(): string {
      return baseUrl
    },
    setMockHandler(handler: MockHandler | null): void {
      mockHandler = handler
    },
    async request<T>(request: HttpRequest): Promise<HttpResponse<T>> {
      let envelope: HttpResponse<unknown>
      try {
        envelope = await send(request)
      } catch (error) {
        // 网络层失败：GET 重试一次（01 §6.5 第 12 项）
        const retryable = request.method === 'GET' && RETRY_GET_ONCE
        if (!retryable || error instanceof HttpError) throw error
        envelope = await send(request)
      }

      if (envelope.code !== ERROR_CODE.OK) {
        throw new HttpError(envelope.message, envelope.code, envelope.traceId, envelope.data)
      }
      return envelope as HttpResponse<T>
    },
  }

  // ★ 整个仓库唯一一处 mock 开关（02 §5.3）
  if (useMock) installMock(client)

  return client
}
