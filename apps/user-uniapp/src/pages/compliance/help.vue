<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="帮助与客服" :back="true" @back="back" />
    <aichar-pc-nav current="odds" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="state"
          :error="errorText"
          empty-text="暂无帮助内容"
          empty-action-text="重新加载"
          @retry="load"
        >
          <view v-if="faq" class="help">
            <!-- 按 category 分组：分组顺序就是服务端 order 排序后首次出现的顺序，页面不重排 -->
            <view v-for="group in groups" :key="group.category" class="help__group">
              <aichar-section-title :title="group.category" :sub="`${group.items.length} 条`" />
              <view class="help__items">
                <view v-for="item in group.items" :key="item.id" class="help__item">
                  <view
                    class="help__q"
                    role="button"
                    :aria-expanded="expandedId === item.id ? 'true' : 'false'"
                    @click.stop="toggle(item.id)"
                  >
                    <text class="help__q-text">{{ item.q }}</text>
                    <view class="help__q-icon" :class="{ 'is-open': expandedId === item.id }" aria-hidden="true">
                      <text class="help__q-icon-text">{{ expandedId === item.id ? '−' : '+' }}</text>
                    </view>
                  </view>
                  <text v-if="expandedId === item.id" class="help__a">{{ item.a }}</text>
                </view>
              </view>
            </view>

            <!-- 客服入口：entry/hours 由 U26 下发，页面不写死"服务号名字"与工作时间 -->
            <aichar-section-title title="联系客服" />
            <view class="help__service">
              <view class="help__service-row">
                <text class="help__service-label">入口</text>
                <text class="help__service-value">{{ faq.customerService.entry }}</text>
              </view>
              <view class="help__service-row">
                <text class="help__service-label">服务时间</text>
                <text class="help__service-value num">{{ faq.customerService.hours }}</text>
              </view>
              <view class="help__service-divider" aria-hidden="true" />
              <text class="help__service-tip">
                需要人工核查抽卡结果时，请一并提供批次号与记录号（可在「抽卡记录」页逐条核验）。
              </text>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <StickyActions v-if="faq">
      <aichar-button type="primary" size="lg" :block="true" label="查看概率公示" @click="openOdds" />
      <aichar-button type="ghost" size="lg" label="合规说明" @click="openCompliance" />
    </StickyActions>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 23 · 帮助与客服（02 §1.7 compliance/help）
 *
 * 数据链：U26 `fetchFaq()` —— 问题、答案、分组、客服入口全部来自接口。
 *
 * 为什么手风琴一次只开一条：条目较长（每条都在解释规则），同时展开会让用户失去"我在看哪条"
 * 的位置感；单开模式也让小程序端的滚动高度更可控。
 *
 * 阅读型排版：760px 栏宽；问题行至少 44px 高（整行可点，不是只有文字可点）；
 * 答案统一 1.8 行距；主操作吸底并留出安全区。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import type { FaqItem, FaqList } from '@/api'
import { fetchFaq } from '@/api'
import StickyActions from '@/components/compliance/StickyActions.vue'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

const faq = ref<FaqList | null>(null)
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const errorText = ref<string>('')
const expandedId = ref<string>('')

interface FaqGroup {
  category: string
  items: FaqItem[]
}

/** 分组：保持服务端给的顺序（order 已由服务端排好），页面不改顺序 */
const groups = computed<FaqGroup[]>(() => {
  const list = faq.value?.list ?? []
  const buckets = new Map<string, FaqItem[]>()
  const categories: string[] = []
  for (const item of list) {
    const bucket = buckets.get(item.category)
    if (bucket) {
      bucket.push(item)
    } else {
      buckets.set(item.category, [item])
      categories.push(item.category)
    }
  }
  return categories.map((category) => ({ category, items: buckets.get(category) ?? [] }))
})

function toggle(id: string): void {
  expandedId.value = expandedId.value === id ? '' : id
}

async function load(): Promise<void> {
  errorText.value = ''
  state.value = 'loading'
  try {
    const result = await fetchFaq()
    faq.value = result
    state.value = result.list.length > 0 ? 'ready' : 'empty'
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载帮助内容失败'
    state.value = 'error'
  }
}

function openOdds(): void {
  platform.router.to('/pages/compliance/odds')
}

function openCompliance(): void {
  platform.router.to('/pages/compliance/compliance')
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
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.help {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  /* 吸底操作区高度 + 安全区 */
  padding-bottom: calc(var(--space-8) + var(--space-5) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
}

@include bp.up(md) {
  .help {
    padding-bottom: 0;
  }
}

.help__group {
  display: flex;
  flex-direction: column;
}

.help__items {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.help__item {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: 0 var(--space-3-5);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  transition: border-color var(--dur-fast) var(--ease-out);
}

/* 整行可点：44px 高 + 负边距让点击区扩到卡片内边距 */
.help__q {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: calc(var(--space-8) + var(--space-1)); // 44px
  cursor: pointer;
  user-select: none;
}

@include bp.up(md) {
  .help__q {
    min-height: calc(var(--space-8) + var(--space-2)); // 48px，桌面鼠标点击更从容
  }
}

.help__q-text {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  line-height: var(--lh-base);
}

.help__q-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(var(--space-6) + var(--space-0-5)); // 27px
  height: calc(var(--space-6) + var(--space-0-5));
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.help__q-icon.is-open {
  background: var(--accent);
  border-color: var(--accent);
}

.help__q-icon-text {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  line-height: 1;
  color: var(--accent);
}

.help__q-icon.is-open .help__q-icon-text {
  color: var(--text-inv);
}

.help__a {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
  white-space: pre-wrap;
  padding-bottom: var(--space-3-5);
}

.help__service {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3-5) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.help__service-row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.help__service-label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.help__service-value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  text-align: right;
}

.help__service-divider {
  height: var(--border-hairline);
  background: var(--line);
}

.help__service-tip {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}
</style>
