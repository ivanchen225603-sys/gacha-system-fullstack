<template>
  <view
    class="card-flight"
    :class="{ 'is-moving': moving, 'is-returning': returning }"
    :style="bounds"
    aria-hidden="true"
  >
    <image class="card-flight__art" :src="mediaUrl(image)" mode="aspectFill" />
    <view class="card-flight__rim" />
  </view>
</template>
<script setup lang="ts">
import { mediaUrl } from '@aichar/platform'
import { computed } from 'vue'
import type { CardBox } from '@/composables/useCardFlight'
const props = defineProps<{ image: string; box: CardBox; moving: boolean; returning: boolean }>()
const bounds = computed(() => ({
  left: props.box.left + 'px',
  top: props.box.top + 'px',
  width: props.box.width + 'px',
  height: props.box.height + 'px',
}))
</script>
<style scoped>
.card-flight {
  position: fixed;
  z-index: var(--z-modal, 900);
  pointer-events: none;
  overflow: hidden;
  box-sizing: border-box;
  border-radius: 4px;
}
.card-flight.is-moving {
  transition:
    left 0.6s cubic-bezier(0.22, 0.72, 0.22, 1),
    top 0.6s cubic-bezier(0.22, 0.72, 0.22, 1),
    width 0.6s cubic-bezier(0.22, 0.72, 0.22, 1),
    height 0.6s cubic-bezier(0.22, 0.72, 0.22, 1),
    opacity 0.14s ease 0.46s;
  opacity: 0;
}
.card-flight__art,
.card-flight__rim {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}
.card-flight__rim {
  border: 1px solid var(--accent);
  border-radius: 4px;
  transition: opacity 0.28s;
}
.is-moving .card-flight__rim,
.is-returning .card-flight__rim {
  opacity: 0;
}
.is-returning.is-moving .card-flight__rim {
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .card-flight {
    display: none;
  }
}
</style>
