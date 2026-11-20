<template>
  <view
    class="aichar-chip"
    :class="{ 'is-active': active, 'is-disabled': disabled }"
    :hover-class="disabled ? 'none' : 'is-pressed'"
    role="button"
    :aria-pressed="active ? 'true' : 'false'"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <text v-if="icon" class="aichar-chip__icon" aria-hidden="true">{{ icon }}</text>
    <text class="aichar-chip__label">{{ label }}</text>
    <text v-if="value !== ''" class="aichar-chip__value">{{ value }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * Chip（A 组基座，02 §2.2）
 * 用途：钱包条（钻石/券/免费）与筛选条共用同一组件 —— 所以只认 label/value/active，不认业务含义。
 */
const props = withDefaults(
  defineProps<{
    label: string
    value?: string | number
    active?: boolean
    icon?: string
    disabled?: boolean
  }>(),
  { value: '', active: false, icon: '', disabled: false },
)

const emit = defineEmits<{ click: [] }>()

let lastTapAt = 0

function onTap(): void {
  if (props.disabled) return
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('click')
}
</script>

<style scoped lang="scss">
@use '../styles/mixins.scss' as mixins;

.aichar-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: 30px;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  color: var(--text-2);
  line-height: var(--lh-tight);
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.aichar-chip.is-pressed,
.aichar-chip:active {
  background: var(--bg-hover);
  transform: scale(0.97);
}

@media (hover: hover) {
  .aichar-chip:hover {
    background: var(--bg-hover);
    border-color: var(--line-2);
    color: var(--text-1);
  }
}

.aichar-chip.is-active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: var(--fw-bold);
}

.aichar-chip.is-disabled {
  opacity: 0.45;
  pointer-events: none;
  cursor: not-allowed;
}

.aichar-chip__icon {
  font-size: var(--fx-xs);
  color: var(--accent);
}

.aichar-chip__label {
  font-size: var(--fx-sm);
}

.aichar-chip__value {
  @include mixins.tabular;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}
</style>
