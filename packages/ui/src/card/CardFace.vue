<template>
  <view
    class="aichar-face"
    :class="[`aichar-face--${size}`, `aichar-face--r${card.rarity}`, { 'is-owned': owned, 'is-silhouette': !owned && !previewable, 'is-previewable': previewable }]"
    hover-class="is-pressed"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <view class="aichar-face__art-wrap">
      <aichar-card-art
        :image="card.image ?? ''"
        :card-style="card.style"
        :color="card.color"
        :rarity="card.rarity"
        :size="size"
        :show-new="newFlag"
        :show-stars="showMeta"
        :alt="card.name"
        @load-error="onLoadError"
      />
      <view v-if="!owned" class="aichar-face__lock-pill">
        <text class="aichar-face__lock-text">未收录</text>
      </view>
    </view>

    <view v-if="showMeta" class="aichar-face__meta">
      <text class="aichar-face__name">{{ owned || previewable ? card.name : '未获得' }}</text>
      <text v-if="(owned || previewable) && card.title" class="aichar-face__title">{{ card.title }}</text>
    </view>

    <view v-if="owned && count > 1" class="aichar-face__count">
      <text class="aichar-face__count-text">×{{ count }}</text>
    </view>

    <view v-if="owned && card.isUp" class="aichar-face__up">
      <text class="aichar-face__up-text">UP</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * CardFace（C 组，02 §2.4）
 */
import AicharCardArt from './CardArt.vue'
import type { CardFaceData, CardSize } from './types.js'

const props = withDefaults(
  defineProps<{
    card: CardFaceData
    owned?: boolean
    previewable?: boolean
    count?: number
    newFlag?: boolean
    showMeta?: boolean
    size?: CardSize
  }>(),
  {
    owned: true,
    count: 0,
    newFlag: false,
    showMeta: true,
    size: 'md',
  },
)

const emit = defineEmits<{ click: [cardId: string]; loadError: [cardId: string] }>()

let lastTapAt = 0

function onTap(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('click', props.card.cardId)
}

function onLoadError(): void {
  emit('loadError', props.card.cardId)
}
</script>

<style scoped lang="scss">
.aichar-face {
  box-sizing: border-box;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  width: 100%;
  padding: var(--space-2) var(--space-1);
  border-radius: var(--radius-lg);
  border: var(--border-hairline) solid var(--line);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  user-select: none;
  transition: transform var(--dur-base) var(--ease-out), background var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
}

.aichar-face--r5.is-owned {
  border-color: var(--rarity-5-soft);
  background: linear-gradient(180deg, var(--rarity-5-soft) 0%, var(--bg-card) 55%);
}

.aichar-face--r4.is-owned {
  border-color: var(--rarity-4-soft);
  background: linear-gradient(180deg, var(--rarity-4-soft) 0%, var(--bg-card) 55%);
}

.aichar-face.is-silhouette {
  opacity: 0.52;
  border-style: dashed;
  background: var(--bg-1);
}

.aichar-face__art-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.aichar-face__lock-pill {
  position: absolute;
  top: 42%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 3;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  border: var(--border-hairline) solid var(--line-2);
  pointer-events: none;
}

.aichar-face__lock-text {
  font-size: var(--fx-2xs);
  letter-spacing: 0.08em;
  color: var(--text-2);
  white-space: nowrap;
}

/* 桌面 hover 抬升 + 光晕；移动端无 hover，靠 :active 给一个按压反馈 */
@media (hover: hover) {
  .aichar-face:hover {
    transform: translateY(-4px);
    background: var(--bg-2);
    border-color: var(--line-2);
    box-shadow: var(--shadow);
  }

  .aichar-face--r5.is-owned:hover {
    border-color: var(--rarity-5);
    box-shadow: var(--glow-5);
  }

  .aichar-face--r4.is-owned:hover {
    border-color: var(--rarity-4);
    box-shadow: var(--glow-4);
  }
}

.aichar-face.is-pressed,
.aichar-face:active {
  transform: scale(0.97);
}

.aichar-face__meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 100%;
  padding: 2px var(--space-1) 0;
}

.aichar-face__name {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.aichar-face--r5.is-owned .aichar-face__name {
  color: var(--rarity-5);
}

.aichar-face--r4.is-owned .aichar-face__name {
  color: var(--rarity-4);
}

.aichar-face__title {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.aichar-face--sm .aichar-face__name {
  font-size: var(--fx-xs);
}

.aichar-face__count {
  position: absolute;
  top: var(--space-1);
  right: var(--space-1);
  z-index: 3;
  min-width: 22px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  text-align: center;
  background: var(--bg-card-solid);
  border: var(--border-hairline) solid var(--line-2);
  box-shadow: var(--shadow-sm);
}

.aichar-face__count-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  font-variant-numeric: tabular-nums;
  color: var(--accent);
}

.aichar-face__up {
  position: absolute;
  top: var(--space-1);
  left: var(--space-1);
  z-index: 3;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background: var(--rarity-5-soft);
  border: var(--border-hairline) solid var(--rarity-5);
}

.aichar-face__up-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--rarity-5);
}
</style>
