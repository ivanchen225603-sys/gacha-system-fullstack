<template>
  <view
    class="mine-row"
    :class="[`mine-row--${tone}`, { 'is-disabled': disabled }]"
    hover-class="is-pressed"
    role="button"
    :aria-disabled="disabled ? 'true' : 'false'"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <view v-if="icon" class="mine-row__icon">
      <text class="mine-row__icon-text">{{ icon }}</text>
    </view>
    <view class="mine-row__main grow">
      <text class="mine-row__label">{{ label }}</text>
    </view>
    <view class="mine-row__right">
      <text v-if="meta" class="t-xs dim mine-row__meta">{{ meta }}</text>
      <slot name="right">
        <text v-if="arrow" class="mine-row__arrow" aria-hidden="true">›</text>
      </slot>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 我的域的通用行（页 26 我的 / 页 27 设置 共用）。
 * 采用左图标 + 标题、右补充说明 + 箭头的单行舒展排版，避免上下堆叠造成行高臃肿与拥挤。
 *
 * `tone="danger"` 只给"退出登录"这类**破坏性入口**用：文案与图标走 `--danger`，
 * 不额外加背景（红底在大面积列表里会变成"每行都在报警"，反而没有重点）。
 */
const props = withDefaults(
  defineProps<{
    label: string
    /** 右侧补充说明（如"7套圣域主题"） */
    meta?: string
    /** 左侧符号图标（不引字体图标，用文本符号） */
    icon?: string
    arrow?: boolean
    disabled?: boolean
    /** 视觉语气：默认中性；danger 仅用于退出登录这类破坏性入口 */
    tone?: 'default' | 'danger'
  }>(),
  { meta: '', icon: '', arrow: true, disabled: false, tone: 'default' },
)

const emit = defineEmits<{ click: [] }>()

let lastTapAt = 0

function onTap(): void {
  if (props.disabled) return
  const at = Date.now()
  if (at - lastTapAt < 250) return
  lastTapAt = at
  emit('click')
}
</script>

<style scoped lang="scss">
.mine-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  min-height: 56px;
  padding: var(--space-3) var(--space-4);
  border-bottom: var(--border-hairline) solid var(--line);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out);
}

.mine-row:last-child {
  border-bottom: none;
}

.mine-row.is-pressed,
.mine-row:active {
  background: var(--bg-hover);
}

@media (hover: hover) {
  .mine-row:hover {
    background: var(--bg-hover);
  }
}

.mine-row:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.mine-row.is-disabled {
  opacity: 0.45;
  pointer-events: none;
  cursor: not-allowed;
}

.mine-row__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
}

.mine-row__icon-text {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.mine-row__main {
  display: flex;
  flex-direction: row;
  align-items: center;
  min-width: 0;
}

.mine-row__label {
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  white-space: nowrap;
}

.mine-row__right {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  flex-shrink: 1;
}

.mine-row__meta {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 150px;
}

.mine-row__arrow {
  font-size: var(--fx-lg);
  line-height: 1;
  color: var(--text-3);
  flex: none;
}

.mine-row--danger .mine-row__icon {
  background: var(--danger-soft);
  border-color: var(--danger-soft);
}

.mine-row--danger .mine-row__icon-text,
.mine-row--danger .mine-row__label {
  color: var(--danger);
}
</style>
