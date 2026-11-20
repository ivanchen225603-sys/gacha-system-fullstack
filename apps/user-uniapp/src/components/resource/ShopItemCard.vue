<template>
  <view class="shop-item" :class="{ 'is-inactive': !item.enabled || limitReached }">
    <view class="shop-item__art" aria-hidden="true">
      <view class="shop-item__icon" :class="'ware-' + item.type">
        <text class="shop-item__icon-text">{{ artMarks[item.type] }}</text>
      </view>
    </view>

    <view class="shop-item__main">
      <view class="shop-item__title-row">
        <text class="shop-item__name">{{ item.name }}</text>
        <!-- 类型名已经出现在商品名里时不再重复放标签（"抽卡券 抽卡券"） -->
        <aichar-tag v-if="showTypeTag" :text="item.typeName" tone="info" />
      </view>

      <text v-if="item.desc" class="shop-item__desc">{{ item.desc }}</text>

      <view class="shop-item__meta">
        <text class="shop-item__meta-text num">{{ amountText }}</text>
        <text class="shop-item__meta-text">{{ item.stockText }}</text>
        <text v-if="item.perUserLimit > 0" class="shop-item__meta-text num">
          已兑 {{ item.boughtCount }}/{{ item.perUserLimit }}
        </text>
      </view>

      <!-- 失败态提前说清楚：余额不足 / 已达上限 / 未开放，都在点按之前就能看到原因 -->
      <text v-if="reason" class="shop-item__reason">{{ reason }}</text>
    </view>

    <view class="shop-item__side">
      <text class="shop-item__price num">{{ priceText }}</text>
      <aichar-button
        :type="canRedeem ? 'primary' : 'ghost'"
        size="sm"
        :disabled="!canRedeem || busy"
        :loading="busy"
        :label="buttonLabel"
        @click="onTap"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * ShopItemCard（资源域业务块，S7）
 *
 * 结构统一为「左图（类型首字图标） + 右文（名称/说明/元信息） + 右侧动作（价格 + 按钮）」，
 * 与任务卡 / 券卡同一套视觉语法：同样的图标位、同样的行距、同样的右侧动作区。
 *
 * 不可兑换（未开放 / 已兑满）时整体降权（`--opacity-inactive` 级别），
 * 但文字仍保持 `--text-1/2` —— 降权只降到"看起来不可点"，不会降到"看不清"。
 */
import { computed } from 'vue'

import { formatNumber } from '@aichar/shared/format'
import type { ShopItem } from '@aichar/shared/schema'

const props = withDefaults(
  defineProps<{
    item: ShopItem
    /** 当前星尘余额（用于提前判断"买不买得起"） */
    dust: number
    /** 该商品是否正在兑换（防重复提交的视觉反馈） */
    busy?: boolean
  }>(),
  { busy: false },
)

const emit = defineEmits<{ redeem: [itemId: string] }>()

const limitReached = computed<boolean>(
  () => props.item.perUserLimit > 0 && props.item.boughtCount >= props.item.perUserLimit,
)

const affordable = computed<boolean>(() => props.dust >= props.item.priceDust)

const canRedeem = computed<boolean>(
  () => props.item.enabled && !limitReached.value && affordable.value,
)

const showTypeTag = computed<boolean>(() => !props.item.name.includes(props.item.typeName))

const amountText = computed<string>(() => `每次获得 ×${formatNumber(props.item.amount)}`)

const priceText = computed<string>(() => `${formatNumber(props.item.priceDust)} 星尘`)

const buttonLabel = computed<string>(() => {
  if (!props.item.enabled) return '未开放'
  if (limitReached.value) return '已达上限'
  if (!affordable.value) return '星尘不足'
  return '兑换'
})

const reason = computed<string>(() => {
  // 按钮文案已经是"未开放"，再补一行同样的字只是噪音
  if (!props.item.enabled) return ''
  if (limitReached.value) return `已达兑换上限（${props.item.boughtCount}/${props.item.perUserLimit}）`
  // 按钮说"星尘不足"，这一行只补"还差多少"，两行不重复
  if (!affordable.value) {
    return `还差 ${formatNumber(props.item.priceDust - props.dust)} 星尘`
  }
  return ''
})

const artMarks: Record<number, string> = { 1: '✦', 2: '✺', 3: '✧', 4: '❖' }

function onTap(): void {
  if (!canRedeem.value || props.busy) return
  emit('redeem', props.item.itemId)
}
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.shop-item {
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.shop-item__art {
  display: grid;
  place-items: center;
  min-height: 78px;
  background: radial-gradient(ellipse, var(--accent-soft), transparent 72%);
}
.shop-item__art .shop-item__icon {
  transform: rotate(-9deg);
  border: 3px double var(--accent);
  box-shadow: var(--shadow-sm);
}
.shop-item__art .ware-1 { width: 60px; height: 34px; border-right-style: dashed; background: var(--success-soft); }
.shop-item__art .ware-2 { border-radius: 50%; background: var(--rarity-5-soft); }
.shop-item__art .ware-3 { transform: rotate(45deg); background: var(--rarity-3-soft); }
.shop-item__art .ware-4 { border-width: 5px; background: var(--rarity-4-soft); }

@media (hover: hover) {
  .shop-item:hover {
    border-color: var(--line-2);
    transform: translateY(-1px);
  }
}

.shop-item.is-inactive {
  opacity: 0.75;
}

.shop-item__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
}

.shop-item.is-inactive .shop-item__icon {
  background: var(--bg-input);
  border-color: var(--line);
}

.shop-item__icon-text {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.shop-item.is-inactive .shop-item__icon-text {
  color: var(--text-3);
}

.shop-item__main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-1);
}

.shop-item__title-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.shop-item__name {
  min-width: 0;
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.shop-item__desc {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.shop-item__meta {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}

.shop-item__meta-text {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.shop-item__reason {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--warning);
}

.shop-item__side {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--line);
  padding-top: var(--space-2);
  gap: var(--space-2);
  min-width: 0;
}

.shop-item__price {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.shop-item.is-inactive .shop-item__price {
  color: var(--text-3);
}

/* 移动端：卡片动作是主交互，按钮热区补到 44px（sm 尺寸视觉不变，只加高） */
@include bp.down(md) {
  .shop-item__side :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
