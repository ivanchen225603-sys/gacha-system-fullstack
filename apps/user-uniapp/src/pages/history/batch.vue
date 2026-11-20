<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="批次详情" :back="true" right-slot="全部记录" @back="back" @right="openHistory" />
    <aichar-pc-nav current="history" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="state"
          :error="errorText"
          empty-text="这一批没有可展示的结果"
          empty-action-text="返回记录列表"
          @retry="onAsyncAction"
        >
          <view v-if="batch" class="detail">
            <!-- ① 本次请求摘要：单抽/十连、支付方式、消耗、稀有度小结、时间 -->
            <view class="detail__card">
              <view class="detail__head">
                <text class="detail__name">{{ batch.poolName }}</text>
                <aichar-tag :text="timesText" tone="info" size="md" />
              </view>
              <view class="detail__rows">
                <view class="detail__row">
                  <text class="detail__label">时间</text>
                  <text class="detail__value num">{{ timeText }}</text>
                </view>
                <view class="detail__row">
                  <text class="detail__label">支付方式</text>
                  <text class="detail__value">{{ payText }}</text>
                </view>
                <view class="detail__row">
                  <text class="detail__label">本次结果</text>
                  <text class="detail__value detail__value--accent">{{ batch.raritySummary }}</text>
                </view>
                <view class="detail__row">
                  <text class="detail__label">批次号</text>
                  <text class="detail__value detail__value--mono">{{ batch.batchId }}</text>
                </view>
              </view>
            </view>

            <!-- ② 逐抽列表：一行一抽 + 稀有度色点，点击进卡牌详情（与结果页同一组稀有度令牌） -->
            <aichar-section-title title="抽取结果" :sub="`${batch.cards.length} 张 · 顺序以服务端返回为准`" />
            <view class="detail__draws">
              <view
                v-for="card in batch.cards"
                :key="card.seq"
                class="draw"
                :class="`draw--r${card.rarity}`"
                role="button"
                :aria-label="`第 ${card.seq} 抽 ${card.name}`"
                @tap.stop="openCard(card.cardId)"
              >
                <text class="draw__seq num">{{ seqText(card.seq) }}</text>
                <view class="draw__dot" :style="{ background: rarityColorVar(card.rarity) }" aria-hidden="true" />
                <view class="draw__main">
                  <text class="draw__name">{{ card.name }}</text>
                  <text v-if="card.title" class="draw__title">{{ card.title }}</text>
                  <aichar-tag v-if="card.isNew" text="新" tone="new" size="sm" />
                  <aichar-tag v-if="card.isUp" text="UP" tone="up" size="sm" />
                  <aichar-tag v-if="pityText(card.pityType)" :text="pityText(card.pityType)" tone="info" size="sm" />
                </view>
                <text class="draw__stars" :style="{ color: rarityColorVar(card.rarity) }" aria-hidden="true">
                  {{ rarityStars(card.rarity) }}
                </text>
                <text class="draw__go" aria-hidden="true">›</text>
              </view>
            </view>

            <!-- ③ 本批结束后该保底组的进度（数字全部来自 U07，前端不推算） -->
            <aichar-section-title title="抽取后的保底进度" :sub="`保底组 ${batch.pity.pityGroup}`" />
            <aichar-pity-bar :pity="batch.pity" :pool-name="batch.poolName" />

            <!-- ④ 出口：不留死链 -->
            <view class="detail__actions">
              <aichar-button type="primary" size="lg" :block="true" label="再次前往卡池" @click="openPoolList" />
              <aichar-button type="ghost" size="lg" :block="true" label="查看全部记录" @click="openHistory" />
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 9 · 批次详情（02 §1.7 history/batch）
 *
 * 数据链：U07 `fetchDrawBatch(batchId)`。
 *
 * 三个关键点：
 *  1. **不重排**：`cards[]` 的数组顺序就是服务端的演出序，直接遍历、不排序
 *     （与结果页同一口径）。若真收到非 seq 升序，那是服务端违约，应报 bug 而不是在页面里
 *     "悄悄修好"——否则两个页面各自修法不同，顺序会静默分叉；
 *  2. **保底标注**：`pityType` 为 0 表示非保底（不渲染角标），非 0 用中文标签
 *     （复用抽卡域 `pityTriggerLabel`，不判断是否触发）；
 *  3. **出口齐全**：返回卡池 / 全部记录，避免从结果页跳进来后卡在这里。
 *
 * 视觉：结果区从"卡片网格"改成"一行一抽 + 稀有度色点"。
 * 十连网格在窄屏上每张卡只剩 ~100px，卡名和角标都读不清；一行一抽能把
 * 卡名 / 是否新 / 是否 UP / 是否保底 / 星级一次说清楚，稀有度色点仍与结果页同一套令牌。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { rarityColorVar, rarityStars } from '@aichar/shared/domain'
import { PAY_TYPE_LABEL } from '@aichar/shared/types'
import { formatDateTime } from '@aichar/shared/format'
import type { DrawBatch } from '@/api'
import { fetchDrawBatch } from '@/api'
import { pityTriggerLabel } from '@/components/draw/pityLabels'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

const batch = ref<DrawBatch | null>(null)
const errorText = ref<string>('')
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')

const timesText = computed<string>(() => (batch.value?.times === 10 ? '十连' : '单抽'))

const payText = computed<string>(() => {
  const current = batch.value
  if (!current) return ''
  const label = PAY_TYPE_LABEL[current.payType] ?? ''
  return current.costAmount > 0 ? `${label} · 消耗 ${current.costAmount}` : label
})

const timeText = computed<string>(() => formatDateTime(batch.value?.createdAt))

/** 结果卡片以服务端数组顺序为权威顺序，前端不做排序（01 §5.2.2 与 schema/draw.ts 顶部硬约束） */

/** 序号两位等宽：01 / 02 … 十连时上下对齐 */
function seqText(seq: number): string {
  return String(seq).padStart(2, '0')
}

/** 保底触发的角标文案（复用抽卡域同一份映射，0 = 未触发返回空串即不渲染） */
function pityText(type: number): string {
  return pityTriggerLabel(type)
}

async function load(): Promise<void> {
  errorText.value = ''
  state.value = 'loading'
  const query = readRouteQuery()
  // 兼容两种参数名：结果页用 batchId，其它入口可能用 id
  const batchId = query.batchId ?? query.id ?? ''
  if (!batchId) {
    errorText.value = '缺少批次参数，无法加载结果'
    state.value = 'error'
    return
  }
  try {
    const result = await fetchDrawBatch(batchId)
    batch.value = result
    state.value = result.cards.length > 0 ? 'ready' : 'empty'
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载批次详情失败'
    state.value = 'error'
  }
}

/** AsyncState 的 action 同时承担"错误重试"与"空态下一步"，按当前态分流 */
function onAsyncAction(): void {
  if (state.value === 'empty') {
    openHistory()
    return
  }
  void load()
}

function openCard(cardId: string): void {
  platform.router.to(`/pages/collection/detail?cardId=${encodeURIComponent(cardId)}`)
}

function openHistory(): void {
  platform.router.to('/pages/history/index')
}

function openPoolList(): void {
  platform.router.to('/pages/pool/index')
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

bindRouteQueryReload(() => {
  void load()
})
onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.detail {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.detail__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3-5) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.detail__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding-bottom: var(--space-2);
  border-bottom: var(--border-hairline) solid var(--line);
}

.detail__name {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail__rows {
  display: flex;
  flex-direction: column;
}

.detail__row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: calc(var(--space-7) + var(--space-1-5)); // 38px
  padding: var(--space-1) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.detail__row:last-child {
  border-bottom: none;
}

.detail__label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.detail__value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  text-align: right;
}

.detail__value--accent {
  color: var(--accent);
}

.detail__value--mono {
  font-family: var(--font-mono);
  font-size: var(--fx-xs);
  word-break: break-all;
}

/* ---- 逐抽列表 ---- */
.detail__draws {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.draw {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1-5) var(--space-2);
  min-height: calc(var(--space-8) + var(--space-2)); // 48px 热区
  padding: var(--space-2) var(--space-3);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  cursor: pointer;
  user-select: none;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.draw--r5 {
  border-color: var(--rarity-5-soft);
  background: linear-gradient(90deg, var(--rarity-5-soft) 0%, var(--bg-card) 52%);
}

.draw--r4 {
  border-color: var(--rarity-4-soft);
}

.draw:active {
  transform: scale(0.995);
}

.draw__seq {
  flex: none;
  font-family: var(--font-mono);
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-3);
}

.draw__dot {
  flex: none;
  width: var(--space-2-5);
  height: var(--space-2-5);
  border-radius: var(--radius-pill);
}

.draw__main {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  flex: 1;
  min-width: 0;
}

.draw__name {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* SSR / SR 用稀有度色写卡名，R / N 保持正文色（令牌色偏暗，做正文会读不清） */
.draw--r5 .draw__name {
  color: var(--rarity-5);
}

.draw--r4 .draw__name {
  color: var(--rarity-4);
}

.draw__title {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draw__stars {
  flex: none;
  margin-left: auto;
  font-size: var(--fx-xs);
  letter-spacing: -1px;
  white-space: nowrap;
}

.draw__go {
  flex: none;
  font-size: var(--fx-lg);
  line-height: 1;
  color: var(--text-3);
}

.detail__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  margin-top: var(--space-2);
}

@media (hover: hover) {
  .draw:hover {
    border-color: var(--line-2);
    background: var(--bg-2);
    transform: translateX(2px);
  }
}

@include bp.up(sm) {
  .detail__actions {
    /* 两个 block 按钮并排 */
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
