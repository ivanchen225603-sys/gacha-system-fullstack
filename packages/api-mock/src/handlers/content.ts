/**
 * 运营内容 handler：U24 / U25 / U26（01 §5.2.6 + §3.4.4）。
 * 公告正文是**结构化 block 数组**，不是裸 HTML（防 XSS 与小程序样式污染）。
 */
import {
  AnnouncementDetailSchema,
  AnnouncementListSchema,
  ERROR_CODE,
  FaqListSchema,
  fail,
  ok,
  type ApiResponse,
} from '@aichar/shared/schema'
import { ANNOUNCEMENTS, FAQ } from '../fixtures/index.js'
import { getStore } from '../store.js'
import { paginate } from '../paginate.js'
import { scenarioIs } from '../scenario.js'
import { now } from '../view.js'
import type { MockRequest } from '../handler-types.js'

/** U24 公告列表（pin DESC, publishAt DESC） */
export function announcements(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const type = request.query.type ? Number(request.query.type) : null

  const rows = [...ANNOUNCEMENTS]
    .filter((item) => (type ? item.type === type : true))
    .sort((a, b) => Number(b.pin) - Number(a.pin) || b.publishAt - a.publishAt)
    .map((item) => ({
      id: item.id,
      type: item.type,
      typeName: item.typeName,
      title: item.title,
      summary: item.summary,
      pin: item.pin,
      publishAt: item.publishAt,
      isRead: Boolean(store.seenAnnouncements[item.id]),
    }))

  const paged = paginate(scenarioIs('empty') ? [] : rows, request.query.cursor, Number(request.query.size ?? 20))
  const data = AnnouncementListSchema.parse({
    ...paged,
    unreadCount: rows.filter((item) => !item.isRead).length,
  })
  return ok(data, at)
}

/** U25 公告详情（读到即标记已读） */
export function announcementDetail(request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const store = getStore()
  const item = ANNOUNCEMENTS.find((entry) => entry.id === request.params.id)
  if (!item) return fail(ERROR_CODE.NOT_FOUND, at)
  store.seenAnnouncements[item.id] = true
  const data = AnnouncementDetailSchema.parse({
    id: item.id,
    type: item.type,
    typeName: item.typeName,
    title: item.title,
    body: item.body,
    publishAt: item.publishAt,
    version: item.version,
  })
  return ok(data, at)
}

/** U26 FAQ / 客服入口 */
export function faq(_request: MockRequest): ApiResponse<unknown> {
  const at = now()
  const data = FaqListSchema.parse({
    list: scenarioIs('empty') ? [] : [...FAQ].sort((a, b) => a.order - b.order),
    customerService: {
      entry: '服务号「AICar」→ 联系客服',
      hours: '每日 10:00 - 22:00（北京时间）',
    },
  })
  return ok(data, at)
}
