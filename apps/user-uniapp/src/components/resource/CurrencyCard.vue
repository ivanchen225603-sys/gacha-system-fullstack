<template>
  <view class="currency-card" :class="`currency-card--${tone}`">
    <view class="currency-card__top">
      <view class="currency-card__badge" aria-hidden="true">
        <text class="currency-card__icon">{{ icon }}</text>
      </view>
      <text class="currency-card__label">{{ label }}</text>
    </view>
    <text class="currency-card__value num">{{ value }}</text>
    <text v-if="note" class="currency-card__note">{{ note }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * CurrencyCard（资源域业务块，S7）
 *
 * 钱包页的"一种货币一张卡"。之所以单独拆出来：三种币种**语义不能混**
 * （钻石 / 抽卡券 / 星尘各有独立来源与用途），用一张卡一个语义块，
 * 比把三个数字塞进同一行更能避免"看起来可以互相换算"的错觉。
 * 组件本身不含任何取数逻辑，数值与说明都由页面从接口数据派生后传入。
 *
 * ★ `tone` 只做**视觉分区**（顶部色条 + 图标底色），不改数值语义：
 *   三张卡结构完全一致（同 padding / 同字阶 / 同圆角），只有主色不同，
 *   这样七个主题下都成立 —— 主色全部取自 `--rarity-* / --accent` 令牌，
 *   没有任何写死的金色/紫色。
 */
type CurrencyTone = 'diamond' | 'ticket' | 'dust'

withDefaults(
  defineProps<{
    label: string
    /** 已经格式化好的数值文本（含单位/次数），组件不再做数字格式化 */
    value: string
    /** 该币种的来源与用途说明（由页面传入，避免组件里写业务文案） */
    note?: string
    icon?: string
    /** 币种主色（纯视觉，不参与任何计算） */
    tone?: CurrencyTone
  }>(),
  { note: '', icon: '◇', tone: 'ticket' },
)
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.currency-card {
  /* 默认主色 = 抽卡券（accent）；另外两个币种在下方覆盖 */
  --currency-tone: var(--accent);
  --currency-tone-soft: var(--accent-soft);

  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-top: 2px solid var(--currency-tone);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.currency-card--diamond {
  --currency-tone: var(--rarity-5);
  --currency-tone-soft: var(--rarity-5-soft);
}

.currency-card--dust {
  --currency-tone: var(--rarity-4);
  --currency-tone-soft: var(--rarity-4-soft);
}

.currency-card__top {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.currency-card__badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: var(--radius-sm);
  background: var(--currency-tone-soft);
  border: var(--border-hairline) solid var(--currency-tone);
}

.currency-card__icon {
  font-size: var(--fx-sm);
  line-height: 1;
  color: var(--currency-tone);
}

.currency-card__label {
  min-width: 0;
  font-size: var(--fx-xs);
  line-height: var(--lh-tight);
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.currency-card__value {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.currency-card__note {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

/* 移动端三张卡同排：数值降一档、说明文字让位（说明在"关于充值"里另有完整版） */
@include bp.down(sm) {
  .currency-card {
    padding: var(--space-2-5);
    gap: var(--space-1-5);
  }

  /* 320 宽时一张卡只剩 ~70px 内容宽：徽标与间距各缩一号，币种名才不会被省略号吃掉 */
  .currency-card__badge {
    width: 24px;
    height: 24px;
  }

  .currency-card__top {
    gap: var(--space-1-5);
  }

  .currency-card__icon {
    font-size: var(--fx-xs);
  }

  .currency-card__value {
    font-size: var(--fx-lg);
  }

  .currency-card__note {
    display: none;
  }
}
</style>
