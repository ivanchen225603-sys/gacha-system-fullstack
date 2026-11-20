<template>
  <view class="rate">
    <view
      v-for="row in rates"
      :key="row.rarity"
      class="rate__row"
      :class="`rate__row--r${row.rarity}`"
    >
      <!-- 左侧稀有度色条：颜色即信息，SSR/SR/R/N 一眼分档（合规页不能只靠文字区分） -->
      <view class="rate__rail" :style="{ background: rarityColorVar(row.rarity) }" aria-hidden="true" />

      <view class="rate__body">
        <view class="rate__head">
          <text class="rate__label" :style="{ color: rarityColorVar(row.rarity) }">{{ row.label }}</text>
          <text class="rate__stars" :style="{ color: rarityColorVar(row.rarity) }" aria-hidden="true">
            {{ rarityStars(row.rarity) }}
          </text>
        </view>

        <view class="rate__values">
          <view class="rate__cell">
            <text class="rate__cell-label">单抽基础概率</text>
            <text class="rate__cell-value rate__cell-value--base num">{{ formatRate(row.baseRate) }}</text>
          </view>
          <view class="rate__cell rate__cell--comp">
            <text class="rate__cell-label">含保底综合概率</text>
            <text
              class="rate__cell-value rate__cell-value--comp num"
              :style="{ color: rarityColorVar(row.rarity) }"
            >
              {{ formatRate(row.comprehensiveRate) }}
            </text>
          </view>
        </view>

        <view class="rate__pity">
          <text class="rate__pity-icon" aria-hidden="true">✦</text>
          <text class="rate__pity-text">{{ row.pityNote || '按基础概率随机产出' }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * RateTable（合规域业务块）
 *
 * 这一块是"合规核心页里的核心表格"，只做三件事：
 *  1. **颜色即分档**：每行左侧一条稀有度色条（SSR 金 / SR 紫铜 / R / N），
 *     不依赖读文字就能分清四档——合规页最常见的误读是"把综合概率当成基础概率"，
 *     所以两列数字必须**同时**出现，且"含保底综合概率"用稀有度色放大；
 *  2. **数字等宽**：概率列 `.num`，同列上下位数对齐（0.600% / 13.000% 不会跳动）；
 *  3. **不出现横向表格**：四档用卡片纵向排（桌面两列网格），320px 下也不会横向溢出，
 *     因为这里从来没有真正的 `<table>`——小程序 WXSS 也没有 table 布局可选。
 *
 * 数据全部来自 U05 `rarityRates`，组件不做任何概率换算。
 */
import { rarityColorVar, rarityStars } from '@aichar/shared/domain'
import { formatRate } from '@aichar/shared/format'
import type { PoolRates } from '@/api'

defineProps<{ rates: PoolRates['rarityRates'] }>()
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.rate {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-2-5);
}

@include bp.up(md) {
  .rate {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.rate__row {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  overflow: hidden;
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

/* 色条压在最左，不占正文宽度（靠 overflow hidden 收掉圆角外的直角） */
.rate__rail {
  flex: none;
  width: var(--space-1-5);
}

.rate__row--r5 {
  border-color: var(--rarity-5);
  background: linear-gradient(100deg, var(--rarity-5-soft) 0%, var(--bg-card) 58%);
}

.rate__row--r4 {
  border-color: var(--line-2);
  background: linear-gradient(100deg, var(--rarity-4-soft) 0%, var(--bg-card) 58%);
}

.rate__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  flex: 1;
  min-width: 0;
  padding: var(--space-3) var(--space-3-5);
}

.rate__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.rate__label {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rate__stars {
  flex: none;
  font-size: var(--fx-xs);
  letter-spacing: -1px;
  white-space: nowrap;
}

.rate__values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
  padding: var(--space-2-5) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
}

.rate__cell {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.rate__cell--comp {
  padding-left: var(--space-2-5);
  border-left: var(--border-hairline) solid var(--line);
}

.rate__cell-label {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

.rate__cell-value {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
}

.rate__cell-value--base {
  color: var(--text-2);
}

.rate__cell-value--comp {
  font-size: var(--fx-xl);
}

/* 口径说明：长句必须 1.8 行距，否则合规页最难读的一段会糊成一片 */
.rate__pity {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-1-5);
  padding-top: var(--space-2-5);
  border-top: var(--border-hairline) solid var(--line);
}

.rate__pity-icon {
  flex: none;
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--accent);
}

.rate__pity-text {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--text-2);
}
</style>
