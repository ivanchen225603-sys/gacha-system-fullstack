<template>
  <view class="currency-bar">
    <aichar-chip
      v-for="entry in entries"
      :key="entry.key"
      :label="entry.label"
      :value="entry.value"
      :icon="entry.icon"
      :active="entry.active"
    />
  </view>
</template>

<script setup lang="ts">
/**
 * CurrencyBar（资源域业务块，S7）
 *
 * 为什么不用 `WalletChips`：那个组件固定"钻石 / 抽卡券 / 今日免费"三项，
 * 而商店的计价币种是**星尘**（U22 `priceDust`）。资源域四页都需要同时看到三种货币，
 * 所以在资源域内单独做一个可配置的条，不去改 `WalletChips`（它属于抽卡链路，改动会波及别的域）。
 *
 * 币种名称一律取 `CURRENCY_LABEL`，不在组件里重写"钻石/抽卡券/星尘"这三个字面量，
 * 避免以后币种改名时这里漏改。
 */
import { computed } from 'vue'

import { formatNumber } from '@aichar/shared/format'
import { CURRENCY, CURRENCY_LABEL } from '@aichar/shared/types'

type HighlightKey = 'diamond' | 'ticket' | 'dust' | ''

interface CurrencyEntry {
  key: string
  label: string
  value: string
  icon: string
  active: boolean
}

const props = withDefaults(
  defineProps<{
    diamond: number
    ticket: number
    dust?: number
    /** 今日剩余免费单抽次数 */
    free?: number
    /** 高亮当前页面的计价/主导币种（纯视觉，不改变数值语义） */
    highlight?: HighlightKey
    /** 是否显示"今日免费"项（流水页这类与免费次数无关的页面可关掉） */
    showFree?: boolean
    /** 是否显示星尘（抽卡券场景里星尘是噪音，可关掉） */
    showDust?: boolean
  }>(),
  { dust: 0, free: 0, highlight: '', showFree: true, showDust: true },
)

const entries = computed<CurrencyEntry[]>(() => {
  const list: CurrencyEntry[] = [
    {
      key: 'diamond',
      label: CURRENCY_LABEL[CURRENCY.DIAMOND],
      value: formatNumber(props.diamond),
      icon: '◆',
      active: props.highlight === 'diamond',
    },
    {
      key: 'ticket',
      label: CURRENCY_LABEL[CURRENCY.TICKET],
      value: formatNumber(props.ticket),
      icon: '▤',
      active: props.highlight === 'ticket',
    },
  ]

  if (props.showDust) {
    list.push({
      key: 'dust',
      label: CURRENCY_LABEL[CURRENCY.DUST],
      value: formatNumber(props.dust),
      icon: '✦',
      active: props.highlight === 'dust',
    })
  }

  if (props.showFree) {
    list.push({
      key: 'free',
      label: '今日免费',
      value: props.free > 0 ? `${props.free} 次` : '已用完',
      icon: '✧',
      // 免费次数不是需要高亮的计价币种，只在有余额时给一点点强调
      active: false,
    })
  }

  return list
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.currency-bar {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/* 触控端（< md）把 chip 的热区补到 44px：视觉字号不变，只加高可点区域 */
@include bp.down(md) {
  .currency-bar :deep(.aichar-chip) {
    min-height: 44px;
  }
}
</style>
