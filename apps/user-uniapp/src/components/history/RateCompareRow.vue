<template>
  <view class="cmp" :class="[`cmp--r${rarity}`]">
    <view class="cmp__head">
      <view class="cmp__title">
        <text class="cmp__label" :style="{ color: colorVar }">{{ label }}</text>
        <text class="cmp__count num">{{ count }} 次</text>
      </view>
      <text v-if="total > 0" class="cmp__delta" :class="deltaClass">{{ deltaText }}</text>
    </view>

    <!--
      横向条形图：同一行内两条同尺度（都以较大量为基准），长度差 = 我的体感 vs 公示口径。
      单纯给数字看不出"差多少"，单纯给一条带标记的轨道也要盯着看才懂——两条并排最直观。
    -->
    <view class="cmp__bars">
      <view class="cmp__bar-row">
        <text class="cmp__bar-label">实际产出</text>
        <view class="cmp__track">
          <view class="cmp__bar cmp__bar--actual" :style="{ width: actualWidth, background: colorVar }" />
        </view>
        <text class="cmp__bar-value num">{{ actualText }}</text>
      </view>
      <view class="cmp__bar-row">
        <text class="cmp__bar-label">公示综合概率</text>
        <view class="cmp__track">
          <view class="cmp__bar cmp__bar--published" :style="{ width: publishedWidth, background: colorVar }" />
        </view>
        <text class="cmp__bar-value num cmp__bar-value--muted">{{ publishedText }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * RateCompareRow（统计页业务块）
 *
 * 一行 = 一个稀有度的「实际产出 vs 公示概率」对比，用**两条横向条形**表达。
 *
 * 为什么是两条条而不是一条带标记：
 *  - 两条条共享本行比例尺（以两者较大值为基准再留 15% 余量），长度差就是差异本身，
 *    不用去对刻度线；SSR 1.6% 这种小概率也不会缩成看不见的一根线；
 *  - 公示条固定用同一稀有度色 + 低不透明度："同色 = 同一档稀有度，实心 = 我的数据，
 *    半透明 = 官方口径"。7 套主题下都靠 `--rarity-*` 令牌换色，不写死任何色值。
 *
 * 偏差（pp）只做展示换算（次数/总数），不参与任何概率规则推导；公示值直接来自 U05
 * 的 `comprehensiveRate`（含保底综合概率），与概率公示页同一口径。
 */
import { computed } from 'vue'
import { rarityColorVar } from '@aichar/shared/domain'
import { formatRate } from '@aichar/shared/format'
import type { Rarity } from '@aichar/shared/types'

const props = defineProps<{
  label: string
  rarity: Rarity
  /** 实际产出次数（来自 U11 的 byRarity） */
  count: number
  /** 总抽数（来自 U11 的 totalDraws） */
  total: number
  /** 公示综合概率（0~1，来自 U05） */
  published: number
}>()

const colorVar = computed<string>(() => rarityColorVar(props.rarity))

const actual = computed<number>(() => (props.total > 0 ? props.count / props.total : 0))
const actualText = computed<string>(() => (props.total > 0 ? formatRate(actual.value) : '—'))
const publishedText = computed<string>(() => formatRate(props.published))

/** 本行比例尺：以两者较大值为基准，留 15% 余量；空数据时退化为一个极小数避免除零 */
const scale = computed<number>(() => Math.max(actual.value, props.published, 0.0001) * 1.15)

const actualWidth = computed<string>(() => `${Math.min(100, (actual.value / scale.value) * 100).toFixed(2)}%`)
const publishedWidth = computed<string>(() => `${Math.min(100, (props.published / scale.value) * 100).toFixed(2)}%`)

/** 偏差（百分点）：正数 = 高于公示口径 */
const diffPp = computed<number>(() => (actual.value - props.published) * 100)

const deltaClass = computed<string>(() => {
  if (props.total <= 0) return 'is-flat'
  if (diffPp.value > 0.01) return 'is-up'
  if (diffPp.value < -0.01) return 'is-down'
  return 'is-flat'
})

const deltaText = computed<string>(() => {
  if (props.total <= 0) return ''
  if (deltaClass.value === 'is-flat') return '与公示持平'
  const abs = Math.abs(diffPp.value).toFixed(2)
  return deltaClass.value === 'is-up' ? `高于公示 ${abs}pp` : `低于公示 ${abs}pp`
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.cmp {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  padding: var(--space-3) var(--space-3-5);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

/* SSR 这一行是本页技术卖点，给一层稀有度底色把视线拉过去 */
.cmp--r5 {
  border-color: var(--line-2);
  background: linear-gradient(100deg, var(--rarity-5-soft) 0%, var(--bg-card) 55%);
}

.cmp__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.cmp__title {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
}

.cmp__label {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  white-space: nowrap;
}

.cmp__count {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

/* 偏差胶囊：高于 = success，低于 = danger，持平 = 中性。差异一眼可见但不喊口号 */
.cmp__delta {
  flex: none;
  padding: var(--space-0-5) var(--space-2);
  border-radius: var(--radius-pill);
  border: var(--border-hairline) solid var(--line);
  font-size: var(--fx-2xs);
  font-weight: var(--fw-semibold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.cmp__delta.is-up {
  color: var(--success);
  background: var(--success-soft);
  border-color: var(--success-soft);
}

.cmp__delta.is-down {
  color: var(--danger);
  background: var(--danger-soft);
  border-color: var(--danger-soft);
}

.cmp__delta.is-flat {
  color: var(--text-3);
  background: var(--bg-input);
}

.cmp__bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.cmp__bar-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.cmp__bar-label {
  flex: none;
  /* 72px：中文标签列，保证两条轨道的起点严格对齐 */
  width: calc(var(--space-8) + var(--space-7));
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.cmp__track {
  flex: 1;
  min-width: 0;
  height: 9px;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  overflow: hidden;
}

.cmp__bar {
  height: 100%;
  border-radius: var(--radius-pill);
  transform-origin: left center;
  animation: cmp-bar-in var(--dur-slow) var(--ease-out) both;
}

/* 公示条：同一稀有度色、低不透明度 = "参考线"，不与实心条抢注意力 */
.cmp__bar--published {
  opacity: 0.45;
}

.cmp__bar-value {
  flex: none;
  min-width: calc(var(--space-8) + var(--space-4));
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-align: right;
}

.cmp__bar-value--muted {
  font-weight: var(--fw-medium);
  color: var(--text-3);
}

@keyframes cmp-bar-in {
  from {
    transform: scaleX(0);
  }

  to {
    transform: scaleX(1);
  }
}

@include bp.up(sm) {
  .cmp__bar-label {
    width: calc(var(--space-8) + var(--space-8) + var(--space-1)); // 84px
  }
}
</style>
