<template>
  <view v-if="visible" class="aichar-modal" :class="`aichar-modal--${position}`">
    <view class="aichar-modal__mask" @tap="onMaskTap" />
    <!-- 小程序必须 catchtouchmove 防滚动穿透；H5 用 lockScroll 锁 body -->
    <view class="aichar-modal__panel" @touchmove.stop.prevent="noop">
      <slot />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * Modal（A 组基座，02 §2.2）
 * - H5：支持 Esc 关闭 + 锁定 body 滚动
 * - 小程序：`catchtouchmove` 阻止滚动穿透（@touchmove.stop.prevent）
 * - position: center（居中弹窗）/ bottom（底部弹层）
 */
import { onBeforeUnmount, watch } from 'vue'
import { getPlatform } from '@aichar/platform'

type ModalPosition = 'center' | 'bottom'

const props = withDefaults(
  defineProps<{
    visible: boolean
    position?: ModalPosition
    maskClosable?: boolean
    lockScroll?: boolean
  }>(),
  { position: 'center', maskClosable: true, lockScroll: true },
)

const emit = defineEmits<{ 'update:visible': [value: boolean]; close: [] }>()

function noop(): void {
  /* 仅用于阻止滚动穿透 */
}

function close(): void {
  emit('update:visible', false)
  emit('close')
}

function onMaskTap(): void {
  if (!props.maskClosable) return
  close()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}

let bound = false

function bindEsc(): void {
  const platform = getPlatform()
  if (platform.capabilities.name !== 'h5') return
  const win = globalThis as unknown as { addEventListener?: typeof window.addEventListener }
  win.addEventListener?.('keydown', onKeydown as unknown as (event: Event) => void)
  bound = true
}

function unbindEsc(): void {
  if (!bound) return
  const win = globalThis as unknown as { removeEventListener?: typeof window.removeEventListener }
  win.removeEventListener?.('keydown', onKeydown as unknown as (event: Event) => void)
  bound = false
}

watch(
  () => props.visible,
  (value) => {
    if (value) bindEsc()
    else unbindEsc()
  },
  { immediate: true },
)

onBeforeUnmount(unbindEsc)
</script>

<style scoped lang="scss">
.aichar-modal {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: var(--z-modal);
  display: flex;
  justify-content: center;
}

.aichar-modal--center {
  align-items: center;
  padding: var(--space-5);
}

.aichar-modal--bottom {
  align-items: flex-end;
}

.aichar-modal__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: var(--bg-glass);
  backdrop-filter: blur(8px);
  animation: aichar-modal-fade var(--dur-fast) var(--ease-out);
}

.aichar-modal__panel {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 460px;
  /* vh 兜底 + dvh 覆盖：H5 移动浏览器里 vh 按"大视口"算（含地址栏），
     弹层顶部会被地址栏盖住。不支持 dvh 的内核会丢掉第二行，自动回退到 vh。 */
  max-height: 86vh;
  max-height: 86dvh;
  overflow-y: auto;
  background: var(--bg-card-solid);
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow);
  padding: var(--space-5);
  animation: aichar-modal-pop var(--dur-base) var(--ease-out);
}

.aichar-modal--bottom .aichar-modal__panel {
  max-width: 640px;
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  padding-bottom: calc(var(--space-5) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  animation: aichar-modal-slide var(--dur-base) var(--ease-out);
}

@keyframes aichar-modal-fade {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes aichar-modal-pop {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.97);
  }

  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes aichar-modal-slide {
  from {
    opacity: 0;
    transform: translateY(24px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
