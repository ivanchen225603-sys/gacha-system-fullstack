<template>
  <view
    v-if="!hidden"
    class="aichar-navbar"
    :class="{ 'is-desktop': isDesktop }"
    :style="barStyle"
  >
    <view class="aichar-navbar__side">
      <view
        v-if="back"
        class="aichar-navbar__back"
        hover-class="is-pressed"
        role="button"
        aria-label="返回"
        @tap.stop="emit('back')"
      >
        <text class="aichar-navbar__back-icon" aria-hidden="true">‹</text>
      </view>
    </view>
    <text class="aichar-navbar__title">{{ title }}</text>
    <view class="aichar-navbar__side aichar-navbar__side--right">
      <slot name="right">
        <view
          v-if="rightSlot"
          class="aichar-navbar__right"
          hover-class="is-pressed"
          role="button"
          @tap.stop="emit('right')"
        >
          <text class="aichar-navbar__right-text">{{ rightSlot }}</text>
        </view>
      </slot>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * NavBar（B 组布局，02 §2.3）
 * - 小程序：自定义导航（`navigationStyle: custom`）+ 胶囊避让
 *   （paddingTop / height 对齐 `getMenuButtonBoundingClientRect`，paddingRight 避开胶囊）
 * - App 端：自动读取 `safeTop` 状态栏高度做顶部内边距避让，防止刘海屏压住标题
 * - H5 桌面（≥1024）：一级页（back=false）隐藏，改由 PCNav 承载导航；
 *   二级页（back=true）保留为一条紧凑的"返回 + 标题 + 右动作"次级条，
 *   否则桌面端从卡池进详情后既没有返回、也丢了"流水/统计/分享"这些唯一入口。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getPlatform } from '@aichar/platform'

const props = withDefaults(
  defineProps<{
    title: string
    back?: boolean
    rightSlot?: string
  }>(),
  { back: true, rightSlot: '' },
)

const emit = defineEmits<{ back: []; right: [] }>()

const platform = getPlatform()
const isDesktop = ref<boolean>(platform.layout.get().isDesktop)
const isMiniprogram = computed<boolean>(() => platform.capabilities.name === 'mp-weixin')
const isApp = computed<boolean>(() => platform.capabilities.name === 'app')
/** 桌面端一级页用 PCNav 承载导航 → NavBar 隐藏；二级页保留返回条 */
const hidden = computed<boolean>(() => isDesktop.value && !props.back)
const safeTop = ref(0)
const capsulePadRight = ref(0)
const navBarHeight = ref(0)

function refreshMetrics(): void {
  const info = platform.layout.get()
  isDesktop.value = info.isDesktop
  if (isMiniprogram.value) {
    safeTop.value = info.safeTop
    capsulePadRight.value = info.capsulePadRight
    navBarHeight.value = info.navBarHeight
    return
  }
  if (isApp.value && info.safeTop > 0) {
    safeTop.value = info.safeTop
    capsulePadRight.value = 0
    navBarHeight.value = info.safeTop + 44
    return
  }
  safeTop.value = 0
  capsulePadRight.value = 0
  navBarHeight.value = 0
}

refreshMetrics()
onMounted(() => refreshMetrics())
const stopLayout = platform.layout.subscribe(() => refreshMetrics())
onBeforeUnmount(() => stopLayout())

const barStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {}
  if (safeTop.value > 0) style.paddingTop = `${safeTop.value}px`
  if (capsulePadRight.value > 0) style.paddingRight = `${capsulePadRight.value}px`
  if (navBarHeight.value > 0) {
    style.height = `${navBarHeight.value}px`
    style.minHeight = `${navBarHeight.value}px`
    style.boxSizing = 'border-box'
  }
  return style
})
</script>

<style scoped lang="scss">
.aichar-navbar {
  box-sizing: border-box;
  position: sticky;
  top: 0;
  z-index: var(--z-nav);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  max-width: 100%;
  height: var(--layout-nav-h);
  padding: 0 var(--space-3);
  background: var(--bg-nav);
  backdrop-filter: blur(12px);
  border-bottom: var(--border-hairline) solid var(--line);
  transition: background var(--dur-fast) var(--ease-out);
}

/* 桌面端二级页：一条与内容区同宽的紧凑次级导航条（返回 + 标题 + 右动作） */
.aichar-navbar.is-desktop {
  height: 52px;
  padding: 0 max(var(--space-4), calc((100% - var(--layout-content-max)) / 2 + var(--space-4)));
  background: var(--bg-nav);
  backdrop-filter: blur(12px);
}

.aichar-navbar__side {
  display: flex;
  align-items: center;
  min-width: 64px;
}

.aichar-navbar__side--right {
  justify-content: flex-end;
}

.aichar-navbar.is-desktop .aichar-navbar__side {
  min-width: 0;
}

.aichar-navbar.is-desktop .aichar-navbar__title {
  flex: 0 1 auto;
  margin-right: auto;
  text-align: left;
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
}

.aichar-navbar.is-desktop .aichar-navbar__back {
  width: 36px;
  height: 36px;
}

.aichar-navbar__back {
  /* 触摸热区 44×44（iOS HIG / Material 建议值）；图标本身仍是 20px 字号 */
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid transparent;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.aichar-navbar__back.is-pressed,
.aichar-navbar__back:active {
  background: var(--bg-hover);
  transform: scale(0.95);
}

@media (hover: hover) {
  .aichar-navbar__back:hover {
    background: var(--bg-hover);
    border-color: var(--line-2);
  }
}

.aichar-navbar__back-icon {
  font-size: var(--fx-xl);
  color: var(--text-1);
  line-height: 1;
  margin-top: -1px;
}

.aichar-navbar__title {
  flex: 1;
  text-align: center;
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  letter-spacing: 0.02em;
}

.aichar-navbar__right {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
  cursor: pointer;
  transition: filter var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.aichar-navbar__right.is-pressed,
.aichar-navbar__right:active {
  transform: scale(0.96);
  filter: brightness(0.95);
}

@media (hover: hover) {
  .aichar-navbar__right:hover {
    filter: brightness(1.08);
  }
}

.aichar-navbar__right-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--accent);
  white-space: nowrap;
}
</style>
