<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="流水明细" :back="true" right-slot="钱包" @back="back" @right="go('/pages/resource/wallet')" />
    <aichar-pc-nav current="shop" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <!-- 余额参照条：流水本身逐条展示，这里只解决"我现在有多少" -->
        <CurrencyBar
          :diamond="user.diamond"
          :ticket="user.ticket"
          :dust="user.wallet?.dust ?? 0"
          :show-free="false"
        />

        <text class="ledger__legend">
          正值（收入）为绿、负值（支出）为红；流水按自然日分组，组内按时间倒序排列。
        </text>

        <!-- 筛选：币种是枚举，业务类型取 shared 的兜底文案表（服务端仍会下发 bizTypeName） -->
        <view class="ledger__filter">
          <text class="ledger__filter-label">币种</text>
          <view class="ledger__chips">
            <aichar-chip label="全部" :active="currency === null" @click="onCurrency(null)" />
            <aichar-chip
              v-for="option in currencyOptions"
              :key="option.value"
              :label="option.label"
              :active="currency === option.value"
              @click="onCurrency(option.value)"
            />
          </view>
        </view>

        <view class="ledger__filter">
          <text class="ledger__filter-label">业务类型</text>
          <view class="ledger__chips">
            <aichar-chip label="全部" :active="bizType === ''" @click="onBizType('')" />
            <aichar-chip
              v-for="option in bizOptions"
              :key="option.value"
              :label="option.label"
              :active="bizType === option.value"
              @click="onBizType(option.value)"
            />
          </view>
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          :empty-text="emptyText"
          :empty-action-text="emptyActionText"
          @retry="onRetry"
        >
          <!-- 按日分组：日期只在组头出现一次，行内只留时刻，避免每行重复年月日 -->
          <view class="ledger__groups">
            <view v-for="group in dayGroups" :key="group.key" class="ledger__group">
              <view class="ledger__group-head">
                <text v-if="group.label" class="ledger__group-day">{{ group.label }}</text>
                <text class="ledger__group-date num">{{ group.key }}</text>
                <view class="ledger__group-line" />
                <text class="ledger__group-count num">{{ group.items.length }} 笔</text>
              </view>
              <view class="ledger__list">
                <LedgerRow v-for="row in group.items" :key="row.ledgerId" :item="row" :show-date="false" />
              </view>
            </view>
          </view>

          <!-- 游标分页：只在还有下一页时出现按钮，翻到底给明确结束语而不是无限空白 -->
          <view v-if="resource.ledgerHasMore" class="ledger__more">
            <aichar-button
              type="ghost"
              size="sm"
              block
              :loading="loadingMore"
              :label="loadingMore ? '加载中…' : '加载更多'"
              @click="loadMore"
            />
          </view>
          <text v-if="moreError" class="ledger__more-error">{{ moreError }}（点上方按钮重试）</text>
          <text v-else-if="!resource.ledgerHasMore && rows.length > 0" class="ledger__end">
            已显示全部流水
          </text>
        </aichar-async-state>
      </view>
    </view>

    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 17 · 货币流水（02 §1.7 resource/ledger，U17）
 *
 * 这一页只做三件事，但每件都有明确口径：
 *  1. **筛选**：币种用枚举（1/2/3），业务类型用 `shared/constants` 的兜底文案表；
 *     `null` / `''` 表示"不筛选"，语义比 `0` / `'all'` 更安全（不会被误当成某个币种）；
 *  2. **游标分页**：`nextCursor` 完全不透明，页面只判断 `hasMore`；
 *  3. **空态分两种**：从未有过流水（去任务中心拿资源）≠ 筛选后没结果（清空筛选），
 *     两者给不同的下一步 —— 否则用户会以为"流水丢了"。
 *
 * 正负号与配色：符号由 `formatSigned` 给出，颜色在 `LedgerRow` 里按
 * 05-visual-design-spec §4.4 的「正绿负红」统一处理，页面不再各自决定颜色，
 * 避免同一份数据在两个页面出现两种配色。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { CURRENCY_BIZ_TYPE } from '@aichar/shared/constants'
import { formatDate } from '@aichar/shared/format'
import { CURRENCY, CURRENCY_LABEL, type CurrencyType } from '@aichar/shared/types'
import type { LedgerItem } from '@aichar/shared/schema'
import CurrencyBar from '@/components/resource/CurrencyBar.vue'
import LedgerRow from '@/components/resource/LedgerRow.vue'
import { useTheme } from '@/composables/useTheme'
import { useResourceStore } from '@/stores/resource'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const resource = useResourceStore()
const user = useUserStore()
const { rootClass } = useTheme()

const errorText = ref<string>('')
const moreError = ref<string>('')
const loadingMore = ref<boolean>(false)

const rows = computed<LedgerItem[]>(() => resource.ledgerList)
const currency = computed<CurrencyType | null>(() => resource.ledgerFilter.currency)
const bizType = computed<string>(() => resource.ledgerFilter.bizType)

const currencyOptions = computed<{ value: CurrencyType; label: string }[]>(() => [
  { value: CURRENCY.DIAMOND, label: CURRENCY_LABEL[CURRENCY.DIAMOND] },
  { value: CURRENCY.TICKET, label: CURRENCY_LABEL[CURRENCY.TICKET] },
  { value: CURRENCY.DUST, label: CURRENCY_LABEL[CURRENCY.DUST] },
])

/** 业务类型候选来自共享常量（`bizTypeName` 的同一份表），不在这里另抄一份中文 */
const bizOptions = computed<{ value: string; label: string }[]>(() =>
  Object.entries(CURRENCY_BIZ_TYPE).map(([value, label]) => ({ value, label: String(label) })),
)

/**
 * 按自然日分组（服务端已按时间倒序下发，这里只做"相邻同日合并"）。
 *
 * 为什么在页面分组而不是让服务端给：U17 是游标分页，"今天"这一组可能跨两页，
 * 前端从已加载的整份 `rows` 派生分组，翻页追加时同一日会自动并回同一组，不会出现两个"今天"。
 * 日期用 `formatDate`（Asia/Shanghai 口径），不自己拼 `new Date()` 的本地时区。
 */
interface LedgerDayGroup {
  key: string
  label: string
  items: LedgerItem[]
}

const dayGroups = computed<LedgerDayGroup[]>(() => {
  const today = formatDate(Date.now())
  const yesterday = formatDate(Date.now() - 86_400_000)
  const groups: LedgerDayGroup[] = []
  for (const row of rows.value) {
    const key = formatDate(row.createdAt)
    const last = groups[groups.length - 1]
    const target = last && last.key === key ? last : null
    if (target) {
      target.items.push(row)
      continue
    }
    groups.push({ key, label: key === today ? '今天' : key === yesterday ? '昨天' : '', items: [row] })
  }
  return groups
})

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!resource.ledgerFetched) return 'loading'
  return rows.value.length > 0 ? 'ready' : 'empty'
})

const emptyText = computed<string>(() =>
  resource.ledgerFilterActive ? '当前筛选条件下没有流水' : '还没有任何货币流水',
)

const emptyActionText = computed<string>(() => (resource.ledgerFilterActive ? '清空筛选' : '去任务中心'))

async function load(): Promise<void> {
  errorText.value = ''
  moreError.value = ''
  try {
    await resource.loadLedger({ reset: true })
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载流水失败'
    return
  }
  // 余额条是参照信息：刷新失败不该把已加载好的流水列表整页变成错误页
  await resource.refreshWalletQuietly()
}

async function loadMore(): Promise<void> {
  if (loadingMore.value || !resource.ledgerHasMore) return
  loadingMore.value = true
  moreError.value = ''
  try {
    await resource.loadLedger()
  } catch (err) {
    moreError.value = err instanceof Error && err.message ? err.message : '加载更多失败'
  } finally {
    loadingMore.value = false
  }
}

function onCurrency(value: CurrencyType | null): void {
  if (currency.value === value) return
  resource.setLedgerCurrency(value)
  void load()
}

function onBizType(value: string): void {
  if (bizType.value === value) return
  resource.setLedgerBizType(value)
  void load()
}

function clearFilters(): void {
  resource.resetLedgerFilter()
  void load()
}

/** 空态与错误态共用一个回调：空态给"下一步"，错误态重试当前条件 */
function onRetry(): void {
  if (asyncState.value === 'empty') {
    if (resource.ledgerFilterActive) {
      clearFilters()
      return
    }
    go('/pages/resource/tasks')
    return
  }
  void load()
}

function go(path: string): void {
  platform.router.to(path)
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

.ledger__legend {
  display: block;
  margin: var(--space-3) 0 var(--space-2);
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.ledger__filter {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  margin-bottom: var(--space-3);
}

.ledger__filter-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.ledger__chips {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/* 触控端：筛选 chip 热区补到 44px（字号不变，只加高） */
@include bp.down(md) {
  .ledger__chips :deep(.aichar-chip) {
    min-height: 44px;
  }
}

.ledger__groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-top: var(--space-1);
}

.ledger__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

/* 组头：日期 + 发丝线 + 笔数，用留白与线区分"组"，而不是给每组套一张卡片 */
.ledger__group-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: 0 var(--space-1);
}

.ledger__group-day {
  flex: none;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.ledger__group-date {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.ledger__group-line {
  flex: 1;
  min-width: var(--space-4);
  height: var(--border-hairline);
  background: var(--line);
}

.ledger__group-count {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.ledger__list {
  display: flex;
  flex-direction: column;
  padding: 0 var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.ledger__more {
  margin-top: var(--space-4);
}

.ledger__more-error {
  display: block;
  margin-top: var(--space-2);
  font-size: var(--fx-xs);
  color: var(--danger);
}

.ledger__end {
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
