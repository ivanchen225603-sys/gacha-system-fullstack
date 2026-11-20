<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="任务中心" :back="true" right-slot="钱包" @back="back" @right="go('/pages/resource/wallet')" />
    <aichar-pc-nav current="shop" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="当前没有可参与的任务"
          empty-action-text="刷新"
          @retry="load"
        >
          <view class="tasks">
            <!-- 奖励到账会直接改钱包，所以这里始终显示三个币种，领取后立刻能看到变化 -->
            <CurrencyBar
              :diamond="user.diamond"
              :ticket="user.ticket"
              :dust="user.wallet?.dust ?? 0"
              :free="user.freeToday"
              highlight="ticket"
            />

            <view class="tasks__head">
              <view class="tasks__head-item">
                <text class="tasks__head-label">每日任务重置</text>
                <text class="tasks__head-value num">{{ resetText }}</text>
              </view>
              <view class="tasks__head-item">
                <text class="tasks__head-label">可领取奖励</text>
                <text class="tasks__head-value num">{{ resource.unclaimedCount }} 个</text>
              </view>
            </view>

            <!-- 分组与组名都来自 U20（group / groupLabel），前端不写"每日 / 成长"这张表 -->
            <view v-for="group in groups" :key="group.key" class="tasks__group">
              <aichar-section-title :title="`${group.label}任务`" :sub="groupSub(group.list)" />
              <TaskItem
                v-for="task in group.list"
                :key="task.taskId"
                :task="task"
                :busy="resource.isClaiming(task.taskId)"
                @claim="onClaim"
                @goto="onGoto"
              />
            </view>

            <text class="tasks__hint">
              进度由服务端统计：抽卡、浏览公示页等行为达成后进度会自动推进；已达成但未领取的奖励不会过期，
              每日任务在重置时间点后重新开始。
            </text>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 18 · 任务中心（02 §1.7 resource/tasks，U20 列表 + U21 领取）
 *
 * 四件必须做对的事：
 *  1. **进度条**：`progress/target` 全部来自 U20，前端只做除法，不自己数抽卡次数；
 *  2. **领取闭环**：完成后点「领取」调 U21（幂等键在 store 里生成），成功后
 *     任务置为已领取、`unclaimedCount` 递减、钱包按返回的 `currency` 快照更新；
 *     已领取的按钮置灰不可再点，避免重复请求；
 *  3. **每日重置**：`dailyResetAt` 是服务端给的时间戳，这里只做递减显示（`countdownText`），
 *     不在前端重新计算"明天几点"；
 *  4. **未完成也要有去处**：`action` 不是 `claim` 的任务给「去完成」并跳到对应页面，
 *     卡池/图鉴是 tabBar 页，小程序必须用 `switchTab` 而不是 `to`。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { HttpError } from '@aichar/shared'
import { ERROR_CODE } from '@aichar/shared/schema'
import type { Task } from '@aichar/shared/schema'
import type { TaskAction } from '@aichar/shared/types'
import { countdownText } from '@aichar/shared/format'
import CurrencyBar from '@/components/resource/CurrencyBar.vue'
import TaskItem from '@/components/resource/TaskItem.vue'
import { useTheme } from '@/composables/useTheme'
import { useResourceStore } from '@/stores/resource'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const resource = useResourceStore()
const user = useUserStore()
const { rootClass } = useTheme()

const errorText = ref<string>('')
/** 每秒推进一次，只用于"重置倒计时"的递减显示 */
const nowTick = ref<number>(Date.now())
/** 跨过重置点后只自动重取一次，避免每次 tick 都发请求 */
const resetReloaded = ref<boolean>(false)
let timer: ReturnType<typeof setInterval> | null = null

const groups = computed(() => resource.taskGroups)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (resource.tasks === null) return 'loading'
  return resource.taskList.length > 0 ? 'ready' : 'empty'
})

/**
 * 重置倒计时：`dailyResetAt` 是服务端时间戳，取值那一刻已经校正过服务端与本机的偏差，
 * 所以这里只做"目标时间 - 当前时间"的递减，不再叠加任何时区/零点推算。
 */
const resetText = computed<string>(() => {
  const resetAt = resource.dailyResetAt
  if (!resetAt) return '--'
  const remain = resetAt - nowTick.value
  if (remain <= 0) return '即将重置'
  return countdownText(remain, 'dh')
})

function groupSub(list: Task[]): string {
  const claimed = list.filter((task) => task.claimed).length
  const completed = list.filter((task) => task.completed && !task.claimed).length
  const pieces = [`${list.length} 个`, `${claimed}/${list.length} 已领取`]
  if (completed > 0) pieces.push(`${completed} 个可领取`)
  return pieces.join(' · ')
}

/** 领取失败文案：错误码 → 用户能据此行动的一句话 */
function explainClaimError(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.code === ERROR_CODE.TASK_NOT_COMPLETED) return '任务条件还未达成，完成后即可领取'
    if (err.code === ERROR_CODE.NOT_FOUND) return '任务不存在或已下线，请刷新列表'
    if (err.code === ERROR_CODE.UNAUTHORIZED || err.code === ERROR_CODE.TOKEN_EXPIRED) {
      return '登录状态已失效，请重新登录后再领取'
    }
    if (err.code === ERROR_CODE.TOO_FREQUENT) return '操作过于频繁，请稍后再试'
    if (err.message) return err.message
  }
  return err instanceof Error && err.message ? err.message : '领取失败，请稍后重试'
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    await resource.loadTasks()
    // 取到了新的 dailyResetAt（下一次重置在未来）→ 允许再跨一次零点时自动刷新
    resetReloaded.value = false
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载任务失败'
    return
  }
  // 余额是配角：刷新失败只影响钱包条，不该把任务列表整页变成错误页
  await resource.refreshWalletQuietly()
}

async function onClaim(taskId: string): Promise<void> {
  const target = resource.taskList.find((task) => task.taskId === taskId)
  if (!target || target.claimed) return
  try {
    await resource.claim(taskId)
    platform.toast.show(`已领取：${target.rewardText}`, { tone: 'success' })
  } catch (err) {
    platform.toast.show(explainClaimError(err), { tone: 'error' })
  }
}

/**
 * 「去完成」跳转：`TaskAction` 是服务端枚举，未知值不跳（不猜）。
 * 卡池 / 图鉴是 pages.json 里的 tabBar 页，小程序上只能用 switchTab 打开。
 */
function onGoto(action: TaskAction): void {
  if (action === 'goto-home') {
    platform.router.switchTab('/pages/pool/index')
    return
  }
  if (action === 'goto-gallery') {
    platform.router.switchTab('/pages/collection/index')
    return
  }
  if (action === 'goto-history') {
    platform.router.to('/pages/history/index')
    return
  }
  if (action === 'goto-odds') {
    platform.router.to('/pages/compliance/odds')
  }
}

function go(path: string): void {
  platform.router.to(path)
}

function back(): void {
  platform.router.back()
}

function onPCNav(id: string): void {
  const map: Record<string, string> = {
    pool: '/pages/pool/index',
    collection: '/pages/collection/index',
    bag: '/pages/collection/bag',
    history: '/pages/history/index',
    shop: '/pages/resource/shop',
    news: '/pages/resource/news',
    odds: '/pages/compliance/odds',
    mine: '/pages/mine/index',
  }
  const target = map[id]
  if (target) platform.router.to(target)
}

onMounted(() => {
  void load()
  timer = setInterval(() => {
    nowTick.value = Date.now()
    // 跨过重置点后静默重取一次：服务端会下发新的 dailyResetAt 与重置后的进度，
    // 否则页面会一直停在"即将重置"的旧数据上
    if (!resetReloaded.value && resource.dailyResetAt > 0 && nowTick.value >= resource.dailyResetAt) {
      resetReloaded.value = true
      void load()
    }
  }, 1000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  timer = null
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.tasks {
  display: flex;
  flex-direction: column;
}

/* 顶部两条状态：重置倒计时 + 可领取数量，等宽数字，并排放一个条里 */
.tasks__head {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-5);
  margin-top: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.tasks__head-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  min-width: 120px;
}

.tasks__head-item + .tasks__head-item {
  padding-left: var(--space-5);
  border-left: var(--border-hairline) solid var(--line);
}

.tasks__head-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.tasks__head-value {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.tasks__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
}

.tasks__group + .tasks__group {
  margin-top: var(--space-2);
}

.tasks__hint {
  display: block;
  margin-top: var(--space-5);
  padding-top: var(--space-3);
  border-top: var(--border-hairline) solid var(--line);
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--text-3);
}

@include bp.down(md) {
  .tasks__head-item + .tasks__head-item {
    padding-left: 0;
    border-left: none;
  }
}
/* 触控端：页面内所有按钮（领取 / 去完成 / 重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
