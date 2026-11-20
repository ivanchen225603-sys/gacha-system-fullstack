<template>
  <view v-if="current" class="aichar-toast-host" :class="`aichar-toast-host--${current.tone}`">
    <view class="aichar-toast">
      <text class="aichar-toast__text">{{ current.message }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * Toast（A 组基座，02 §2.2）
 *
 * 两种用法：
 *  1. 受控：`<Toast :message="msg" :duration="1600" @close="msg=''" />`
 *  2. 全局：在 App.vue 挂一个 `<Toast />`，任何地方调 `platform.toast.show('...')`
 *
 * 小程序差异：必须 `position: fixed` 且避开 tabBar（底部留出 `--layout-tabbar-h`）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getPlatform } from '@aichar/platform'
import type { ToastPayload } from '@aichar/platform'

type ToastTone = 'info' | 'success' | 'error'

const props = withDefaults(
  defineProps<{
    message?: string
    duration?: number
    tone?: ToastTone
  }>(),
  { message: '', duration: 1600, tone: 'info' },
)

const emit = defineEmits<{ close: [] }>()

const pushed = ref<ToastPayload | null>(null)
let unsubscribe: (() => void) | null = null

onMounted(() => {
  unsubscribe = getPlatform().toast.subscribe((payload) => {
    pushed.value = payload
    if (payload === null) emit('close')
  })
})

onBeforeUnmount(() => {
  unsubscribe?.()
})

/** 受控 message 优先；否则展示平台推送的 payload */
const current = computed<ToastPayload | null>(() => {
  if (props.message) {
    return { message: props.message, tone: props.tone, durationMs: props.duration }
  }
  return pushed.value
})
</script>

<style scoped lang="scss">
.aichar-toast-host {
  position: fixed;
  left: 0;
  right: 0;
  top: calc(var(--layout-nav-h) + var(--space-4));
  bottom: calc(var(--layout-tabbar-h) + var(--space-4));
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 0 var(--space-4);
  z-index: var(--z-toast);
  pointer-events: none;
}

.aichar-toast {
  max-width: 80%;
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-pill);
  background: var(--bg-elev);
  border: var(--border-hairline) solid var(--line-2);
  box-shadow: var(--shadow);
  animation: aichar-toast-in var(--dur-base) var(--ease-out);
}

.aichar-toast__text {
  font-size: var(--fx-sm);
  color: var(--text-1);
}

.aichar-toast-host--success .aichar-toast {
  border-color: var(--success);
  background: var(--success-soft);
  box-shadow: 0 4px 20px var(--success-soft);
}

.aichar-toast-host--success .aichar-toast__text {
  color: var(--success);
  font-weight: var(--fw-medium);
}

.aichar-toast-host--error .aichar-toast {
  border-color: var(--danger);
  background: var(--danger-soft);
  box-shadow: 0 4px 20px var(--danger-soft);
}

.aichar-toast-host--error .aichar-toast__text {
  color: var(--danger);
  font-weight: var(--fw-medium);
}

@keyframes aichar-toast-in {
  from {
    transform: translateY(-8px);
    opacity: 0;
  }

  to {
    transform: translateY(0);
    opacity: 1;
  }
}
</style>
