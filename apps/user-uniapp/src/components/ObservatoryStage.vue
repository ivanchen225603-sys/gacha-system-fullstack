<template>
  <view class="observatory" :class="{ 'observatory--wide': wide }" :style="stageStyle">
    <image class="observatory__scene" :class="{ 'observatory__scene--side': wide && sideArt }" :src="mediaUrl(wide && wideImage ? wideImage : image)" mode="aspectFill" aria-hidden="true" />
    <view class="observatory__heading">
      <text class="observatory__title">{{ title }}</text>
      <text v-if="subtitle" class="observatory__subtitle">{{ subtitle }}</text>
      <slot name="tool" />
    </view>
    <slot />
  </view>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { getPlatform, mediaUrl } from '@aichar/platform'

defineProps<{ title: string; subtitle?: string; image: string; wideImage?: string; sideArt?: boolean }>()
const platform = getPlatform()
const layout = ref(platform.layout.get())
const unsubscribe = platform.layout.subscribe(info => { layout.value = info })
onBeforeUnmount(unsubscribe)
const wide = computed(() => layout.value.isDesktop ||
  (platform.capabilities.name !== 'mp-weixin' && layout.value.width > layout.value.height))
const stageStyle = computed(() => ({
  '--obs-window': layout.value.height + 'px',
  '--obs-top': Math.max(layout.value.safeTop, layout.value.navBarHeight) + 'px',
  '--obs-nav': layout.value.isDesktop ? 'var(--layout-pcnav-h)' :
    platform.capabilities.hasNativeTabBar ? '0px' : 'calc(var(--layout-tabbar-h) + env(safe-area-inset-bottom, 0px))',
}))
</script>

<style scoped lang="scss">
.observatory {
  position: relative;
  isolation: isolate;
  box-sizing: border-box;
  height: calc(var(--obs-window) - var(--obs-nav));
  min-height: 440px;
  overflow: hidden;
  background: var(--bg-0);
  font-family: "Songti SC", "STZhongsong", SimSun, serif;
  color: var(--text-on-art);
}
.observatory--wide { min-height: 275px; }
.observatory__scene { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.observatory__scene--side {
  width: 65%;
  mask-image: linear-gradient(to right, var(--text-1) 65%, transparent);
}
.observatory__heading {
  position: absolute;
  z-index: 2;
  top: calc(var(--obs-top) + 3%);
  left: 6%;
  right: 6%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
  pointer-events: none;
  text-shadow: var(--shadow-art-text);
}
.observatory__title { color: var(--accent-3); font-size: clamp(30px, 6vw, 46px); font-weight: 700; line-height: 1.1; }
.observatory__subtitle { color: var(--text-on-art); font-size: var(--fx-sm); letter-spacing: .08em; }
</style>
