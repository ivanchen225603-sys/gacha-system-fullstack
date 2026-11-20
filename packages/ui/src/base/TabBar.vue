<template>
  <!-- 小程序用原生 tabBar（pages.json 配置），组件不渲染，避免双 TabBar -->
  <view v-if="!isNative && !isDesktop" class="aichar-tabbar">
    <view
      v-for="item in items"
      :key="item.id"
      class="aichar-tabbar__item"
      :class="{ 'is-active': item.id === current }"
      hover-class="is-pressed"
      role="button"
      :aria-current="item.id === current ? 'page' : 'false'"
      @tap.stop="onSelect(item.id)"
    >
      <view class="aichar-tabbar__pill">
        <image v-if="item.image" class="aichar-tabbar__image" :src="item.id === current ? item.activeImage || item.image : item.image" mode="aspectFit" aria-hidden="true" />
        <text v-else class="aichar-tabbar__icon" aria-hidden="true">{{ item.icon }}</text>
      </view>
      <text class="aichar-tabbar__label">{{ item.label }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * TabBar（B 组布局，02 §2.3）
 * 4 项：卡池 / 图鉴 / 背包 / 我的。小程序走原生 tabBar，H5/App 用本组件自绘。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getPlatform } from '@aichar/platform'

export interface TabItem {
  id: string
  label: string
  image?: string
  activeImage?: string
  icon: string
}

const props = withDefaults(
  defineProps<{
    current: string
    items?: TabItem[]
  }>(),
  {
    items: () => [
      { id: 'pool', image: '/static/observatory/front.png', activeImage: '/static/observatory/front-active.png', label: '首页', icon: '◇' },
      { id: 'collection', image: '/static/observatory/gallery.png', activeImage: '/static/observatory/gallery-active.png', label: '图鉴', icon: '▣' },
      { id: 'bag', image: '/static/observatory/bag.png', activeImage: '/static/observatory/bag-active.png', label: '背包', icon: '▢' },
      { id: 'mine', image: '/static/observatory/mine.png', activeImage: '/static/observatory/mine-active.png', label: '我的', icon: '○' },
    ],
  },
)

const emit = defineEmits<{ change: [id: string] }>()

const platform = getPlatform()
const isNative = computed<boolean>(() => platform.capabilities.hasNativeTabBar)
const isDesktop = ref<boolean>(platform.layout.get().isDesktop)

const stopLayout = platform.layout.subscribe((info) => {
  isDesktop.value = info.isDesktop
})

onBeforeUnmount(() => {
  stopLayout()
})

onMounted(() => {
  // App/H5 still compile pages.json tabBar, which would stack under this custom bar
  // (duplicate labels, covering CTAs). Keep the json tabBar for switchTab page
  // classification, but hide the native bar whenever we render our own.
  if (isNative.value) return
  try {
    const uniApi = typeof uni !== 'undefined' ? uni : undefined
    if (uniApi && typeof uniApi.hideTabBar === 'function') {
      // 非 tabBar 页调用会失败（H5 下返回的 Promise 会 reject），
      // 必须连 fail 回调和 Promise 一起吞掉，否则每个二级页都在控制台
      // 留下一条 unhandled rejection。
      const result = uniApi.hideTabBar({ animation: false, fail: () => {} }) as unknown as
        | Promise<unknown>
        | undefined
      if (result && typeof result.catch === 'function') result.catch(() => {})
    }
  } catch {
    // hideTabBar is missing on some H5 / preview runtimes
  }
})

function onSelect(id: string): void {
  if (id === props.current) return
  emit('change', id)
}
</script>

<style scoped lang="scss">
.aichar-tabbar {
  box-sizing: border-box;
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-tabbar);
  display: flex;
  width: 100%;
  max-width: 100%;
  min-height: var(--layout-tabbar-h);
  /* 安全区必须读 env() + --layout-safe-bottom：保证 iOS App / 移动 H5 底部不压 Home Indicator */
  height: calc(var(--layout-tabbar-h) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  padding-bottom: calc(var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  background: var(--bg-tab);
  backdrop-filter: blur(14px);
  border-top: var(--border-hairline) solid var(--line);
}

/* PCNav takes over at ≥1024; keep this rule even if layout.isDesktop
   is read once, so a 1440 desktop viewport never shows a bottom bar. */
@media (min-width: 1024px) {
  .aichar-tabbar {
    display: none !important;
  }
}

.aichar-tabbar__item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: var(--text-3);
  cursor: pointer;
  user-select: none;
  transition: color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.aichar-tabbar__item.is-pressed,
.aichar-tabbar__item:active {
  transform: scale(0.95);
}

.aichar-tabbar__pill {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  height: 24px;
  border-radius: var(--radius-pill);
  transition: background var(--dur-fast) var(--ease-out);
}

.aichar-tabbar__item.is-active {
  color: var(--accent);
}

.aichar-tabbar__item.is-active .aichar-tabbar__pill {
  background: var(--accent-soft);
}

.aichar-tabbar__image { width: 23px; height: 23px; }

.aichar-tabbar__icon {
  font-size: var(--fx-md);
  line-height: 1;
}

.aichar-tabbar__label {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
}
</style>
