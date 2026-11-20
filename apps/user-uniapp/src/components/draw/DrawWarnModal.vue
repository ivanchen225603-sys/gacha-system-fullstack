<template>
  <aichar-modal :visible="visible" position="center" :mask-closable="false" @close="close">
    <view class="warn">
      <text class="warn__title">{{ warn?.title ?? '' }}</text>
      <text class="warn__desc">{{ warn?.desc ?? '' }}</text>

      <view class="warn__acts">
        <aichar-button
          v-for="action in actions"
          :key="action.key"
          :type="action.type"
          size="md"
          :block="true"
          :label="action.label"
          :disabled="action.disabled === true"
          @click="onAction(action.key)"
        />
      </view>

      <text v-if="disabledReason" class="warn__reason">{{ disabledReason }}</text>
    </view>
  </aichar-modal>
</template>

<script setup lang="ts">
/**
 * DrawWarnModal（理性消费提示，01 §4.7 / 02 §2.4 ConsumeWarnModal）
 *
 * 三条硬要求：
 *  1. 标题 / 正文 / 出口**全部由 U06 的 `consumeWarn` 下发**，组件不写一句业务文案；
 *  2. 出口数量与顺序照服务端数组渲染，不在前端增删（三出口才会都被走查到）；
 *  3. 蒙层不可点关闭（`Modal` 的 `@close` 只由 Esc 触发），避免误触跳过提示。
 */
import { computed } from 'vue'

import type { ConsumeWarn } from '@aichar/shared/schema'

const props = withDefaults(
  defineProps<{
    visible: boolean
    /** 服务端下发的提示内容；为空则什么都不渲染 */
    warn?: ConsumeWarn | null
  }>(),
  { warn: null },
)

const emit = defineEmits<{ action: [key: string]; 'update:visible': [value: boolean] }>()

const actions = computed(() => props.warn?.actions ?? [])

/** 被禁用的出口要给出原因，否则用户只会觉得按钮坏了 */
const disabledReason = computed<string>(() => {
  const blocked = actions.value.find((action) => action.disabled === true)
  return blocked?.reason ?? ''
})

function close(): void {
  emit('update:visible', false)
}

function onAction(key: string): void {
  emit('action', key)
}
</script>

<style scoped lang="scss">
.warn {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  min-width: 280px;
  border-radius: var(--radius-lg);
  background: var(--bg-card-solid);
}

.warn__title {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.warn__desc {
  font-size: var(--fx-sm);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.warn__acts {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.warn__reason {
  font-size: var(--fx-xs);
  color: var(--text-3);
}
</style>
