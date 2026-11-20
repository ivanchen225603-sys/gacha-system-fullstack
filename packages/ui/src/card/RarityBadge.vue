<template>
  <!-- dots：★★★ 点阵；label：R / SR / SSR 文字徽标 -->
  <view class="aichar-rarity" :class="[`aichar-rarity--${variant}`, `aichar-rarity--r${rarity}`]">
    <text v-if="variant === 'dots'" class="aichar-rarity__dots">{{ dots }}</text>
    <text v-else class="aichar-rarity__label">{{ text }}</text>
    <text v-if="showText && variant === 'dots'" class="aichar-rarity__text">{{ text }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * RarityBadge（C 组，02 §2.4）
 *
 * 两个变体：
 *  - `dots`：星级点阵（卡面右下角），可选附带 R/SR/SSR 文字
 *  - `label`：文字徽标（列表页标签位）
 *
 * 颜色只来自 `--rarity-2/3/4/5`（`rarityColorVar()` 返回的就是变量引用，不含色值），
 * 组件里没有任何 if (rarity === 5) 的硬编码色。
 */
import { computed } from 'vue'
import { rarityLabel, rarityStars } from '@aichar/shared/domain'
import type { Rarity } from '@aichar/shared/types'

const props = withDefaults(
  defineProps<{
    rarity: Rarity
    variant?: 'dots' | 'label'
    showText?: boolean
  }>(),
  { variant: 'dots', showText: false },
)

const dots = computed<string>(() => rarityStars(props.rarity))
const text = computed<string>(() => rarityLabel(props.rarity))
</script>

<style scoped lang="scss">
.aichar-rarity {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.aichar-rarity__dots,
.aichar-rarity__label,
.aichar-rarity__text {
  font-weight: var(--fw-bold);
  line-height: 1;
}

.aichar-rarity__dots {
  font-size: var(--fx-sm);
  letter-spacing: -1px;
}

.aichar-rarity__text {
  font-size: var(--fx-xs);
  opacity: 0.85;
}

.aichar-rarity__label {
  padding: 1px var(--space-1);
  font-size: var(--fx-xs);
  border-radius: var(--radius-xs);
  background: var(--bg-3);
}

.aichar-rarity--r2 {
  color: var(--rarity-2);
}

.aichar-rarity--r3 {
  color: var(--rarity-3);
}

.aichar-rarity--r4 {
  color: var(--rarity-4);
}

.aichar-rarity--r5 {
  color: var(--rarity-5);
}
</style>
