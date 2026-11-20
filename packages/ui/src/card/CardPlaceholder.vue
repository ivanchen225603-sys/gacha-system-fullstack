<template>
  <!--
    抽象几何卡面（D12 / 01 §1.6.1）：
    纹样来自 design-tokens 的 .aichar-card--{style}（纯 CSS 渐变，零网络请求），
    card.color 通过 --card-main 注入，稀有度底色来自 --rarity-*-bg。
    ★ 刻意**不含任何题材轮廓**（原型 carSVG 的车轮/车窗/车身已全部移除）：
      这里只有"内嵌画框 + 同心星轨 + 斜向光带 + 几何圣徽"，换题材不需要改组件，
      且总 DOM 节点 = 7 个（严格满足 ≤20 节点硬指标）。
  -->
  <view class="aichar-card aichar-card__ph" :class="[styleClass, rarityClass, sizeClass]" :style="cssVars">
    <view class="aichar-card__pattern" />
    <view class="aichar-card__halo" />
    <view class="aichar-card__orbit" />
    <view class="aichar-card__glyph" />
    <view class="aichar-card__beam" />
    <text v-if="caption" class="aichar-card__caption">{{ caption }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * CardPlaceholder（C 组，02 §2.4）
 *
 * 纯 CSS 几何构图：无 SVG 文件、无网络请求、单卡 DOM = 7 个节点（≤20 硬指标）。
 * `style` 是 7 种模板（silver/bronze/gold/sea/god/goddess/hades），只决定纹样；
 * `color` 只决定主色（写进 `--card-main`），两者正交，运营配卡不用改代码。
 */
import { computed } from 'vue'
import { CardStyleSchema, type CardStyle, type Rarity } from '@aichar/shared/types'
import type { CardSize } from './types.js'

const props = withDefaults(
  defineProps<{
    cardStyle?: CardStyle
    /** 卡牌主色（hex 由服务端下发，这里只转成 CSS 变量，组件本身不写字面色） */
    color?: string
    rarity?: Rarity
    size?: CardSize
    /** 卡面中央的短符号（一般传卡名首字），不传则不渲染 */
    caption?: string
  }>(),
  {
    cardStyle: 'silver',
    color: '',
    rarity: 3,
    size: 'md',
    caption: '',
  },
)

/** 非法 style 一律回落 silver，避免出现"没有纹样"的空白卡 */
const styleClass = computed<string>(() => {
  const parsed = CardStyleSchema.safeParse(props.cardStyle)
  return `aichar-card--${parsed.success ? parsed.data : 'silver'}`
})

const rarityClass = computed<string>(() => `aichar-card--r${props.rarity}`)
const sizeClass = computed<string>(() => `aichar-card__ph--${props.size}`)

const cssVars = computed<Record<string, string>>(() => ({
  '--card-main': props.color || 'var(--accent)',
}))
</script>

<style scoped lang="scss">
.aichar-card__ph {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-width: var(--card-w);
  min-height: var(--card-h);
  flex: none;
}

.aichar-card__ph--sm {
  --card-w: 64px;
  --card-h: 88px;
  --card-glyph: 22px;
}

.aichar-card__ph--md {
  --card-w: 96px;
  --card-h: 132px;
  --card-glyph: 32px;
}

.aichar-card__ph--lg {
  --card-w: 140px;
  --card-h: 192px;
  --card-glyph: 48px;
}

/* 内嵌塔罗细线框 + 中心柔光晕 */
.aichar-card__halo {
  position: absolute;
  inset: 5px;
  border: var(--border-hairline) solid var(--line-2);
  border-radius: calc(var(--radius-md) - 3px);
  background: radial-gradient(circle at 50% 42%, var(--accent-soft), transparent 72%);
  opacity: 0.75;
  pointer-events: none;
  z-index: 1;
}

.aichar-card--r5 .aichar-card__halo {
  border-color: var(--rarity-5);
  background: radial-gradient(circle at 50% 42%, var(--rarity-5-soft), transparent 75%);
  opacity: 0.9;
}

.aichar-card--r4 .aichar-card__halo {
  border-color: var(--rarity-4);
  background: radial-gradient(circle at 50% 42%, var(--rarity-4-soft), transparent 75%);
  opacity: 0.85;
}

/* 同心星轨：双层几何环（用伪元素叠加内环，不增加额外 DOM 节点） */
.aichar-card__orbit {
  position: absolute;
  width: calc(var(--card-glyph) * 2.35);
  height: calc(var(--card-glyph) * 2.35);
  border: 1px solid var(--card-main);
  border-radius: 50%;
  opacity: 0.55;
  z-index: 1;
}

.aichar-card__orbit::after {
  content: '';
  position: absolute;
  inset: 16%;
  border: 1px dashed var(--card-main);
  border-radius: 50%;
  opacity: 0.65;
}

/* 几何主体：八角星芒感菱形圣徽 */
.aichar-card__glyph {
  position: relative;
  width: var(--card-glyph);
  height: var(--card-glyph);
  transform: rotate(45deg);
  border-radius: calc(var(--radius-xs) / 1.5);
  background: var(--card-main);
  border: 1px solid var(--text-on-art);
  box-shadow: var(--glow);
  opacity: 0.9;
  z-index: 2;
}

.aichar-card__glyph::before {
  content: '';
  position: absolute;
  inset: 18%;
  border: 1px solid var(--bg-0);
  border-radius: 2px;
  opacity: 0.55;
}

/* 斜向高光扫光带 */
.aichar-card__beam {
  position: absolute;
  left: -35%;
  top: 38%;
  width: 170%;
  height: 24%;
  transform: rotate(-26deg);
  background: var(--grad-art-veil);
  opacity: 0.28;
  z-index: 1;
  pointer-events: none;
}

.aichar-card__caption {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 3;
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--text-on-art);
  text-shadow: var(--shadow-art-text);
  line-height: 1;
  pointer-events: none;
}

.aichar-card__ph--sm .aichar-card__caption {
  font-size: var(--fx-sm);
}

.aichar-card__ph--lg .aichar-card__caption {
  font-size: var(--fx-2xl);
}
</style>
