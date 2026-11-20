<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="抽卡券" :back="true" @back="back" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <!-- 汇总条：可用张数直接用 U18 的 totalValid，页面不自己定义"可用"的口径 -->
        <view class="tickets__summary">
          <view class="tickets__summary-main">
            <text class="tickets__summary-num num">{{ totalValid }}</text>
            <text class="tickets__summary-unit">张可用</text>
          </view>
          <view class="tickets__summary-side">
            <text class="tickets__summary-total num">券包共 {{ list.length }} 条记录</text>
            <text class="tickets__summary-hint">按到期时间升序排列，可用券在前</text>
          </view>
        </view>

        <!-- 状态筛选：计数由当前列表派生（同一份接口数据，不引入第二套统计口径） -->
        <view class="tickets__filters">
          <aichar-chip
            v-for="item in filters"
            :key="item.id"
            :label="item.label"
            :value="item.count"
            :active="filter === item.id"
            @click="selectFilter(item.id)"
          />
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="error"
          empty-text="券包里还没有抽卡券，完成每日任务即可获得"
          empty-action-text="刷新"
          @retry="load"
        >
          <view v-if="visibleList.length" class="tickets__list">
            <view
              v-for="coupon in visibleList"
              :key="coupon.couponId"
              class="ticket"
              :class="{ 'is-inactive': coupon.status !== 'valid', 'is-soon': isExpireSoon(coupon) }"
            >
              <view class="ticket__amount">
                <text class="ticket__amount-num num">{{ coupon.amount }}</text>
                <text class="ticket__amount-unit">张</text>
              </view>

              <view class="ticket__info">
                <view class="ticket__head">
                  <text class="ticket__name">{{ coupon.name }}</text>
                  <text class="ticket__status" :class="`is-${coupon.status}`">
                    {{ STATUS_TEXT[coupon.status] }}
                  </text>
                </view>
                <text class="ticket__meta">发放来源：{{ coupon.source }}</text>
                <text class="ticket__meta" :class="{ 'is-soon': isExpireSoon(coupon) }">
                  有效期：{{ expireText(coupon) }}
                </text>
              </view>
            </view>
          </view>

          <!-- 筛选后为空 ≠ 券包为空：给一句明确说明，避免用户以为数据没加载出来 -->
          <view v-else class="tickets__filter-empty">
            <aichar-empty-state icon="◇" :text="`${activeFilterLabel}下没有抽卡券`" action-text="查看全部" @action="selectFilter('all')" />
          </view>

          <view class="tickets__foot">
            <!-- 卡池是 tabBar 页：小程序必须 switchTab，navigateTo 会静默失败 -->
            <aichar-button type="ghost" block label="去卡池用券抽卡" @click="openPool" />
            <aichar-button type="ghost" block label="去任务页领取更多券" @click="go('/pages/resource/tasks')" />
          </view>
        </aichar-async-state>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 19 · 券包（02 §1.7 resource/tickets，分包 resource）
 *
 * 数据链：U18 `fetchCoupons()` → `{ list, totalValid }`（页面零字面量：券名/来源/有效期全来自接口）
 *
 * 三条设计取舍：
 *  1. **"可用"的口径只有一个**：汇总数字用服务端的 `totalValid`，筛选条上的计数只是
 *     "当前已加载列表"里按 `status` 分组的结果，用于帮用户定位，不冒充全量统计。
 *  2. **到期高亮是展示层提示**：`status` 由服务端判定，页面只在"3 天内到期"时改边框与文字色，
 *     不自己把 valid 改成 expired（否则三端时钟不一致会出现三种结论）。
 *  3. **没有券不是错误**：empty 态由 AsyncState 承接并给"刷新"出口，另配两条有效下一步。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { formatDateTime } from '@aichar/shared/format'
import { fetchCoupons, type CouponList } from '@/api'
import { useRequest } from '@/composables/useRequest'
import { useTheme } from '@/composables/useTheme'

/**
 * 券项类型从 `CouponList` 里取，而不是从 `@/api` 单独 import 一个 `Coupon`：
 * `api/index.ts` 只导出各接口的**响应类型**（本批不允许改它），
 * 用下标类型既能拿到同一个 `Coupon` 定义，又不新增导出面。
 */
type Coupon = CouponList['list'][number]

type CouponFilter = 'all' | Coupon['status']

/** 到期高亮窗口：3 天内到期即提醒（阈值只影响"提醒"，不影响券的可用性判定） */
const EXPIRE_SOON_MS = 3 * 24 * 60 * 60 * 1000

/** 状态文案：与 `CouponSchema.status` 的枚举一一对应 */
const STATUS_TEXT: Record<Coupon['status'], string> = {
  valid: '可用',
  used: '已使用',
  expired: '已过期',
}

const platform = getPlatform()
const { rootClass } = useTheme()

const { state, data, error, run } = useRequest(fetchCoupons)

const filter = ref<CouponFilter>('all')
/** 高亮参照时间：进页面/重试时取一次，避免模板里反复 `Date.now()` 让同一屏内的判断前后不一致 */
const nowTs = ref<number>(Date.now())

const list = computed<Coupon[]>(() => data.value?.list ?? [])
const totalValid = computed<number>(() => data.value?.totalValid ?? 0)

/** AsyncState 四态：由请求态 + 列表是否为空共同派生，结构上不允许"只有成功态" */
const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (state.value === 'error') return 'error'
  if (state.value !== 'ready') return 'loading'
  return list.value.length > 0 ? 'ready' : 'empty'
})

function countByStatus(status: Coupon['status']): number {
  return list.value.filter((item) => item.status === status).length
}

const filters = computed<{ id: CouponFilter; label: string; count: number }[]>(() => [
  { id: 'all', label: '全部', count: list.value.length },
  { id: 'valid', label: '可用', count: countByStatus('valid') },
  { id: 'used', label: '已使用', count: countByStatus('used') },
  { id: 'expired', label: '已过期', count: countByStatus('expired') },
])

const visibleList = computed<Coupon[]>(() =>
  filter.value === 'all' ? list.value : list.value.filter((item) => item.status === filter.value),
)

const activeFilterLabel = computed<string>(() => {
  const hit = filters.value.find((item) => item.id === filter.value)
  return hit ? hit.label : ''
})

/** 未过期且在提醒窗口内 —— 只用来看"要不要标红"，不改券状态 */
function isExpireSoon(coupon: Coupon): boolean {
  if (coupon.expireAt == null) return false
  const remain = coupon.expireAt - nowTs.value
  return remain > 0 && remain <= EXPIRE_SOON_MS
}

function expireText(coupon: Coupon): string {
  if (coupon.expireAt == null) return '长期有效'
  const base = formatDateTime(coupon.expireAt)
  return isExpireSoon(coupon) ? `${base}（即将到期）` : base
}

async function load(): Promise<void> {
  // 每次加载都重置参照时间：否则放置很久后回来，"即将到期"的判断会停留在旧的 now
  nowTs.value = Date.now()
  await run()
}

function selectFilter(next: CouponFilter): void {
  filter.value = next
}

function go(path: string): void {
  platform.router.to(path)
}

/** 卡池是 tabBar 页，只能 switchTab（H5 与小程序行为一致） */
function openPool(): void {
  platform.router.switchTab('/pages/pool/index')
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

/* 汇总条：整页唯一的强调块（渐变底 + 大号等宽数字），其余卡片保持中性 */
.tickets__summary {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  padding: var(--space-4);
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-lg);
  background: var(--grad-banner);
  box-shadow: var(--shadow-sm);
}

.tickets__summary-main {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-2);
}

.tickets__summary-num {
  font-size: var(--fx-3xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.tickets__summary-unit {
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.tickets__summary-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-0-5);
  min-width: 0;
}

.tickets__summary-total {
  font-size: var(--fx-xs);
  color: var(--text-2);
}

.tickets__summary-hint {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.tickets__filters {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: var(--space-4) 0;
}

/* 触控端：筛选 chip 热区补到 44px（字号不变，只加高） */
@include bp.down(md) {
  .tickets__filters :deep(.aichar-chip) {
    min-height: 44px;
  }
}

.tickets__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

/* 券卡做成"票根"结构：左侧数量块 + 虚线撕口 + 右侧明细 */
.ticket {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  transition: border-color var(--dur-fast) var(--ease-out);
}

/* 已使用 / 已过期：降权但仍可读（文字走 text-2/3，不整体压暗到看不清） */
.ticket.is-inactive {
  opacity: 0.8;
}

.ticket.is-soon {
  border-color: var(--warning);
}

.ticket__amount {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-0);
  flex: none;
  width: 76px;
  padding: var(--space-3) var(--space-2);
  background: var(--accent-soft);
  border-right: 1px dashed var(--line-2);
}

.ticket.is-inactive .ticket__amount {
  background: var(--bg-input);
  border-right-color: var(--line);
}

.ticket__amount-num {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.ticket.is-inactive .ticket__amount-num {
  color: var(--text-3);
}

.ticket__amount-unit {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.ticket__info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) var(--space-4);
}

.ticket__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.ticket__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.ticket.is-inactive .ticket__name {
  color: var(--text-2);
}

.ticket__status {
  flex: none;
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-xs);
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  background: var(--bg-input);
  color: var(--text-3);
}

.ticket__status.is-valid {
  background: var(--accent-soft);
  color: var(--accent);
}

.ticket.is-soon .ticket__status.is-valid {
  background: var(--warning-soft);
  color: var(--warning);
}

.ticket__meta {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.ticket__meta.is-soon {
  font-weight: var(--fw-bold);
  color: var(--warning);
}

.tickets__filter-empty {
  padding: var(--space-2) 0;
}

.tickets__foot {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-6);
  padding-top: var(--space-4);
  border-top: var(--border-hairline) solid var(--line);
}
/* 触控端：页面内所有按钮（底部两个 CTA）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
