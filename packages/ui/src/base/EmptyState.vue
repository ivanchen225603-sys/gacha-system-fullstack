<template>
  <view class="aichar-empty">
    <text class="aichar-empty__icon" aria-hidden="true">{{ icon }}</text>
    <text class="aichar-empty__text">{{ text }}</text>
    <aichar-button v-if="actionText" type="ghost" size="sm" @click="emit('action')">{{ actionText }}</aichar-button>
  </view>
</template>

<script setup lang="ts">
/**
 * EmptyState（A 组基座，02 §2.2）
 * 空态必须给"下一步动作"，否则用户会以为是坏了（02 §3.3 DoD 第 6 条）。
 */
import AicharButton from './Button.vue'

withDefaults(
  defineProps<{
    icon?: string
    text: string
    actionText?: string
  }>(),
  { icon: '◇', actionText: '' },
)

const emit = defineEmits<{ action: [] }>()
</script>

<style scoped lang="scss">
.aichar-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  /* 空态在整屏里居中，而不是贴在长列顶部留一大片空白 */
  min-height: 46vh;
  padding: var(--space-8) var(--space-4);
}

.aichar-empty__icon {
  font-size: var(--fx-3xl);
  line-height: 1;
  color: var(--text-3);
}

.aichar-empty__text {
  font-size: var(--fx-base);
  color: var(--text-3);
  text-align: center;
  line-height: var(--lh-base);
}
</style>
