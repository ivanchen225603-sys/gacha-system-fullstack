<template>
  <view
    class="aichar-btn"
    :class="[`aichar-btn--${type}`, `aichar-btn--${size}`, { 'is-block': block, 'is-disabled': isDisabled }]"
    :hover-class="isDisabled ? 'none' : 'is-pressed'"
    :aria-disabled="isDisabled ? 'true' : 'false'"
    role="button"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <view v-if="loading" class="aichar-btn__spinner" aria-hidden="true" />
    <text v-else-if="icon" class="aichar-btn__icon" aria-hidden="true">{{ icon }}</text>
    <text v-if="label" class="aichar-btn__label">{{ label }}</text>
    <slot v-else />
  </view>
</template>

<script setup lang="ts">
/**
 * Button（A 组基座，02 §2.2）
 *
 * 三端差异（收敛在这里，页面不感知）：
 *  - H5：`:hover` / `:focus-visible` 描边（键盘可达）
 *  - 小程序：`@tap.stop` 防穿透冒泡
 *  - App：主按钮可触发一次轻震动（受设置开关控制）
 */
import { computed } from 'vue'
import { getPlatform } from '@aichar/platform'

type ButtonType = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

const props = withDefaults(
  defineProps<{
    type?: ButtonType
    size?: ButtonSize
    block?: boolean
    disabled?: boolean
    loading?: boolean
    /** 图标用文本/emoji 占位，避免引入字体图标文件（小程序 @font-face 受限） */
    icon?: string
    label?: string
    /** 关闭震动（如批量操作） */
    haptic?: boolean
  }>(),
  {
    type: 'primary',
    size: 'md',
    block: false,
    disabled: false,
    loading: false,
    icon: '',
    label: '',
    haptic: true,
  },
)

const emit = defineEmits<{ click: [event: unknown] }>()

const isDisabled = computed<boolean>(() => props.disabled || props.loading)

let lastTapAt = 0

function onTap(event: unknown): void {
  if (isDisabled.value) return
  // H5 上 @tap 与 @click 可能各触发一次，合并成一次点击
  const at = Date.now()
  if (at - lastTapAt < 250) return
  lastTapAt = at
  if (props.type === 'primary' && props.haptic) {
    const platform = getPlatform()
    if (platform.capabilities.canVibrate) platform.haptics.vibrateShort()
  }
  emit('click', event)
}
</script>

<style scoped lang="scss">
@use '../styles/mixins.scss' as mixins;

.aichar-btn {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: 40px;
  max-width: 100%;
  padding: 0 var(--space-4);
  border-radius: var(--radius-md);
  border: var(--border-hairline) solid transparent;
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  letter-spacing: 0.01em;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out), filter var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
  user-select: none;
}

.aichar-btn.is-block {
  display: flex;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

.aichar-btn.is-pressed,
.aichar-btn:active {
  transform: translateY(1px) scale(0.99);
  filter: brightness(0.95);
}

.aichar-btn.is-disabled {
  opacity: 0.45;
  pointer-events: none;
  cursor: not-allowed;
}

.aichar-btn--primary {
  background: var(--grad-btn);
  color: var(--text-inv);
  box-shadow: var(--glow);
}

.aichar-btn--secondary {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--line-2);
}

.aichar-btn--ghost {
  background: var(--bg-input);
  color: var(--text-1);
  border-color: var(--line-2);
}

.aichar-btn--danger {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: var(--danger-soft);
}

.aichar-btn--sm {
  min-height: 30px;
  padding: 0 var(--space-3);
  font-size: var(--fx-sm);
  border-radius: var(--radius-sm);
}

.aichar-btn--lg {
  min-height: 48px;
  padding: 0 var(--space-6);
  font-size: var(--fx-md);
  border-radius: var(--radius-lg);
}

.aichar-btn__icon {
  font-size: var(--fx-md);
}

.aichar-btn__label {
  @include mixins.ellipsis;
}

.aichar-btn__spinner {
  width: 14px;
  height: 14px;
  border-radius: var(--radius-pill);
  border: 2px solid var(--text-inv);
  border-top-color: transparent;
  animation: aichar-btn-spin 720ms linear infinite;
}

.aichar-btn--ghost .aichar-btn__spinner,
.aichar-btn--secondary .aichar-btn__spinner {
  border-color: var(--accent);
  border-top-color: transparent;
}

@keyframes aichar-btn-spin {
  to {
    transform: rotate(360deg);
  }
}

// H5/桌面：hover 与键盘焦点（小程序无 hover，忽略即可）
@media (hover: hover) {
  .aichar-btn--ghost:hover,
  .aichar-btn--secondary:hover {
    background: var(--bg-hover);
    border-color: var(--accent);
  }

  .aichar-btn--primary:hover {
    filter: brightness(1.06);
    transform: translateY(-1px);
  }

  .aichar-btn--danger:hover {
    filter: brightness(1.06);
  }
}

.aichar-btn:focus-visible {
  @include mixins.focus-ring;
}
</style>
