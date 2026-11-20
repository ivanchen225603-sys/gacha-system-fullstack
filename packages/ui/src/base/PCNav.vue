<template>
  <view v-if="isDesktop" class="aichar-pcnav">
    <view class="aichar-pcnav__inner">
      <view class="aichar-pcnav__brand" role="button" @tap.stop="onSelect('pool')">
        <view class="aichar-pcnav__logo-mark">
          <text class="aichar-pcnav__logo-glyph">✦</text>
        </view>
        <text class="aichar-pcnav__logo">圣域</text>
      </view>
      <view class="aichar-pcnav__list" role="navigation" aria-label="主导航">
        <view
          v-for="item in items"
          :key="item.id"
          class="aichar-pcnav__item"
          :class="{ 'is-active': item.id === current }"
          role="button"
          tabindex="0"
          :aria-current="item.id === current ? 'page' : 'false'"
          @tap.stop="onSelect(item.id)"
          @keydown.enter.prevent="onSelect(item.id)"
        >
          <text class="aichar-pcnav__label">{{ item.label }}</text>
        </view>
      </view>
      <view class="aichar-pcnav__extra">
        <slot name="extra">
          <view
            class="aichar-pcnav__mine"
            :class="{ 'is-active': current === 'mine' }"
            role="button"
            tabindex="0"
            @tap.stop="onSelect('mine')"
            @keydown.enter.prevent="onSelect('mine')"
          >
            <text class="aichar-pcnav__mine-icon" aria-hidden="true">○</text>
            <text class="aichar-pcnav__mine-label">我的</text>
          </view>
        </slot>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * PCNav（B 组布局，02 §2.3）
 * 在桌面布局和 App 横屏时显示。首页、图鉴、背包和右侧的「我的」对应底部四个主入口。
 * 桌面内容宽度 1120px 居中（01 §1.7）。
 */
import { onBeforeUnmount, ref } from 'vue'
import { getPlatform } from '@aichar/platform'

export interface PCNavItem {
  id: string
  label: string
}

withDefaults(
  defineProps<{
    current: string
    items?: PCNavItem[]
  }>(),
  {
    items: () => [
      { id: 'pool', label: '首页' },
      { id: 'collection', label: '图鉴' },
      { id: 'bag', label: '背包' },
    ],
  },
)

const emit = defineEmits<{ change: [id: string] }>()

const platform = getPlatform()
const isDesktop = ref<boolean>(platform.layout.get().isDesktop)
const stopLayout = platform.layout.subscribe((info) => {
  isDesktop.value = info.isDesktop
})
onBeforeUnmount(() => stopLayout())

function onSelect(id: string): void {
  emit('change', id)
}
</script>

<style scoped lang="scss">
@use '../styles/mixins.scss' as mixins;

.aichar-pcnav {
  position: sticky;
  top: 0;
  z-index: var(--z-nav);
  background: var(--bg-nav);
  backdrop-filter: blur(14px);
  border-bottom: var(--border-hairline) solid var(--line);
}

.aichar-pcnav__inner {
  display: flex;
  align-items: center;
  gap: var(--space-5);
  height: var(--layout-pcnav-h);
  max-width: var(--layout-content-max);
  margin: 0 auto;
  padding: 0 var(--space-4);
}

.aichar-pcnav__brand {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
  user-select: none;
}

.aichar-pcnav__logo-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-sm);
  background: var(--grad-btn);
  box-shadow: var(--glow);
}

.aichar-pcnav__logo-glyph {
  font-size: var(--fx-sm);
  color: var(--text-inv);
  line-height: 1;
}

.aichar-pcnav__logo {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  letter-spacing: 0.08em;
  color: var(--accent);
}

.aichar-pcnav__list {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: 1;
}

.aichar-pcnav__item {
  position: relative;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .aichar-pcnav__item:hover {
    background: var(--bg-hover);
    color: var(--text-1);
  }
}

.aichar-pcnav__item.is-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: var(--fw-bold);
  box-shadow: inset 0 -2px 0 var(--accent);
}

.aichar-pcnav__item:focus-visible {
  @include mixins.focus-ring;
}

.aichar-pcnav__label {
  font-size: var(--fx-sm);
}

.aichar-pcnav__extra {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.aichar-pcnav__mine {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .aichar-pcnav__mine:hover {
    background: var(--bg-hover);
    border-color: var(--line-2);
    color: var(--text-1);
  }
}

.aichar-pcnav__mine.is-active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: var(--fw-bold);
}

.aichar-pcnav__mine:focus-visible {
  @include mixins.focus-ring;
}

.aichar-pcnav__mine-icon {
  font-size: var(--fx-xs);
  color: var(--accent);
}

.aichar-pcnav__mine-label {
  font-size: var(--fx-xs);
}
</style>
