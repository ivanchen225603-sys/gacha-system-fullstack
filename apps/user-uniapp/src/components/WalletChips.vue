<template>
  <view class="wallet-chips">
    <aichar-chip label="钻石" :value="formatNumber(diamond)" icon="◆" />
    <aichar-chip label="抽卡券" :value="formatNumber(ticket)" icon="▤" />
    <aichar-chip label="今日免费" :value="free > 0 ? `${free} 次` : '已用完'" icon="✧" :active="free > 0" />
  </view>
</template>

<script setup lang="ts">
/**
 * WalletChips（D 组业务块，S4）
 *
 * 只用 `Chip` 拼装，不带任何取数逻辑——余额由页面从 `useUserStore().wallet` 传入，
 * 因此"余额显示"只有一处实现，4 个页面不会各写一遍格式。
 *
 * 定位：**只读资源条**，不是动作区。"今日免费"的"去用掉"动作在卡池卡片的 CTA 里，
 * 这里只报"还剩几次/已用完"，避免同一个动作在一屏里出现两个入口。
 * 因此标签字号压到 `--fx-xs`、颜色降为 `--text-3`，让数值成为视觉主体。
 */
import { formatNumber } from '@aichar/shared/format'

withDefaults(
  defineProps<{
    diamond: number
    ticket: number
    /** 今日剩余免费单抽次数 */
    free?: number
  }>(),
  { free: 0 },
)
</script>

<style scoped lang="scss">
@use '../styles/breakpoints.scss' as bp;

.wallet-chips {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1-5);
  min-width: 0;
}

.wallet-chips :deep(.aichar-chip) {
  min-height: 32px;
  padding: 0 var(--space-2-5);
  gap: var(--space-1-5);
  background: transparent;
}

.wallet-chips :deep(.aichar-chip__icon) {
  font-size: var(--fx-2xs);
}

.wallet-chips :deep(.aichar-chip__label) {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.wallet-chips :deep(.aichar-chip__value) {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
}

/* 免费次数是唯一会"变化"的值：可用时给强调底色，用完回到中性 */
.wallet-chips :deep(.aichar-chip.is-active) {
  background: var(--accent-soft);
}

.wallet-chips :deep(.aichar-chip.is-active .aichar-chip__label) {
  color: var(--accent);
}

@include bp.up(sm) {
  .wallet-chips {
    gap: var(--space-2);
  }
}
</style>
