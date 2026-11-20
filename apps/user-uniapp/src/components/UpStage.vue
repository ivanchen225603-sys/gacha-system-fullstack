<template>
  <view class="up-stage" :class="`up-stage--r${mainArt.rarity}`">
    <view class="up-stage__glow" aria-hidden="true" />

    <!-- 主 UP：左卡面 + 右信息，右侧用超大稀有度水印吃掉空白（纯装饰，不参与读屏） -->
    <view class="up-stage__main">
      <view class="up-stage__pedestal">
        <view class="up-stage__orbit" aria-hidden="true" />
        <aichar-card-art
          :image="mainArt.image"
          :card-style="mainArt.style"
          :color="mainArt.color"
          :rarity="mainArt.rarity"
          size="lg"
          :show-stars="false"
          :alt="mainArt.name"
        />
      </view>

      <view class="up-stage__info">
        <view class="up-stage__badge">
          <text class="up-stage__badge-text">{{ mainArt.isUp ? '当期概率提升' : '卡池收录' }}</text>
        </view>
        <text class="up-stage__name">{{ mainArt.name }}</text>
        <text v-if="mainArt.title" class="up-stage__title">{{ mainArt.title }}</text>
        <view class="up-stage__facts">
          <aichar-rarity-badge :rarity="mainArt.rarity" variant="dots" :show-text="true" />
          <view v-if="mainRateText" class="up-stage__rate-pill">
            <text class="num up-stage__rate">{{ mainRateText }}</text>
          </view>
        </view>
      </view>

      <text class="up-stage__watermark" aria-hidden="true">{{ watermarkText }}</text>
    </view>

    <!-- UP 横排：每张卡都保留卡面 + 名称，点击进卡牌详情 -->
    <view v-if="subCards.length" class="up-stage__sub-wrap">
      <view class="up-stage__sub-head">
        <text class="up-stage__sub-label">概率提升卡位</text>
        <text class="up-stage__sub-hint">共 {{ subCards.length }} 张 · 点击查看详情</text>
      </view>
      <view class="up-stage__sub">
        <view v-for="item in subCards" :key="item.cardId" class="up-stage__sub-item">
          <aichar-card-face
            :card="item"
            size="md"
            :show-meta="true"
            @click="emit('select', $event)"
          />
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * UpStage（D 组业务块，S4）
 *
 * 布局取舍：原来主 UP 是"卡面 + 信息"靠左排，右侧留下 300px 空白——
 * 在 2 栏详情页里那块空白正好在视线中心。现在：
 *  1. 主行右侧放一个超大、低透明度的稀有度水印（SSR/SR）填掉空白，同时给出档次暗示；
 *  2. 副 UP 卡位从 auto-fill 小格改成"弹性横排"：宽屏一行铺满、窄屏自动换行，
 *     不再出现"4 张卡挤在左边 1/3"的失衡。
 */
import { computed } from 'vue'
import { type CardFaceData } from '@aichar/ui'
import type { PoolCardItem, UpCard } from '@/api'
import type { Rarity } from '@aichar/shared/types'

type UpLike = UpCard

const props = withDefaults(
  defineProps<{
    up5?: UpLike[]
    up4?: UpLike[]
    /** U04 的卡池内容，用于补齐 style/color/thumbUrl */
    cards?: PoolCardItem[]
  }>(),
  { up5: () => [], up4: () => [], cards: () => [] },
)

const emit = defineEmits<{ select: [cardId: string] }>()

const byId = computed<Map<string, PoolCardItem>>(() => {
  const map = new Map<string, PoolCardItem>()
  for (const card of props.cards) map.set(card.cardId, card)
  return map
})

function toFace(up: UpLike): CardFaceData {
  const visual = byId.value.get(up.cardId)
  return {
    cardId: up.cardId,
    name: up.name,
    title: visual?.title ?? '',
    rarity: up.rarity,
    style: visual?.style ?? 'silver',
    color: visual?.color ?? '',
    image: visual?.thumbUrl ?? '',
    isUp: true,
  }
}

const fiveStars = computed<CardFaceData[]>(() => props.up5.map(toFace))
const fourStars = computed<CardFaceData[]>(() => props.up4.map(toFace))

const mainArt = computed<CardFaceData>(() => {
  const first = fiveStars.value[0] ?? fourStars.value[0]
  if (first) return first
  const featured = props.cards[0]
  if (featured) return {...featured, image:featured.thumbUrl}
  return {
    cardId: '',
    name: '卡池角色待公布',
    title: '',
    rarity: 5 as Rarity,
    style: 'silver',
    color: '',
    image: '',
  }
})

const watermarkText = computed<string>(() => {
  const rarity = mainArt.value.rarity
  if (rarity === 5) return 'SSR'
  if (rarity === 4) return 'SR'
  if (rarity === 3) return 'R'
  return 'N'
})

const subCards = computed<CardFaceData[]>(() => {
  const rest5 = fiveStars.value.slice(1)
  return [...rest5, ...fourStars.value]
})

const mainRateText = computed<string>(() => {
  const first = props.up5[0] ?? props.up4[0]
  if (!first || !first.rate) return ''
  return `UP 内概率 ${(first.rate * 100).toFixed(3)}%`
})
</script>

<style scoped lang="scss">
@use '../styles/breakpoints.scss' as bp;

.up-stage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-xl);
  border: var(--border-hairline) solid var(--line-2);
  background: var(--grad-banner);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.up-stage__glow {
  position: absolute;
  top: -30%;
  left: -10%;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--rarity-5-soft) 0%, transparent 70%);
  pointer-events: none;
}

.up-stage--r4 .up-stage__glow {
  background: radial-gradient(circle, var(--rarity-4-soft) 0%, transparent 70%);
}

.up-stage__main {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.up-stage__pedestal {
  position: relative;
  flex: none;
  padding: 5px;
  border-radius: var(--radius-lg);
  background: var(--bg-glass);
  border: var(--border-hairline) solid var(--rarity-5-soft);
  box-shadow: var(--glow-5);
}

.up-stage--r4 .up-stage__pedestal {
  border-color: var(--rarity-4-soft);
  box-shadow: var(--glow-4);
}

/* 星盘轨道：让基座不只是"一个方框" */
.up-stage__orbit {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 168px;
  height: 168px;
  transform: translate(-50%, -50%);
  border: 1px dashed var(--line-2);
  border-radius: 50%;
  opacity: 0.5;
  pointer-events: none;
}

.up-stage__info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  flex: 1;
  min-width: 0;
}

.up-stage__badge {
  align-self: flex-start;
  padding: 2px var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--rarity-5-soft);
  border: var(--border-hairline) solid var(--rarity-5);
}

.up-stage__badge-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  letter-spacing: 0.04em;
  color: var(--rarity-5);
}

.up-stage__name {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.up-stage__title {
  overflow: hidden;
  font-size: var(--fx-xs);
  line-height: var(--lh-tight);
  color: var(--text-2);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.up-stage__facts {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-1-5);
  margin-top: var(--space-0-5);
}

.up-stage__rate-pill {
  padding: 2px var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.up-stage__rate {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

/* 稀有度水印：纯装饰，字号由字阶令牌派生，不写字面量。
   仅桌面显示——移动端主行宽度只有 ~350px，水印会压到名字上，反而变脏。 */
.up-stage__watermark {
  display: none;
  position: absolute;
  right: var(--space-2);
  bottom: calc(var(--fx-3xl) * -0.35);
  z-index: 0;
  font-family: var(--font-mono);
  font-size: calc(var(--fx-3xl) * 2.6);
  font-weight: var(--fw-bold);
  line-height: 1;
  letter-spacing: 0.04em;
  color: var(--rarity-5);
  opacity: 0.09;
  pointer-events: none;
  user-select: none;
}

.up-stage--r4 .up-stage__watermark {
  color: var(--rarity-4);
}

.up-stage--r3 .up-stage__watermark {
  color: var(--rarity-3);
}

.up-stage__sub-wrap {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: var(--border-hairline) solid var(--line);
}

.up-stage__sub-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
}

.up-stage__sub-label {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

.up-stage__sub-hint {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.up-stage__sub {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

/**
 * 用"固定分数宽度"而不是 flex-grow：
 * 卡位数量是 1~4 张的不定值，grow 会让最后一行的那张被拉得比别人宽。
 * 3 等分（移动）/ 4 等分（≥sm）保证每张卡宽度一致、能自动换行。
 */
.up-stage__sub-item {
  flex: 0 0 auto;
  width: calc((100% - var(--space-2) * 2) / 3);
  min-width: 0;
}

@include bp.up(sm) {
  .up-stage__sub-item {
    width: calc((100% - var(--space-3) * 3) / 4);
  }
}

@include bp.up(sm) {
  .up-stage {
    padding: var(--space-5);
    gap: var(--space-4);
  }

  .up-stage__main {
    gap: var(--space-5);
  }

  .up-stage__name {
    font-size: var(--fx-2xl);
  }

  .up-stage__title {
    font-size: var(--fx-sm);
  }

  .up-stage__sub {
    gap: var(--space-3);
  }

  .up-stage__pedestal :deep(.aichar-art--lg) {
    --art-w: 152px;
    --art-h: 208px;
  }
}

@include bp.up(md) {
  .up-stage__watermark {
    display: block;
  }

  .up-stage__pedestal :deep(.aichar-art--lg) {
    --art-w: 168px;
    --art-h: 230px;
  }

  .up-stage__orbit {
    width: 200px;
    height: 200px;
  }
}
</style>
