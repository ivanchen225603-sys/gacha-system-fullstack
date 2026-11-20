<template>
  <view class="aichar-async">
    <!-- loading：3 行灰块骨架（H5 可 shimmer，小程序关掉省性能） -->
    <view v-if="state === 'loading'" class="aichar-async__skeleton">
      <view v-for="row in 3" :key="row" class="aichar-async__skeleton-row" :class="{ 'is-shimmer': !isMiniprogram }" />
    </view>

    <aichar-empty-state
      v-else-if="state === 'empty'"
      :text="emptyText"
      icon="◇"
      :action-text="emptyActionText"
      @action="emit('retry')"
    />

    <view v-else-if="state === 'error'" class="aichar-async__error">
      <text class="aichar-async__error-icon" aria-hidden="true">!</text>
      <text class="aichar-async__error-text">{{ error || '加载失败，请稍后重试' }}</text>
      <aichar-button type="ghost" size="sm" @click="emit('retry')">{{ errorActionText }}</aichar-button>
    </view>

    <slot v-else />
  </view>
</template>

<script setup lang="ts">
/**
 * AsyncState（A 组基座，02 §2.2 —— D13 要求三态齐全）
 * 四态：loading / empty / error / ready。**页面不允许只有成功态**（02 §3.3 DoD 第 2 条）。
 */
import { computed } from 'vue'
import AicharButton from './Button.vue'
import AicharEmptyState from './EmptyState.vue'
import { getPlatform } from '@aichar/platform'

type AsyncStateName = 'loading' | 'empty' | 'error' | 'ready'

const props = withDefaults(
  defineProps<{
    state: AsyncStateName
    error?: string
    errorActionText?: string
    emptyText?: string
    emptyActionText?: string
  }>(),
  { error: '', errorActionText: '重试', emptyText: '暂无数据', emptyActionText: '' },
)

const emit = defineEmits<{ retry: [] }>()

const isMiniprogram = computed<boolean>(() => getPlatform().capabilities.name === 'mp-weixin')

// props 通过 props.state 访问；保留 props 引用避免 lint 误报
void props
</script>

<style scoped lang="scss">
.aichar-async {
  width: 100%;
}

.aichar-async__skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4) 0;
}

.aichar-async__skeleton-row {
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--bg-input);
}

.aichar-async__skeleton-row.is-shimmer {
  animation: aichar-skeleton 1.4s var(--ease-in-out) infinite;
}

.aichar-async__error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-8) var(--space-4);
}

.aichar-async__error-icon {
  width: 28px;
  height: 28px;
  line-height: 28px;
  text-align: center;
  border-radius: var(--radius-pill);
  background: var(--danger-soft);
  color: var(--danger);
  font-weight: var(--fw-bold);
}

.aichar-async__error-text {
  font-size: var(--fx-sm);
  color: var(--text-2);
  text-align: center;
}

@keyframes aichar-skeleton {
  0% {
    opacity: 0.55;
  }

  50% {
    opacity: 0.9;
  }

  100% {
    opacity: 0.55;
  }
}
</style>
