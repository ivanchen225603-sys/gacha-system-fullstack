<template>
  <view class="orbit">
    <swiper v-if="cards.length" class="orbit__swiper" :current="index" :circular="cards.length > 2"
      :previous-margin="sideMargin" :next-margin="sideMargin" :duration="reduceMotion ? 0 : 240" @change="onChange">
      <swiper-item v-for="(card, i) in cards" :key="card.cardId">
        <button class="orbit__card" :class="{ 'orbit__card--selected': i === index }" :aria-label="card.name" @click="choose(i)">
          <aichar-card-art :image="portrait(card)" :card-style="card.style" :rarity="card.rarity"
            :color="card.color" :alt="card.name" :show-stars="false" size="lg" />
          <text class="orbit__name">{{ card.name }}</text>
        </button>
      </swiper-item>
    </swiper>
    <template v-if="cards.length > 1">
      <button class="orbit__arrow orbit__prev" aria-label="上一个角色" @click="step(-1)">‹</button>
      <button class="orbit__arrow orbit__next" aria-label="下一个角色" @click="step(1)">›</button>
    </template>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { MyCardItem } from '@/api'
const props = defineProps<{ cards: MyCardItem[]; reduceMotion: boolean; width: number }>()
const sideMargin = computed(() => Math.round(Math.min(props.width * .19, 125)) + 'px')
const emit = defineEmits<{ inspect: [cardId: string] }>()
const selectedId = ref('')
const index = computed(() => Math.max(0, props.cards.findIndex(card => card.cardId === selectedId.value)))
const current = computed(() => props.cards[index.value])

function portrait(card: MyCardItem): string {
  return card.imageUrl || card.thumbUrl || (card.cardId === 'c5_02' ? '/static/observatory/leo.webp' : '')
}
function onChange(event: { detail: { current: number } }): void {
  const card = props.cards[event.detail.current]
  if (card) selectedId.value = card.cardId
}
function step(by: number): void {
  const n = props.cards.length
  selectedId.value = props.cards[(index.value + by + n) % n]!.cardId
}
function inspect(): void {
  if (current.value) emit('inspect', current.value.cardId)
}
function choose(i: number): void {
  if (i === index.value) inspect()
  else selectedId.value = props.cards[i]!.cardId
}
defineExpose({ inspect })
</script>
<style scoped lang="scss">
.orbit { position: absolute; top: 17%; bottom: 28%; left: 0; width: 100%; }
.orbit__swiper { width: 100%; height: 100%; }
.orbit__card {
  position: relative; display: block; width: 98%; height: 97%; min-width: 0; padding: 0; margin: 0 auto;
  border-radius: 48% 48% 10% 10% / 15% 15% 5% 5%; border: 1px solid var(--accent);
  background: var(--bg-1); overflow: hidden; transform: scale(.78); transition: transform var(--dur-base);
}
.orbit__card--selected { transform: scale(.98); box-shadow: var(--glow-5); border: 2px solid var(--accent-3); }
.orbit__card :deep(.aichar-art), .orbit__card :deep(.aichar-art__stage) { width: 100%; height: 100%; max-width: none; }
.orbit__name { position: absolute; bottom: 0; left: 0; right: 0; background: var(--bg-glass); color: var(--accent-3); padding: 10px 2px; line-height: 1.3; font-size: 16px; }
.orbit__arrow { position: absolute; top: 43%; width: 40px; padding: 0; margin: 0; border: none; border-radius: var(--radius-pill); background: var(--bg-glass); color: var(--accent-3); font: 32px/44px Georgia, serif; }
.orbit__prev { left: 1%; } .orbit__next { right: 1%; }
@media (orientation: landscape) { .orbit { width: min(65%, 680px); left: 50%; transform: translateX(-50%); top: 9%; bottom: 20%; } }
</style>

