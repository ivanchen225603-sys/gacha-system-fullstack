<template>
  <view class="aichar-pity" :class="{ 'is-closed': pity.closed, 'is-up-ready': pity.upReady, 'is-soft': pity.softActive }">
    <view class="aichar-pity__head">
      <text class="aichar-pity__title">{{ title }}</text>
      <text class="aichar-pity__left">{{ leftText }}</text>
    </view>

    <!-- 主线：5 星硬保底进度（含第 74 抽软保底刻度线，宽度用百分比 → 三端一致） -->
    <view class="aichar-pity__track">
      <view class="aichar-pity__fill" :class="{ 'is-soft': pity.softActive }" :style="fillStyle" />
      <view v-if="softTickLeft" class="aichar-pity__tick" :style="{ left: softTickLeft }" />
    </view>

    <!-- 副线：间隔保底（每 srInterval 抽必出 ≥SR） -->
    <view class="aichar-pity__sub">
      <text class="aichar-pity__sub-text">{{ intervalText }}</text>
      <view class="aichar-pity__mini">
        <view class="aichar-pity__mini-fill" :style="miniStyle" />
      </view>
    </view>

    <view class="aichar-pity__tags">
      <view v-if="pity.upReady" class="aichar-pity__tag aichar-pity__tag--up">
        <text class="aichar-pity__tag-text">✦ 下次 5 星必为 UP</text>
      </view>
      <view v-if="pity.softActive" class="aichar-pity__tag aichar-pity__tag--soft">
        <text class="aichar-pity__tag-text">已进入概率提升区间</text>
      </view>
      <view v-if="pity.closed" class="aichar-pity__tag aichar-pity__tag--closed">
        <text class="aichar-pity__tag-text">该池已关闭</text>
      </view>
      <text v-if="pity.totalLimit > 0" class="aichar-pity__limit">
        已抽 {{ pity.usedCount }}/{{ pity.totalLimit }}
      </text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * PityBar（C 组，02 §2.4）
 *
 * **只渲染服务端算好的数字**（01 §4.4）：组件不做任何概率推算。
 */
import { computed } from 'vue'
import type { PityView } from './types.js'

const props = defineProps<{
  pity: PityView
  /** 卡池名（可选，用于标题前缀） */
  poolName?: string
}>()

const title = computed<string>(() => {
  const prefix = props.poolName ? `${props.poolName} · ` : ''
  return `${prefix}保底进度 · 已垫 ${props.pity.sinceLastSsr} 抽`
})

const leftText = computed<string>(() => {
  const left = Math.max(0, props.pity.hardAt - props.pity.sinceLastSsr)
  return left <= 0 ? '下一抽必出 5 星' : `距 5 星硬保底 ${left} 抽`
})

const intervalText = computed<string>(() => {
  const left = Math.max(0, props.pity.srInterval - props.pity.sinceLastSrAbove)
  const minLabel = props.pity.srIntervalMinRarity >= 5 ? 'SSR' : 'SR'
  return left <= 0 ? `下一抽必出 ${minLabel} 及以上` : `距 ${minLabel} 间隔保底 ${left} 抽`
})

/** 主线百分比：硬保底进度（0~100） */
const fillStyle = computed<Record<string, string>>(() => {
  const total = props.pity.hardAt > 0 ? props.pity.hardAt : 1
  const percent = Math.min(100, Math.max(0, (props.pity.sinceLastSsr / total) * 100))
  return { width: `${percent.toFixed(2)}%` }
})

/** 软保底刻度线位置（例如 74/90 = 82.22%）：只做刻度标记，不算概率 */
const softTickLeft = computed<string>(() => {
  const hard = props.pity.hardAt
  const soft = props.pity.softStartAt
  if (!hard || !soft || soft <= 0 || soft >= hard) return ''
  return `${((soft / hard) * 100).toFixed(2)}%`
})

/** 副线百分比：间隔保底进度（0~100） */
const miniStyle = computed<Record<string, string>>(() => {
  const total = props.pity.srInterval > 0 ? props.pity.srInterval : 1
  const percent = Math.min(100, Math.max(0, (props.pity.sinceLastSrAbove / total) * 100))
  return { width: `${percent.toFixed(2)}%` }
})
</script>

<style scoped lang="scss">
.aichar-pity {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  border: var(--border-hairline) solid var(--line);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.aichar-pity.is-up-ready {
  border-color: var(--rarity-5);
}

.aichar-pity.is-soft {
  border-color: var(--warning);
}

.aichar-pity.is-closed {
  opacity: 0.6;
}

.aichar-pity__head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
}

.aichar-pity__title {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.aichar-pity__left {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  font-variant-numeric: tabular-nums;
  color: var(--accent);
}

.aichar-pity__track {
  position: relative;
  height: 9px;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.aichar-pity__fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  /**
   * 这里原来有一行 `box-shadow: var(--glow)`，但父级 `.aichar-pity__track`
   * 是 `overflow: hidden`，9px 高的轨道把 32px 的光晕全裁掉了 —— 写了等于没写。
   * 进度条本身用 `--grad-btn` 已经够亮，直接去掉，不留死代码。
   */
  transition: width var(--dur-base) var(--ease-out);
}

.aichar-pity__fill.is-soft {
  background: var(--warning);
}

.aichar-pity__tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--line-2);
  pointer-events: none;
}

.aichar-pity__sub {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.aichar-pity__sub-text {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.aichar-pity__mini {
  flex: 1;
  height: 4px;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--bg-input);
}

.aichar-pity__mini-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--rarity-4);
  transition: width var(--dur-base) var(--ease-out);
}

.aichar-pity__tags {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.aichar-pity__tag {
  padding: 2px var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.aichar-pity__tag--up {
  background: var(--rarity-5-soft);
  border-color: var(--rarity-5);
}

.aichar-pity__tag--soft {
  background: var(--warning-soft);
  border-color: var(--warning);
}

.aichar-pity__tag--closed {
  background: var(--danger-soft);
  border-color: var(--danger);
}

.aichar-pity__tag-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

.aichar-pity__tag--up .aichar-pity__tag-text {
  color: var(--rarity-5);
}

.aichar-pity__tag--soft .aichar-pity__tag-text {
  color: var(--warning);
}

.aichar-pity__tag--closed .aichar-pity__tag-text {
  color: var(--danger);
}

.aichar-pity__limit {
  margin-left: auto;
  font-size: var(--fx-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
</style>
