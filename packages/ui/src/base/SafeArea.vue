<template>
  <view class="aichar-safe-area" :class="{ 'has-top': top, 'has-bottom': bottom }">
    <slot />
  </view>
</template>

<script setup lang="ts">
/**
 * SafeArea（B 组布局，02 §2.3）
 *
 * 三端差异统一在这里：
 *  - H5：`env(safe-area-inset-bottom)`（CSS 直接读）
 *  - 小程序：`statusBarHeight`（由 platform/layout 提供 → 写进 --layout-safe-top/bottom）
 *  - App iOS：额外留 Home Indicator（同样走 --layout-safe-bottom）
 * **页面禁止手写 safe-area**（01 §6.5 第 2 项）。
 */
import { onMounted } from 'vue'
import { getPlatform } from '@aichar/platform'

withDefaults(
  defineProps<{
    bottom?: boolean
    top?: boolean
  }>(),
  { bottom: false, top: false },
)

onMounted(() => {
  // 把探测到的安全区写进 CSS 变量，样式侧只读变量（小程序没有 env()）
  const info = getPlatform().layout.get()
  const doc = (globalThis as unknown as { document?: Document }).document
  const style = doc?.documentElement?.style
  if (!style) return
  style.setProperty('--layout-safe-top', `${info.safeTop}px`)
  style.setProperty('--layout-safe-bottom', `${info.safeBottom}px`)
})
</script>

<style scoped lang="scss">
.aichar-safe-area {
  display: block;
}

.aichar-safe-area.has-top {
  padding-top: var(--layout-safe-top);
}

.aichar-safe-area.has-bottom {
  padding-bottom: calc(var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
}
</style>
