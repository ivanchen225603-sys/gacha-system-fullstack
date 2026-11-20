<template>
  <view class="aichar-tag" :class="[`aichar-tag--${tone}`, `aichar-tag--${size}`]">
    <text class="aichar-tag__text">{{ text }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * Tag（A 组基座，02 §2.2）
 * tone: new 新卡角标 / up UP 标记 / limited 限定 / info 普通信息
 */
type TagTone = 'new' | 'up' | 'limited' | 'info'
type TagSize = 'sm' | 'md'

withDefaults(
  defineProps<{
    text: string
    tone?: TagTone
    size?: TagSize
  }>(),
  { tone: 'info', size: 'sm' },
)
</script>

<style scoped lang="scss">
.aichar-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px var(--space-2);
  border-radius: var(--radius-xs);
  border: var(--border-hairline) solid transparent;
  line-height: var(--lh-tight);
  letter-spacing: 0.02em;
}

.aichar-tag__text {
  font-weight: var(--fw-bold);
}

.aichar-tag--sm .aichar-tag__text {
  font-size: var(--fx-xs);
}

.aichar-tag--md {
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-sm);
}

.aichar-tag--md .aichar-tag__text {
  font-size: var(--fx-sm);
}

.aichar-tag--new {
  background: var(--danger);
  color: var(--text-inv);
  box-shadow: var(--shadow-sm);
}

.aichar-tag--up {
  background: var(--rarity-5-soft);
  color: var(--rarity-5);
  border-color: var(--rarity-5);
}

.aichar-tag--limited {
  background: var(--warning-soft);
  color: var(--warning);
  border-color: var(--warning);
}

.aichar-tag--info {
  background: var(--bg-input);
  color: var(--text-2);
  border-color: var(--line);
}
</style>
