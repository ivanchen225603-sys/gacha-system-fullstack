<template>
  <view
    class="toggle"
    hover-class="is-pressed"
    role="switch"
    :aria-checked="checked ? 'true' : 'false'"
    :aria-disabled="saving ? 'true' : 'false'"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <view v-if="icon" class="toggle__icon" aria-hidden="true">
      <text class="toggle__icon-text">{{ icon }}</text>
    </view>
    <view class="toggle__main grow">
      <text class="toggle__label">{{ label }}</text>
      <text v-if="desc" class="toggle__desc">{{ desc }}</text>
    </view>
    <!-- 自绘开关：不用原生 switch，避免三端尺寸/配色不一致，也避免出现非主题色值 -->
    <view class="toggle__track" :class="{ 'is-on': checked }">
      <view class="toggle__knob" :class="{ 'is-on': checked }" />
      <view v-if="saving" class="toggle__saving" />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 设置项开关（页 27 使用；放 `components/mine/` 而不是 ui 包，理由同 MineRow）。
 *
 * 结构与 MineRow 对齐（左图标 + 标题/说明 + 右侧控件），这样"设置"页里
 * 普通行与开关行看起来是同一张表里的同一种行，不会一行有图标一行没有。
 */
const props = withDefaults(
  defineProps<{
    label: string
    desc?: string
    checked: boolean
    /** 该项正在提交：显示一点微反馈并挡住连点 */
    saving?: boolean
    /** 左侧符号图标（与 MineRow 同一套文本符号） */
    icon?: string
  }>(),
  { desc: '', saving: false, icon: '' },
)

const emit = defineEmits<{ toggle: [value: boolean] }>()

let lastTapAt = 0

function onTap(): void {
  if (props.saving) return
  const at = Date.now()
  if (at - lastTapAt < 250) return
  lastTapAt = at
  emit('toggle', !props.checked)
}
</script>

<style scoped lang="scss">
.toggle {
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

.toggle:last-child {
  border-bottom: none;
}

.toggle.is-pressed,
.toggle:active {
  background: var(--bg-hover);
}

@media (hover: hover) {
  .toggle:hover {
    background: var(--bg-hover);
  }
}

.toggle:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.toggle__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: var(--radius-md);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.toggle__icon-text {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

.toggle__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-0);
  min-width: 0;
}

.toggle__label {
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
}

.toggle__desc {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.toggle__track {
  position: relative;
  width: 44px;
  height: 24px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line-2);
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}

.toggle__track.is-on {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.toggle__knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-pill);
  background: var(--text-3);
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.toggle__knob.is-on {
  transform: translateX(20px);
  background: var(--accent);
}

.toggle__saving {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-pill);
  background: var(--bg-hover);
}
</style>
