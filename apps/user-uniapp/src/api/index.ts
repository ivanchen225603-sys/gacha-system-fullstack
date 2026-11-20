/**
 * 页面唯一的取数入口（S4）。
 *
 * 三条规则：
 *  1. **页面不允许自己拼路径**，必须调这里的函数；mock 与真后端切换时页面零改动；
 *  2. 每个响应都用 `@aichar/shared/schema` 的 zod 解析一遍（`parse` 失败即抛错，
 *     这样"字段改名"会在页面渲染前就炸，而不是静默出空白）；
 *  3. 这里**不含任何业务数据**——所有卡池/卡牌/余额都来自 `packages/api-mock`。
 *
 * 覆盖度：32 条 U 接口 + 3 条 A 接口**一条不缺**（与 `api-mock/src/router.ts` 的
 * ROUTES 表逐条对齐）。少一条，对应页面就只能自己拼路径 —— 那正是本层要禁止的事。
 */
import { z } from 'zod'
import { getPlatform } from '@aichar/platform'
import { HttpError } from '@aichar/shared'
import type { HttpRequest } from '@aichar/shared/api'
import { currentPage, currentSession, goToLogin, isSessionError } from '@/composables/sessionRecovery'
import {
  AnnouncementDetailSchema,
  AnnouncementListSchema,
  BootstrapSchema,
  CardDetailSchema,
  ClaimRequestSchema,
  ClaimResultSchema,
  ComplianceStatusSchema,
  ConvertRequestSchema,
  ConvertResultSchema,
  CouponListSchema,
  DrawBatchSchema,
  DrawExecuteResultSchema,
  DrawRecordDetailSchema,
  DrawRecordListSchema,
  DrawRequestStatusSchema,
  DrawStatsSchema,
  FaqListSchema,
  ItemListSchema,
  LedgerListSchema,
  LoginRequestSchema,
  LoginResultSchema,
  LogoutResultSchema,
  MarkReadRequestSchema,
  MarkReadResultSchema,
  MyCardListSchema,
  PityListSchema,
  PoolCardItemSchema,
  PoolDetailSchema,
  PoolListSchema,
  PoolRatesSchema,
  RealnameRequestSchema,
  RealnameResultSchema,
  RedeemRequestSchema,
  RedeemResultSchema,
  RefreshRequestSchema,
  RefreshResultSchema,
  ShareCardSchema,
  ShopListSchema,
  TaskListSchema,
  UpdateSettingsRequestSchema,
  UpdateSettingsResultSchema,
  UserProfileSchema,
  WalletSchema,
  cursorPage,
  type AnnouncementDetail,
  type AnnouncementItem,
  type AnnouncementList,
  type Bootstrap,
  type CardDetail,
  type ClaimResult,
  type ComplianceStatus,
  type ContentBlock,
  type ConvertResult,
  type Coupon,
  type CouponList,
  type DrawBatch,
  type DrawExecuteResult,
  type DrawRecordDetail,
  type DrawRecordItem,
  type DrawRecordList,
  type DrawRequestStatus,
  type DrawStats,
  type FaqItem,
  type FaqList,
  type Item,
  type ItemList,
  type LedgerItem,
  type LedgerList,
  type LoginResult,
  type LogoutResult,
  type MarkReadResult,
  type MyCardItem,
  type MyCardList,
  type PityProgress,
  type PoolCardItem,
  type PoolDetail,
  type PoolList,
  type PoolRates,
  type PoolSummary,
  type RealnameResult,
  type RedeemResult,
  type RefreshResult,
  type ShareCard,
  type ShopItem,
  type ShopList,
  type Task as UserTask,
  type TaskList,
  type UpCard,
  type UpdateSettingsResult,
  type UserProfile,
  type Wallet,
} from '@aichar/shared/schema'
import type { PayType } from '@aichar/shared/types'

/** U04 的返回是游标分页（卡池内容可能上百张） */
export const PoolCardsPageSchema = cursorPage(PoolCardItemSchema)
export type PoolCardsPage = z.infer<typeof PoolCardsPageSchema>

type Query = Record<string, string | number>

/** 统一取出 `data`：`code !== 0` 时 request 适配器已经抛 HttpError，这里只做类型收敛 */
async function request<T>(options: HttpRequest, schema: z.ZodType<T>): Promise<T> {
  const origin = currentPage()
  const session = currentSession()
  try {
    const response = await getPlatform().http.request<unknown>(options)
    return schema.parse(response.data)
  } catch (error) {
    if (isSessionError(error) && !options.path.startsWith('/api/v1/auth/')) {
      goToLogin(origin, session)
    }
    throw error
  }
}

async function get<T>(path: string, schema: z.ZodType<T>, query?: Query): Promise<T> {
  return request({ method: 'GET', path, query }, schema)
}

async function post<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  return request({ method: 'POST', path, body }, schema)
}

async function put<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  return request({ method: 'PUT', path, body }, schema)
}

/** 只把有值的查询项塞进 query：`undefined` / 空串不该出现在 URL 里 */
function query(entries: Record<string, string | number | boolean | undefined | null>): Query {
  const out: Query = {}
  for (const [key, value] of Object.entries(entries)) {
    if (value === undefined || value === null || value === '') continue
    out[key] = typeof value === 'boolean' ? (value ? 1 : 0) : value
  }
  return out
}

// ---------------------------------------------------------------------------
// U01 启动引导（主题 / 公告 / 活跃卡池 / 合规阈值）
// ---------------------------------------------------------------------------
export function fetchBootstrap(): Promise<Bootstrap> {
  return get('/api/v1/app/bootstrap', BootstrapSchema)
}

// ---------------------------------------------------------------------------
// U02 ~ U05 卡池
// ---------------------------------------------------------------------------
export function fetchPools(options: { type?: number; status?: string } = {}): Promise<PoolList> {
  return get('/api/v1/pools', PoolListSchema, query({ type: options.type, status: options.status }))
}

export function fetchPoolDetail(code: string): Promise<PoolDetail> {
  return get(`/api/v1/pools/${encodeURIComponent(code)}`, PoolDetailSchema)
}

export function fetchPoolCards(
  code: string,
  options: { cursor?: string; size?: number; rarity?: number } = {},
): Promise<PoolCardsPage> {
  return get(
    `/api/v1/pools/${encodeURIComponent(code)}/cards`,
    PoolCardsPageSchema,
    query({ cursor: options.cursor, size: options.size, rarity: options.rarity }),
  )
}

/** U05 概率公示（服务端算，前端只渲染；公示数字与线上同一份规则版本） */
export function fetchPoolRates(code: string): Promise<PoolRates> {
  return get(`/api/v1/pools/${encodeURIComponent(code)}/rates`, PoolRatesSchema)
}

// ---------------------------------------------------------------------------
// U06 ~ U08 抽卡与弱网回查
// ---------------------------------------------------------------------------
export function executeDraw(input: {
  poolId: string
  times: 1 | 10
  requestId: string
  expectPayType?: PayType
  expectedPoolVersion?: number
}): Promise<DrawExecuteResult> {
  return post('/api/v1/draw/execute', DrawExecuteResultSchema, input)
}

export function fetchDrawBatch(batchId: string): Promise<DrawBatch> {
  return get(`/api/v1/draw/batches/${encodeURIComponent(batchId)}`, DrawBatchSchema)
}

export function fetchDrawRequestStatus(requestId: string): Promise<DrawRequestStatus> {
  return get(`/api/v1/draw/requests/${encodeURIComponent(requestId)}`, DrawRequestStatusSchema)
}

// ---------------------------------------------------------------------------
// U09 ~ U11 记录与统计
// ---------------------------------------------------------------------------
export function fetchDrawRecords(
  options: { rarity?: number; poolId?: string; cursor?: string; size?: number } = {},
): Promise<DrawRecordList> {
  return get(
    '/api/v1/draw/records',
    DrawRecordListSchema,
    query({
      rarity: options.rarity,
      poolId: options.poolId,
      cursor: options.cursor,
      size: options.size,
    }),
  )
}

export function fetchDrawRecordDetail(recordId: string): Promise<DrawRecordDetail> {
  return get(`/api/v1/draw/records/${encodeURIComponent(recordId)}`, DrawRecordDetailSchema)
}

export function fetchDrawStats(): Promise<DrawStats> {
  return get('/api/v1/draw/stats', DrawStatsSchema)
}

// ---------------------------------------------------------------------------
// U12 ~ U15 收集与转化
// ---------------------------------------------------------------------------
export function fetchMyCards(
  options: {
    rarity?: number
    series?: string
    isNew?: boolean
    sortBy?: 'obtainedAt' | 'rarity'
    cursor?: string
    size?: number
  } = {},
): Promise<MyCardList> {
  return get(
    '/api/v1/cards/mine',
    MyCardListSchema,
    query({
      rarity: options.rarity,
      series: options.series,
      isNew: options.isNew,
      sortBy: options.sortBy,
      cursor: options.cursor,
      size: options.size,
    }),
  )
}

export function fetchCardDetail(cardId: string): Promise<CardDetail> {
  return get(`/api/v1/cards/${encodeURIComponent(cardId)}`, CardDetailSchema)
}

/** U14 批量分解（星尘回收）；幂等键由调用方生成 */
export function convertCards(body: z.input<typeof ConvertRequestSchema>): Promise<ConvertResult> {
  return post('/api/v1/cards/convert', ConvertResultSchema, body)
}

/** U15 已读标记（消除"新获得"红点），可批量 */
export function markCardsRead(body: z.input<typeof MarkReadRequestSchema>): Promise<MarkReadResult> {
  return post('/api/v1/cards/mark-read', MarkReadResultSchema, body)
}

// ---------------------------------------------------------------------------
// U16 ~ U23 资源域
// ---------------------------------------------------------------------------
export function fetchWallet(): Promise<Wallet> {
  return get('/api/v1/user/wallet', WalletSchema)
}

export function fetchLedger(
  options: { currency?: number; bizType?: string; cursor?: string; size?: number } = {},
): Promise<LedgerList> {
  return get(
    '/api/v1/user/currency/ledger',
    LedgerListSchema,
    query({
      currency: options.currency,
      bizType: options.bizType,
      cursor: options.cursor,
      size: options.size,
    }),
  )
}

export function fetchCoupons(): Promise<CouponList> {
  return get('/api/v1/user/coupons', CouponListSchema)
}

export function fetchItems(): Promise<ItemList> {
  return get('/api/v1/items/mine', ItemListSchema)
}

export function fetchTasks(): Promise<TaskList> {
  return get('/api/v1/tasks', TaskListSchema)
}

/** U21 任务领取（幂等：已领取返回首次结果，不报错）；taskId 走路径，body 只放幂等键 */
export function claimTask(
  taskId: string,
  body: z.input<typeof ClaimRequestSchema>,
): Promise<ClaimResult> {
  return post(`/api/v1/tasks/${encodeURIComponent(taskId)}/claim`, ClaimResultSchema, body)
}

export function fetchShopItems(): Promise<ShopList> {
  return get('/api/v1/shop/items', ShopListSchema)
}

export function redeemShopItem(body: z.input<typeof RedeemRequestSchema>): Promise<RedeemResult> {
  return post('/api/v1/shop/redeem', RedeemResultSchema, body)
}

// ---------------------------------------------------------------------------
// U24 ~ U28 运营内容与合规
// ---------------------------------------------------------------------------
export function fetchAnnouncements(
  options: { type?: number; cursor?: string; size?: number } = {},
): Promise<AnnouncementList> {
  return get(
    '/api/v1/announcements',
    AnnouncementListSchema,
    query({ type: options.type, cursor: options.cursor, size: options.size }),
  )
}

export function fetchAnnouncementDetail(id: string): Promise<AnnouncementDetail> {
  return get(`/api/v1/announcements/${encodeURIComponent(id)}`, AnnouncementDetailSchema)
}

export function fetchFaq(): Promise<FaqList> {
  return get('/api/v1/faq', FaqListSchema)
}

export function fetchComplianceStatus(): Promise<ComplianceStatus> {
  return get('/api/v1/compliance/status', ComplianceStatusSchema)
}

export function submitRealname(body: z.input<typeof RealnameRequestSchema>): Promise<RealnameResult> {
  return post('/api/v1/compliance/realname', RealnameResultSchema, body)
}

// ---------------------------------------------------------------------------
// U29 ~ U32 分享 / 用户 / 保底
// ---------------------------------------------------------------------------
export function fetchShareCard(cardId: string): Promise<ShareCard> {
  return get('/api/v1/share/card', ShareCardSchema, query({ cardId }))
}

export function fetchProfile(): Promise<UserProfile> {
  return get('/api/v1/user/profile', UserProfileSchema)
}

export function updateSettings(
  body: z.input<typeof UpdateSettingsRequestSchema>,
): Promise<UpdateSettingsResult> {
  return put('/api/v1/user/settings', UpdateSettingsResultSchema, body)
}

export function fetchPityList(): Promise<{ list: PityProgress[] }> {
  return get('/api/v1/user/pity', PityListSchema)
}

// ---------------------------------------------------------------------------
// A01 ~ A03 鉴权
// ---------------------------------------------------------------------------
export function loginByPhone(phone: string, code: string): Promise<LoginResult> {
  return post('/api/v1/auth/login', LoginResultSchema, { type: 'sms', phone, code } satisfies z.input<
    typeof LoginRequestSchema
  >)
}

export function refreshToken(refreshTokenValue: string): Promise<RefreshResult> {
  return post(
    '/api/v1/auth/refresh',
    RefreshResultSchema,
    { refreshToken: refreshTokenValue } satisfies z.input<typeof RefreshRequestSchema>,
  )
}

export function logout(): Promise<LogoutResult> {
  return post('/api/v1/auth/logout', LogoutResultSchema, {})
}

export { HttpError }

export type {
  AnnouncementDetail,
  AnnouncementItem,
  AnnouncementList,
  Bootstrap,
  CardDetail,
  ClaimResult,
  ComplianceStatus,
  ContentBlock,
  ConvertResult,
  Coupon,
  CouponList,
  DrawBatch,
  DrawExecuteResult,
  DrawRecordDetail,
  DrawRecordItem,
  DrawRecordList,
  DrawRequestStatus,
  DrawStats,
  FaqItem,
  FaqList,
  Item,
  ItemList,
  LedgerItem,
  LedgerList,
  LoginResult,
  LogoutResult,
  MarkReadResult,
  MyCardItem,
  MyCardList,
  PityProgress,
  PoolCardItem,
  PoolDetail,
  PoolList,
  PoolRates,
  PoolSummary,
  RealnameResult,
  RedeemResult,
  RefreshResult,
  ShareCard,
  ShopItem,
  ShopList,
  /** 任务条目（`Task` 与 DOM/Node 的 Task 重名，这里改名为 `UserTask` 再导出） */
  UserTask,
  TaskList,
  UpCard,
  UpdateSettingsResult,
  UserProfile,
  Wallet,
}
