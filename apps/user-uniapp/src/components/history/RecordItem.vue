<template>
  <view
    class="rec"
    :class="[`rec--r${record.rarity}`, { 'is-ssr': record.rarity >= RARITY.SSR, 'is-sr': record.rarity === RARITY.SR }]"
    :style="{ borderLeftColor: rarityColorVar(record.rarity) }"
    hover-class="is-pressed"
    @tap.stop="onOpen"
    @click.stop="onOpen"
  >
    <!-- 左侧色块：记录里没有卡面图（U09 只给展示事实），所以用稀有度令牌做底 + 稀有度字标 -->
    <view
      class="rec__face"
      :style="{ background: rarityBgVar(record.rarity), borderColor: rarityColorVar(record.rarity) }"
    >
      <text class="rec__face-text" :style="{ color: rarityColorVar(record.rarity) }">
        {{ rarityLabel(record.rarity) }}
      </text>
    </view>

    <view class="rec__main">
      <view class="rec__line">
        <text class="rec__name">{{ record.cardName }}</text>
        <aichar-tag v-if="record.isNew" text="新" tone="new" size="sm" />
        <aichar-tag v-if="record.isUp" text="UP" tone="up" size="sm" />
        <aichar-tag v-if="pityLabel" :text="pityLabel" tone="info" size="sm" />
      </view>

      <!-- 第二行：时间 + 该批第 N 抽（等宽，扫读时数字对齐；窄屏整段换行不拆开） -->
      <view class="rec__meta">
        <text class="rec__meta-text num">{{ timeText }}</text>
        <view class="rec__meta-group">
          <text class="rec__meta-dot" aria-hidden="true">·</text>
          <text class="rec__meta-text rec__meta-text--seq num">该批第 {{ record.seq }} 抽</text>
        </view>
      </view>

      <!-- 第三行：卡池（同一批记录里通常重复，所以压到最弱） -->
      <text class="rec__pool">{{ record.poolName }}</text>
    </view>

    <!-- 桌面/平板：右侧补一排稀有度星标，把 760px 宽行里的空白用信息填掉 -->
    <text class="rec__stars" :style="{ color: rarityColorVar(record.rarity) }" aria-hidden="true">
      {{ rarityStars(record.rarity) }}
    </text>

    <view
      class="rec__inspect"
      hover-class="is-pressed"
      role="button"
      aria-label="核验这条记录"
      @tap.stop="onInspect"
      @click.stop="onInspect"
    >
      <text class="rec__inspect-text">核验</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * RecordItem（记录域业务块）
 *
 * 只渲染 U09 下发的展示事实（卡名/稀有度/是否新/是否 UP/是否保底触发/批次序号/时间）。
 *
 * 布局取"一行三列"而不是卡片网格：
 *  - 左 3px 稀有度色条 + 稀有度色块，扫一列就能看出"这一批出了几张金色"；
 *  - 中列三行信息（卡名 / 时间 + 该批第 N 抽 / 卡池），数字全部等宽；
 *  - 右列「核验」是独立可点区域，热区 44×44（整行点击进批次详情，两个动作互不误触）。
 *
 * 注意：SSR 行不再用 `--glow-5` 发光——记录列表可能同时出现多张 SSR，
 * 一屏超过 2 个发光元素就失去重点（设计规范 §1.2 L3 规则）。
 */
import { computed } from 'vue'

import { rarityBgVar, rarityColorVar, rarityLabel, rarityStars } from '@aichar/shared/domain'
import { RARITY } from '@aichar/shared/types'
import { formatDateTime } from '@aichar/shared/format'
import { pityTriggerLabel } from '@/components/draw/pityLabels'
import type { DrawRecordItem } from '@/api'

const props = defineProps<{ record: DrawRecordItem }>()
const emit = defineEmits<{ open: [record: DrawRecordItem]; inspect: [record: DrawRecordItem] }>()

const pityLabel = computed<string>(() => pityTriggerLabel(props.record.pityType))
const timeText = computed<string>(() => formatDateTime(props.record.createdAt))

let lastTapAt = 0

function onOpen(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('open', props.record)
}

function onInspect(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('inspect', props.record)
}
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.rec {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2-5) var(--space-3) var(--space-2-5) var(--space-3-5);
  /* 左侧 4px 为稀有度色条（颜色由 inline style 注入，主题切换自动跟随） */
  border: var(--border-hairline) solid var(--line);
  border-left: var(--space-1) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}

@include bp.up(sm) {
  .rec {
    gap: var(--space-3-5);
    padding-right: var(--space-4);
  }
}

.rec.is-pressed,
.rec:active {
  transform: scale(0.995);
  background: var(--bg-2);
}

/* SSR / SR 只加描边层次，不再发光（见组件注释） */
.rec.is-ssr {
  border-top-color: var(--rarity-5-soft);
  border-right-color: var(--rarity-5-soft);
  border-bottom-color: var(--rarity-5-soft);
}

.rec.is-sr {
  border-top-color: var(--rarity-4-soft);
  border-right-color: var(--rarity-4-soft);
  border-bottom-color: var(--rarity-4-soft);
}

@include bp.up(sm) {
  .rec--r5 {
    background: linear-gradient(90deg, var(--rarity-5-soft) 0%, var(--bg-card) 42%);
  }
}

.rec__face {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: calc(var(--space-8) + var(--space-1-5)); // 46px
  height: calc(var(--space-8) + var(--space-1-5));
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-md);
}

.rec__face-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  letter-spacing: 0.02em;
}

.rec__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  flex: 1;
  min-width: 0;
}

.rec__line {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  min-width: 0;
}

.rec__name {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

/* 只有 SSR / SR 用稀有度色写卡名：R / N 的令牌色偏暗，做正文色会读不清 */
.rec--r5 .rec__name {
  color: var(--rarity-5);
}

.rec--r4 .rec__name {
  color: var(--rarity-4);
}

.rec__stars {
  display: none;
  flex: none;
  font-size: var(--fx-xs);
  letter-spacing: -1px;
  white-space: nowrap;
}

@include bp.up(sm) {
  .rec__stars {
    display: block;
  }
}

.rec__meta {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1);
  min-width: 0;
}

/* "· 该批第 N 抽" 作为一组参与换行，避免窄屏上把分隔点留在行尾 */
.rec__meta-group {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1);
  flex: none;
}

.rec__meta-text {
  font-size: var(--fx-xs);
  color: var(--text-2);
  white-space: nowrap;
}

.rec__meta-text--seq {
  color: var(--text-3);
}

.rec__meta-dot {
  font-size: var(--fx-xs);
  line-height: 1;
  color: var(--text-3);
}

.rec__pool {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 核验：44×44 触控热区（视觉是胶囊，热区撑满） */
.rec__inspect {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--space-8) + var(--space-1)); // 44px
  min-height: calc(var(--space-8) + var(--space-1));
  padding: 0 var(--space-2-5);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.rec__inspect-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--text-2);
  white-space: nowrap;
}

.rec__inspect.is-pressed,
.rec__inspect:active {
  background: var(--bg-hover);
  transform: scale(0.96);
}

@media (hover: hover) {
  .rec:hover {
    background: var(--bg-2);
    border-top-color: var(--line-2);
    border-right-color: var(--line-2);
    border-bottom-color: var(--line-2);
    transform: translateY(-1px);
  }

  .rec__inspect:hover {
    background: var(--bg-hover);
    border-color: var(--accent);
  }

  .rec__inspect:hover .rec__inspect-text {
    color: var(--accent);
  }
}

@include bp.up(md) {
  .rec__name {
    font-size: var(--fx-md);
  }
}
</style>
