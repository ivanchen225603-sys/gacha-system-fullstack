<template>
  <view class="ledger-row">
    <view class="ledger-row__icon" aria-hidden="true">
      <text class="ledger-row__icon-text">{{ iconText }}</text>
    </view>

    <view class="ledger-row__main">
      <view class="ledger-row__title-row">
        <text class="ledger-row__title">{{ item.bizTypeName }}</text>
        <text class="ledger-row__amount num" :class="amountClass">{{ amountText }}</text>
      </view>

      <view class="ledger-row__meta-row">
        <text class="ledger-row__time num">{{ timeText }}</text>
        <text class="ledger-row__balance num">余额 {{ balanceText }}</text>
      </view>

      <text v-if="item.remark" class="ledger-row__remark">{{ item.remark }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * LedgerRow（资源域业务块，S7）
 *
 * ★ 配色按 `05-visual-design-spec` §4.4 的**正绿负红**：
 *   增加 → `--success`（绿）、减少 → `--danger`（红）。
 *   颜色令牌本身没有语义倾向，语义由这一处映射决定，所以映射写在组件里并标注理由，
 *   页面与 store 都不用再关心配色。
 *
 * ★ 类型图标按**枚举 key**（`bizType`）映射符号，不按中文文案匹配：
 *   后台改文案（"任务奖励" → "活动奖励"）时图标不会失配。
 *
 * 币种名（`currencyName`）与业务类型名（`bizTypeName`）都直接用服务端下发的文案，
 * 前端不维护翻译表（U17 契约里就是这么约定的）。
 */
import { computed } from 'vue'
import { formatClock, formatDateTime, formatNumber, formatSigned } from '@aichar/shared/format'
import type { LedgerItem } from '@aichar/shared/schema'

const props = withDefaults(
  defineProps<{
    item: LedgerItem
    /**
     * 是否显示完整日期。
     * 流水页已按日分组（日期在组头上），行内只留时刻；钱包页的摘要没有分组，保留完整日期。
     */
    showDate?: boolean
  }>(),
  { showDate: true },
)

/** 业务类型 → 符号。键是契约枚举值，不是中文文案（见文件头注释）。 */
const BIZ_ICON: Record<string, string> = {
  draw: '◈',
  convert: '◇',
  task: '✓',
  shop: '▣',
  compensation: '✚',
  gift: '✦',
  free: '✧',
}

const isGain = computed<boolean>(() => props.item.changeAmount > 0)
const isLoss = computed<boolean>(() => props.item.changeAmount < 0)

const iconText = computed<string>(() => BIZ_ICON[props.item.bizType] ?? '·')

const amountClass = computed<string>(() => {
  if (isGain.value) return 'is-up'
  if (isLoss.value) return 'is-down'
  return ''
})

/** 带正负号：+88 / -1600（`formatSigned` 只在有变动时带符号） */
const amountText = computed<string>(() => `${props.item.currencyName} ${formatSigned(props.item.changeAmount)}`)

const balanceText = computed<string>(() => formatNumber(props.item.balanceAfter))

const timeText = computed<string>(() =>
  props.showDate ? formatDateTime(props.item.createdAt) : formatClock(props.item.createdAt),
)
</script>

<style scoped lang="scss">
.ledger-row {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

/* 最后一行不再画分割线：否则容器底边会出现"双线" */
.ledger-row:last-child {
  border-bottom: none;
}

.ledger-row__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin-top: 1px;
  flex: none;
  border-radius: var(--radius-sm);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.ledger-row__icon-text {
  font-size: var(--fx-sm);
  line-height: 1;
  color: var(--text-2);
}

.ledger-row__main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-0-5);
}

.ledger-row__title-row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
}

.ledger-row__title {
  min-width: 0;
  font-size: var(--fx-base);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.ledger-row__amount {
  flex: none;
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

/* 正数（收入）→ 绿；负数（支出）→ 红。理由见组件头注释。 */
.ledger-row__amount.is-up {
  color: var(--success);
}

.ledger-row__amount.is-down {
  color: var(--danger);
}

.ledger-row__meta-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}

.ledger-row__time,
.ledger-row__balance {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.ledger-row__balance {
  margin-left: auto;
}

.ledger-row__remark {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}
</style>
