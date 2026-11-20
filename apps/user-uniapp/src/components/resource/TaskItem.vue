<template>
  <view class="task-item" :class="{ 'is-claimed': task.claimed, 'is-ready': task.completed && !task.claimed }">
    <view class="task-item__icon" :class="`task-item__icon--${task.group}`" aria-hidden="true">
      <text class="task-item__icon-text">{{ groupIcon }}</text>
    </view>

    <view class="task-item__main">
      <view class="task-item__title-row">
        <text class="task-item__name">{{ task.name }}</text>
        <aichar-tag v-if="task.claimed" text="已领取" tone="info" />
        <aichar-tag v-else-if="task.completed" text="可领取" tone="up" />
        <view class="task-item__reward-pill">
          <text class="task-item__reward">✦ {{ task.rewardText }}</text>
        </view>
      </view>

      <text v-if="task.desc" class="task-item__desc">{{ task.desc }}</text>

      <!-- 进度：数值全部来自 U20 的 progress / target，前端只做除法画条 -->
      <view class="task-item__progress">
        <view class="task-item__track">
          <view class="task-item__fill" :class="{ 'is-done': task.completed }" :style="{ width: percentText }" />
        </view>
        <text class="task-item__progress-text num">{{ task.progress }}/{{ task.target }}</text>
      </view>
    </view>

    <view class="task-item__side">
      <aichar-button
        :type="buttonType"
        size="sm"
        :disabled="buttonDisabled || busy"
        :loading="busy"
        :label="buttonLabel"
        @click="onTap"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * TaskItem（资源域业务块，S7 —— 02 §3.1 计划里的 `TaskItem`）
 *
 * 与商店卡 / 券卡同一套结构：左图（分组符号）+ 右文 + 右侧动作。
 * 分组图标按 `task.group` 枚举取符号，不按中文组名匹配（后台改文案不会失配）。
 *
 * 已领取项只降权到"不可点"，文字颜色走 `--text-2/3`，不整体压透明度，
 * 保证低对比度主题下仍能读清（05 §4.4：降低强度但不至于看不清）。
 */
import { computed } from 'vue'

import type { Task } from '@aichar/shared/schema'
import type { TaskAction } from '@aichar/shared/types'

type ButtonType = 'primary' | 'ghost' | 'danger'

const props = withDefaults(
  defineProps<{
    task: Task
    /** 该任务是否正在领取 */
    busy?: boolean
  }>(),
  { busy: false },
)

const emit = defineEmits<{ claim: [taskId: string]; goto: [action: TaskAction] }>()

/** 任务分组 → 符号（分组枚举只有 daily / growth） */
const GROUP_ICON: Record<Task['group'], string> = { daily: '✦', growth: '◈' }

const groupIcon = computed<string>(() => GROUP_ICON[props.task.group] ?? '·')

const percent = computed<number>(() => {
  if (props.task.target <= 0) return 0
  const value = (props.task.progress / props.task.target) * 100
  return Math.max(0, Math.min(100, Math.round(value)))
})

const percentText = computed<string>(() => `${percent.value}%`)

const buttonLabel = computed<string>(() => {
  if (props.task.claimed) return '已领取'
  if (props.task.completed) return '领取'
  if (props.task.action === 'claim') return '未达成'
  return '去完成'
})

const buttonType = computed<ButtonType>(() => {
  if (props.task.completed && !props.task.claimed) return 'primary'
  return 'ghost'
})

const buttonDisabled = computed<boolean>(() => {
  if (props.task.claimed) return true
  if (props.task.completed) return false
  return props.task.action === 'claim'
})

function onTap(): void {
  if (buttonDisabled.value || props.busy) return
  if (props.task.completed) {
    emit('claim', props.task.taskId)
    return
  }
  emit('goto', props.task.action)
}
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.task-item {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  transition: border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

/* 可领取：描边提亮一档，是页面上唯一的"该你动手了"信号 */
.task-item.is-ready {
  border-color: var(--line-2);
}

.task-item.is-claimed {
  background: var(--bg-1);
  border-color: var(--line);
  box-shadow: none;
}

.task-item.is-claimed .task-item__name {
  color: var(--text-2);
}

.task-item__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: var(--radius-md);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.task-item__icon--daily {
  background: var(--accent-soft);
  border-color: var(--line-2);
}

.task-item__icon--growth {
  background: var(--rarity-4-soft);
  border-color: var(--rarity-4);
}

.task-item__icon-text {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.task-item__icon--growth .task-item__icon-text {
  color: var(--rarity-4);
}

.task-item.is-claimed .task-item__icon {
  background: var(--bg-input);
  border-color: var(--line);
}

.task-item.is-claimed .task-item__icon-text {
  color: var(--text-3);
}

.task-item__main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-1);
}

.task-item__title-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.task-item__name {
  min-width: 0;
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.task-item__desc {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.task-item__progress {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  margin-top: 2px;
}

.task-item__track {
  flex: 1;
  min-width: 0;
  height: 7px;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  overflow: hidden;
}

.task-item__fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  transition: width var(--dur-base) var(--ease-out);
}

.task-item__fill.is-done {
  background: var(--success);
}

.task-item__progress-text {
  flex: none;
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

.task-item__reward-pill {
  flex: none;
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--accent-soft);
}

.task-item.is-claimed .task-item__reward-pill {
  background: var(--bg-input);
}

.task-item__reward {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.task-item.is-claimed .task-item__reward {
  color: var(--text-3);
}

.task-item__side {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
}

/* 移动端：卡片动作是主交互，按钮热区补到 44px（sm 尺寸视觉不变，只加高） */
@include bp.down(md) {
  .task-item__side :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
