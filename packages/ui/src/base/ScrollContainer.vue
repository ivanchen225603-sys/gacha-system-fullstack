<template>
  <!-- 小程序必须 scroll-view：页面根节点 `100vh + overflow:hidden` 在 WXSS 里失效（01 §6.5 第 3 项） -->
  <scroll-view
    v-if="isMiniprogram"
    class="aichar-scroll"
    scroll-y
    :refresher-enabled="refresher"
    :refresher-triggered="refreshing"
    :lower-threshold="80"
    :style="heightStyle"
    @refresherrefresh="onRefresh"
    @scrolltolower="onLoadMore"
  >
    <slot />
    <view v-if="loadMore && !refreshing" class="aichar-scroll__more" @tap.stop="onLoadMore">
      <text class="aichar-scroll__more-text">加载更多</text>
    </view>
  </scroll-view>

  <view v-else class="aichar-scroll" :style="heightStyle">
    <slot />
    <view v-if="loadMore" class="aichar-scroll__more" @tap.stop="onLoadMore">
      <text class="aichar-scroll__more-text">加载更多</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * ScrollContainer（B 组布局，02 §2.3）
 * `height` 不传时由父级 flex 决定（移动端常见），传了就固定高度。
 */
import { computed, ref } from 'vue'
import { getPlatform } from '@aichar/platform'

const props = withDefaults(
  defineProps<{
    height?: string
    /** 是否开启下拉刷新 */
    refresher?: boolean
    /** 是否显示"加载更多"（受控：由调用方给 hasMore） */
    loadMore?: boolean
  }>(),
  { height: '', refresher: false, loadMore: false },
)

const emit = defineEmits<{ refresh: []; loadmore: [] }>()

const refreshing = ref(false)
const isMiniprogram = computed<boolean>(() => getPlatform().capabilities.name === 'mp-weixin')
const heightStyle = computed<string>(() => (props.height ? `height:${props.height};` : ''))

function onRefresh(): void {
  refreshing.value = true
  emit('refresh')
  setTimeout(() => {
    refreshing.value = false
  }, 600)
}

function onLoadMore(): void {
  if (refreshing.value) return
  emit('loadmore')
}
</script>

<style scoped lang="scss">
.aichar-scroll {
  display: block;
  width: 100%;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.aichar-scroll__more {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4) 0;
}

.aichar-scroll__more-text {
  font-size: var(--fx-sm);
  color: var(--text-3);
}
</style>
