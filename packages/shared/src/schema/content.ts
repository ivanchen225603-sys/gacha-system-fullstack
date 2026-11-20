/**
 * 运营内容契约：U24 公告列表 / U25 公告详情 / U26 FAQ（01 §5.2.6 + §3.4.4）。
 * 公告正文是**结构化 block 数组**（禁止裸 HTML 透传给小程序 rich-text）。
 */
import { z } from 'zod'
import { zId, zTs } from './common.js'
import { AnnouncementTypeSchema } from '../types/enums.js'

/** 结构化正文块：服务端净化后下发，三端同一渲染器 */
export const ContentBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('p'), text: z.string() }),
  z.object({ type: z.literal('h'), text: z.string() }),
  z.object({ type: z.literal('ul'), items: z.array(z.string()).min(1) }),
  z.object({ type: z.literal('kv'), rows: z.array(z.object({ k: z.string(), v: z.string() })).min(1) }),
])
export type ContentBlock = z.infer<typeof ContentBlockSchema>

export const AnnouncementItemSchema = z.object({
  id: zId,
  type: AnnouncementTypeSchema,
  typeName: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  pin: z.boolean(),
  publishAt: zTs,
  isRead: z.boolean(),
})
export type AnnouncementItem = z.infer<typeof AnnouncementItemSchema>

export const AnnouncementListSchema = z.object({
  list: z.array(AnnouncementItemSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  unreadCount: z.number().int().nonnegative(),
})
export type AnnouncementList = z.infer<typeof AnnouncementListSchema>

export const AnnouncementDetailSchema = z.object({
  id: zId,
  type: AnnouncementTypeSchema,
  typeName: z.string().min(1),
  title: z.string().min(1),
  body: z.array(ContentBlockSchema),
  publishAt: zTs,
  version: z.string().min(1),
})
export type AnnouncementDetail = z.infer<typeof AnnouncementDetailSchema>

export const FaqItemSchema = z.object({
  id: zId,
  q: z.string().min(1),
  a: z.string().min(1),
  order: z.number().int().nonnegative(),
  category: z.string().min(1),
})
export type FaqItem = z.infer<typeof FaqItemSchema>

export const FaqListSchema = z.object({
  list: z.array(FaqItemSchema),
  customerService: z.object({
    entry: z.string().min(1),
    hours: z.string().min(1),
  }),
})
export type FaqList = z.infer<typeof FaqListSchema>
