<template>
  <aichar-modal
    :visible="visible"
    :position="position"
    :mask-closable="maskClosable"
    @update:visible="onVisibleChange"
    @close="emit('close')"
  >
    <view class="aichar-confirm">
      <text class="aichar-confirm__title">{{ title }}</text>
      <text v-if="desc" class="aichar-confirm__desc">{{ desc }}</text>
      <text v-if="costText" class="aichar-confirm__cost">{{ costText }}</text>

      <view v-if="bannerText" class="aichar-confirm__banner">
        <text class="aichar-confirm__banner-text">{{ bannerText }}</text>
      </view>

      <view class="aichar-confirm__actions">
        <aichar-button
          v-for="action in visibleActions"
          :key="action.key"
          :type="action.type"
          size="md"
          block
          :disabled="action.disabled"
          @click="onAction(action)"
        >
          <view class="aichar-confirm__action">
            <text class="aichar-confirm__action-label">{{ action.label }}</text>
            <text v-if="action.reason" class="aichar-confirm__action-reason">{{ action.reason }}</text>
          </view>
        </aichar-button>
      </view>
    </view>
  </aichar-modal>
</template>

<script setup lang="ts">
/**
 * ConfirmModal（A 组基座，02 §2.2）
 *
 * ★ 关键约束：`actions` 里带 `payType` 的项会按 **支付能力矩阵** 过滤。
 *   iOS 小程序 `diamond=false` → 钻石按钮**不渲染（v-if，不是 display:none）**，
 *   同时自动注入警示条。组件里没有任何 `if (isIOS)`，只认 capabilities。
 */
import { computed, onBeforeUnmount, watch } from 'vue'
import AicharButton from './Button.vue'
import AicharModal from './Modal.vue'
import { getPayCapabilities } from '@aichar/platform'
import { PAY_TYPE } from '@aichar/shared/types'

type ActionType = 'primary' | 'ghost' | 'danger'
type PayTypeValue = 1 | 2 | 3

export interface ConfirmAction {
  key: string
  label: string
  type: ActionType
  disabled?: boolean
  reason?: string
  /** 该按钮对应的支付方式；给了就会按能力矩阵过滤 */
  payType?: PayTypeValue
}

const props = withDefaults(
  defineProps<{
    visible: boolean
    title: string
    desc?: string
    costText?: string
    banner?: string
    actions: ConfirmAction[]
    position?: 'center' | 'bottom'
    maskClosable?: boolean
  }>(),
  {
    desc: '',
    costText: '',
    banner: '',
    position: 'center',
    maskClosable: true,
  },
)

const emit = defineEmits<{
  action: [key: string]
  close: []
  'update:visible': [value: boolean]
}>()

const capabilities = computed(() => getPayCapabilities())

function isAllowed(payType?: PayTypeValue): boolean {
  if (!payType) return true
  if (payType === PAY_TYPE.FREE) return capabilities.value.free
  if (payType === PAY_TYPE.TICKET) return capabilities.value.ticket
  return capabilities.value.diamond
}

/** 能力不允许的项直接不进入渲染列表 → DOM 里不存在 */
const visibleActions = computed<ConfirmAction[]>(() => props.actions.filter((action) => isAllowed(action.payType)))

/** 有支付按钮被能力矩阵挡掉时，自动补一条警示条（文案可由调用方覆盖） */
const bannerText = computed<string>(() => {
  if (props.banner) return props.banner
  const blockedDiamond = props.actions.some(
    (action) => action.payType === PAY_TYPE.DIAMOND && !capabilities.value.diamond,
  )
  return blockedDiamond ? '当前端仅可使用免费次数或抽卡券' : ''
})

function onAction(action: ConfirmAction): void {
  if (action.disabled) return
  emit('action', action.key)
}

function onVisibleChange(value: boolean): void {
  emit('update:visible', value)
  if (!value) emit('close')
}

function onKey(event: KeyboardEvent): void {
  if (!props.visible) return
  if (event.key === 'Escape') {
    event.preventDefault()
    onVisibleChange(false)
    return
  }
  if (event.key === 'Enter') {
    const primary = visibleActions.value.find((action) => action.type === 'primary' && !action.disabled)
    const fallback = visibleActions.value.find((action) => !action.disabled)
    const target = primary ?? fallback
    if (target) {
      event.preventDefault()
      onAction(target)
    }
  }
}

watch(
  () => props.visible,
  (visible) => {
    if (typeof window === 'undefined') return
    if (visible) window.addEventListener('keydown', onKey)
    else window.removeEventListener('keydown', onKey)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey)
})
</script>

<style scoped lang="scss">
.aichar-confirm {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.aichar-confirm__title {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.aichar-confirm__desc {
  font-size: var(--fx-sm);
  color: var(--text-2);
  line-height: var(--lh-base);
}

.aichar-confirm__cost {
  font-variant-numeric: tabular-nums;
  font-size: var(--fx-sm);
  color: var(--accent);
}

.aichar-confirm__banner {
  margin-top: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
}

.aichar-confirm__banner-text {
  font-size: var(--fx-xs);
  color: var(--danger);
}

.aichar-confirm__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

.aichar-confirm__action {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.aichar-confirm__action-label {
  font-size: var(--fx-base);
}

.aichar-confirm__action-reason {
  font-size: var(--fx-xs);
  opacity: 0.8;
}
</style>
