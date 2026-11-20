<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar :title="detail?.typeName ? `${detail.typeName}详情` : '公告详情'" :back="true" @back="back" />
    <aichar-pc-nav current="news" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="asyncState"
          :error="error"
          :empty-text="emptyText"
          empty-action-text="重新加载"
          @retry="load"
        >
          <view v-if="detail" class="detail">
            <view class="detail__meta">
              <aichar-tag :text="detail.typeName" tone="info" size="sm" />
              <text class="detail__time num">{{ formatDateTime(detail.publishAt) }}</text>
              <text class="detail__version">版本 {{ detail.version }}</text>
            </view>

            <text class="detail__title">{{ detail.title }}</text>

            <view class="detail__divider" aria-hidden="true" />

            <!-- 正文是结构化块数组：按 type 分支渲染，不用 v-html 直出 -->
            <ContentBlockRenderer :blocks="detail.body" />

            <view class="detail__foot">
              <aichar-button type="ghost" block label="返回公告列表" @click="goList" />
            </view>
          </view>
        </aichar-async-state>

        <!-- 缺参/已下架的兜底出口：AsyncState 的空态动作是"重试"，这里再给一条回列表的实路 -->
        <view v-if="asyncState === 'empty' || asyncState === 'error'" class="detail__fallback">
          <aichar-button type="ghost" block label="返回公告列表" @click="goList" />
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 21 · 公告详情（02 §1.7 resource/news-detail，分包 resource）
 *
 * 数据链：U25 `fetchAnnouncementDetail(id)` → `{ typeName, title, body: ContentBlock[], publishAt, version }`
 *
 * 三个必须成立的点：
 *  1. **正文按 block 的 type 渲染**（h / p / ul / kv），不做 `v-html` 直出：
 *     服务端已净化成结构化块，直出 HTML 会让小程序样式被污染、也留下 XSS 面。
 *  2. **id 从路由参数取**（`readRouteQuery`），三端同一套解析；缺参走"空态 + 回列表"，
 *     不是白屏、也不是"加载失败"（缺参本来就不是网络错误）。
 *  3. 读详情即标记已读（U25 的服务端副作用），所以返回列表后未读数会自己变，页面不需要回写。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { formatDateTime } from '@aichar/shared/format'
import { fetchAnnouncementDetail } from '@/api'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { useRequest } from '@/composables/useRequest'
import { useTheme } from '@/composables/useTheme'
import ContentBlockRenderer from '@/components/resource-content/ContentBlockRenderer.vue'

const platform = getPlatform()
const { rootClass } = useTheme()

const announcementId = ref<string>('')
const { state, data: detail, error, run } = useRequest(() => fetchAnnouncementDetail(announcementId.value))

/** 四态：缺参优先判定为 empty（不是 error），避免把"没带参数"说成"加载失败" */
const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (!announcementId.value) return 'empty'
  if (state.value === 'error') return 'error'
  if (state.value !== 'ready') return 'loading'
  return detail.value ? 'ready' : 'empty'
})

const emptyText = computed<string>(() =>
  announcementId.value ? '这条公告不存在或已下架' : '缺少公告参数，请从公告列表进入',
)

async function load(): Promise<void> {
  // 在 load 里读路由（与 pool/detail 一致）：setup 阶段部分端还没准备好当前路由
  const query = readRouteQuery()
  announcementId.value = query.id ?? ''
  if (!announcementId.value) return
  await run()
}

function back(): void {
  platform.router.back()
}

function goList(): void {
  platform.router.to('/pages/resource/news')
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

bindRouteQueryReload(() => { void load() })
onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

/* 公告详情是一篇"文章"：整页一张阅读卡，标题 → 分隔线 → 正文，层级只有三级 */
.detail {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.detail__meta {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.detail__time {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.detail__version {
  margin-left: auto;
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--bg-input);
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.detail__title {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
  letter-spacing: 0.01em;
}

.detail__divider {
  height: var(--border-hairline);
  background: var(--line-2);
  opacity: 0.55;
}

.detail__foot {
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: var(--border-hairline) solid var(--line);
}

.detail__fallback {
  margin-top: var(--space-4);
}

@include bp.up(sm) {
  .detail {
    gap: var(--space-4);
    padding: var(--space-6);
  }
}
/* 触控端：页面内所有按钮（返回列表 / 重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
