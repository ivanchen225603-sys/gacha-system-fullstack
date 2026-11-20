<template>
  <view class="aichar-section-title">
    <view class="aichar-section-title__main">
      <view class="aichar-section-title__bar" aria-hidden="true" />
      <view class="aichar-section-title__texts">
        <text class="aichar-section-title__title">{{ title }}</text>
        <text v-if="sub" class="aichar-section-title__sub">{{ sub }}</text>
      </view>
    </view>
    <view
      v-if="more"
      class="aichar-section-title__more"
      hover-class="is-pressed"
      role="button"
      @tap.stop="onMore"
      @click.stop="onMore"
    >
      <text class="aichar-section-title__more-text">{{ more }}</text>
      <text class="aichar-section-title__arrow" aria-hidden="true">›</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * SectionTitle（A 组基座，02 §2.2 —— 原型里出现 22 次，最高频的布局单元）。
 * 优化移动端标题与副标题同行挤压：主标题与右侧更多按钮保持不折行，副标题支持自动换行。
 */
withDefaults(
  defineProps<{
    title: string
    sub?: string
    more?: string
  }>(),
  { sub: '', more: '' },
)

const emit = defineEmits<{ more: [] }>()

let lastTapAt = 0

function onMore(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('more')
}
</script>

<style scoped lang="scss">
.aichar-section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2-5);
  margin: var(--space-4) 0 var(--space-2-5);
}

.aichar-section-title__main {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  flex: 1;
}

.aichar-section-title__bar {
  align-self: center;
  width: 4px;
  height: 16px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  box-shadow: var(--glow);
}

.aichar-section-title__texts {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px var(--space-2);
  min-width: 0;
}

.aichar-section-title__title {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.aichar-section-title__sub {
  font-size: var(--fx-xs);
  color: var(--text-3);
  line-height: 1.35;
}

.aichar-section-title__more {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: var(--space-0-5) var(--space-2-5);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .aichar-section-title__more:hover {
    background: var(--bg-hover);
    border-color: var(--line-2);
  }
}

.aichar-section-title__more.is-pressed,
.aichar-section-title__more:active {
  transform: scale(0.96);
}

.aichar-section-title__more-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--accent);
  white-space: nowrap;
}

.aichar-section-title__arrow {
  font-size: var(--fx-sm);
  color: var(--accent);
  line-height: 1;
}
</style>
