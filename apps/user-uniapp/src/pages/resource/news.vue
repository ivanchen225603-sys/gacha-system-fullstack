<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="公告" :back="true" @back="back" />
    <aichar-pc-nav current="news" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <!-- 概要：条数按"已加载"口径写清楚，未读来自 U24 的 unreadCount（服务端算） -->
        <view class="news__summary">
          <view class="news__stat">
            <text class="news__stat-value num">{{ items.length }}</text>
            <text class="news__stat-label">已加载</text>
          </view>
          <view class="news__stat">
            <text class="news__stat-value num" :class="{ 'is-unread': unreadCount > 0 }">{{ unreadCount }}</text>
            <text class="news__stat-label">未读</text>
          </view>
          <text class="news__summary-note">按发布时间倒序 · 同一天的公告归入同一组</text>
        </view>

        <!-- 分类筛选：选项来自 `AnnouncementType` 枚举，不硬编码分类名 -->
        <view class="news__filters">
          <aichar-chip
            v-for="option in typeFilters"
            :key="option.key"
            :label="option.label"
            :active="activeType === option.value"
            @click="selectType(option.value)"
          />
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="当前分类下还没有公告"
          empty-action-text="重新加载"
          @retry="reload"
        >
          <!-- 按日期分组：组头给日期与条数，卡片内不再重复年月日 -->
          <view class="news__groups">
            <view v-for="group in dayGroups" :key="group.key" class="news__group">
              <view class="news__group-head">
                <text v-if="group.label" class="news__group-day">{{ group.label }}</text>
                <text class="news__group-date num">{{ group.key }}</text>
                <view class="news__group-line" />
                <text class="news__group-count num">{{ group.items.length }} 条</text>
              </view>

              <view class="news__list">
                <view
                  v-for="item in group.items"
                  :key="item.id"
                  class="news-item"
                  :class="{ 'is-unread': !item.isRead }"
                  role="button"
                  @tap.stop="openDetail(item.id)"
                >
                  <view class="news-item__head">
                    <aichar-tag v-if="item.pin" text="置顶" tone="limited" size="sm" />
                    <aichar-tag :text="item.typeName" tone="info" size="sm" />
                    <text v-if="!item.isRead" class="news-item__badge">未读</text>
                    <text class="news-item__time num">{{ formatClock(item.publishAt) }}</text>
                  </view>

                  <text class="news-item__title">{{ item.title }}</text>
                  <text v-if="item.summary" class="news-item__summary">{{ item.summary }}</text>

                  <view class="news-item__foot">
                    <text class="news-item__go">查看详情 ›</text>
                  </view>
                </view>
              </view>
            </view>
          </view>

          <!-- 游标分页：hasMore 由服务端给，前端不按"本页条数"猜 -->
          <view v-if="hasMore" class="news__more">
            <aichar-button type="ghost" size="sm" :loading="loadingMore" label="加载更多" @click="loadMore" />
          </view>
          <text v-else class="news__end">没有更多公告了</text>
        </aichar-async-state>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 20 · 公告列表（02 §1.7 resource/news，分包 resource）
 *
 * 数据链：U24 `fetchAnnouncements({ type, cursor, size })`
 *   → `{ list, nextCursor, hasMore, unreadCount }`
 *
 * 为什么这一页不用 `useRequest`：游标分页要把多页**累加**到同一个列表里，
 * 而 `useRequest` 的语义是"一次请求 = 一份 data"。这里用显式 ref 管 `items/cursor/hasMore`，
 * 四态仍由 `asyncState` 派生，不会退化成"只有成功态"。
 *
 * 零字面量：公告标题、摘要、类型名、置顶标记、发布时间全部来自接口；
 * 分类筛选项取 `ANNOUNCEMENT_TYPE_LABEL`（枚举字典，不是业务数据）。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { formatClock, formatDate } from '@aichar/shared/format'
import { ANNOUNCEMENT_TYPE_LABEL, type AnnouncementType } from '@aichar/shared/types'
import { fetchAnnouncements, type AnnouncementList } from '@/api'
import { useTheme } from '@/composables/useTheme'

/**
 * 列表项类型从 `AnnouncementList` 取下标，而不是从 `@/api` import 一个 `AnnouncementItem`：
 * `api/index.ts` 只导出各接口的响应类型（本批不允许改它），下标类型拿到的仍是同一份定义。
 */
type AnnouncementItem = AnnouncementList['list'][number]

/** 每页条数：小程序分包首屏不宜过大，20 条足够铺满一屏再加半屏 */
const PAGE_SIZE = 20

const platform = getPlatform()
const { rootClass } = useTheme()

const items = ref<AnnouncementItem[]>([])
const unreadCount = ref<number>(0)
const nextCursor = ref<string | null>(null)
const hasMore = ref<boolean>(false)
const loading = ref<boolean>(true)
const loadingMore = ref<boolean>(false)
const errorText = ref<string>('')
/** `null` = 全部分类 */
const activeType = ref<AnnouncementType | null>(null)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (loading.value) return 'loading'
  return items.value.length > 0 ? 'ready' : 'empty'
})

/** 分类筛选项：全部 + 枚举里的 4 个类型（顺序即枚举值顺序，与后台录入顺序一致） */
const typeFilters = computed<{ key: string; label: string; value: AnnouncementType | null }[]>(() => {
  const all = { key: 'all', label: '全部', value: null }
  const typed = ([1, 2, 3, 4] as AnnouncementType[]).map((value) => ({
    key: `type-${value}`,
    label: ANNOUNCEMENT_TYPE_LABEL[value],
    value,
  }))
  return [all, ...typed]
})

/**
 * 按发布日期分组（服务端已按发布时间倒序，这里只合并"相邻同日"）。
 *
 * 放在页面而不是服务端：U24 是游标分页，同一日期可能跨两页；
 * 从已加载的 `items` 派生分组，追页后同一天会自动并回同一组，不会出现两个"今天"。
 * 日期口径用 `formatDate`（Asia/Shanghai），不自拼本地时区。
 */
interface NewsDayGroup {
  key: string
  label: string
  items: AnnouncementItem[]
}

const dayGroups = computed<NewsDayGroup[]>(() => {
  const today = formatDate(Date.now())
  const yesterday = formatDate(Date.now() - 86_400_000)
  const groups: NewsDayGroup[] = []
  for (const item of items.value) {
    const key = formatDate(item.publishAt)
    const last = groups[groups.length - 1]
    const target = last && last.key === key ? last : null
    if (target) {
      target.items.push(item)
      continue
    }
    groups.push({ key, label: key === today ? '今天' : key === yesterday ? '昨天' : '', items: [item] })
  }
  return groups
})

/**
 * 取一页公告。
 * @param reset true = 换分类/重试，丢弃旧列表；false = 追页
 */
async function fetchPage(reset: boolean): Promise<void> {
  errorText.value = ''
  if (reset) {
    loading.value = true
  } else {
    loadingMore.value = true
  }
  try {
    const page = await fetchAnnouncements({
      type: activeType.value ?? undefined,
      cursor: reset ? undefined : nextCursor.value ?? undefined,
      size: PAGE_SIZE,
    })
    // 换分类时不能把旧分类的数据留在列表里（否则筛选看起来"没生效"）
    items.value = reset ? page.list : [...items.value, ...page.list]
    nextCursor.value = page.nextCursor
    hasMore.value = page.hasMore
    unreadCount.value = page.unreadCount
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载公告失败'
    if (reset) {
      items.value = []
      hasMore.value = false
      nextCursor.value = null
    }
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function reload(): void {
  void fetchPage(true)
}

function loadMore(): void {
  if (!hasMore.value || loadingMore.value) return
  void fetchPage(false)
}

function selectType(next: AnnouncementType | null): void {
  if (activeType.value === next) return
  activeType.value = next
  void fetchPage(true)
}

function openDetail(id: string): void {
  platform.router.to(`/pages/resource/news-detail?id=${encodeURIComponent(id)}`)
}

function back(): void {
  platform.router.back()
}

function onPCNav(id: string): void {
  const map: Record<string, string> = {
    pool: '/pages/pool/index',
    collection: '/pages/collection/index',
    bag: '/pages/collection/bag',
    history: '/pages/history/index',
    shop: '/pages/resource/shop',
    news: '/pages/resource/news',
    odds: '/pages/compliance/odds',
    mine: '/pages/mine/index',
  }
  const target = map[id]
  if (target) platform.router.to(target)
}

onMounted(() => {
  void fetchPage(true)
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

/* 概要：两组小统计 + 一句口径说明，不做成大卡片（页面主角是列表） */
.news__summary {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-5);
}

.news__stat {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-1);
}

.news__stat-value {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.news__stat-value.is-unread {
  color: var(--accent);
}

.news__stat-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.news__summary-note {
  margin-left: auto;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.news__filters {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: var(--space-3) 0;
}

/* 触控端：筛选 chip 热区补到 44px（字号不变，只加高） */
@include bp.down(md) {
  .news__filters :deep(.aichar-chip) {
    min-height: 44px;
  }
}

.news__groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.news__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

/* 组头：日期 + 发丝线 + 条数（与流水页同一套分组语法） */
.news__group-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-1);
}

.news__group-day {
  flex: none;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.news__group-date {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.news__group-line {
  flex: 1;
  min-width: var(--space-4);
  height: var(--border-hairline);
  background: var(--line);
}

.news__group-count {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.news__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
}

.news-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.news-item:active {
  transform: scale(0.995);
}

@media (hover: hover) {
  .news-item:hover {
    border-color: var(--line-2);
  }
}

/* 未读只用左侧竖条提示，不改背景色 —— 深色主题下改背景会与 .surface 冲突 */
.news-item.is-unread {
  border-left: 3px solid var(--accent);
}

.news-item__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.news-item__time {
  margin-left: auto;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.news-item__title {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.news-item__summary {
  font-size: var(--fx-sm);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.news-item__foot {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-1);
}

.news-item__badge {
  margin-right: auto;
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--accent-soft);
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.news-item__go {
  font-size: var(--fx-sm);
  color: var(--accent);
}

.news__more {
  display: flex;
  justify-content: center;
  margin-top: var(--space-4);
}

.news__end {
  display: block;
  margin-top: var(--space-4);
  font-size: var(--fx-xs);
  color: var(--text-3);
  text-align: center;
}
/* 触控端：页面内所有按钮（加载更多 / 重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
