<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="结果确认中" :back="true" @back="back" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="没有待确认的抽卡请求"
          empty-action-text="返回卡池"
          @retry="onRetry"
        >
          <view class="retry">
            <view class="retry__head">
              <view v-if="polling" class="retry__spin" />
              <text v-else class="retry__mark">!</text>
              <text class="retry__title">{{ titleText }}</text>
              <text class="retry__desc">{{ descText }}</text>
            </view>

            <!-- 请求摘要：用户必须能核对"这是哪一单"，否则不敢等也不敢退 -->
            <view class="retry__card">
              <view class="retry__row">
                <text class="retry__row-label">请求号</text>
                <text class="retry__row-value num">{{ requestId || '—' }}</text>
              </view>
              <view v-if="poolName" class="retry__row">
                <text class="retry__row-label">卡池</text>
                <text class="retry__row-value">{{ poolName }}</text>
              </view>
              <view class="retry__row">
                <text class="retry__row-label">抽取</text>
                <text class="retry__row-value">{{ timesText }}</text>
              </view>
              <view class="retry__row">
                <text class="retry__row-label">预扣</text>
                <text class="retry__row-value">{{ preDeductText }}</text>
              </view>
              <view class="retry__row">
                <text class="retry__row-label">已等待</text>
                <text class="retry__row-value num">{{ elapsedText }}</text>
              </view>
              <view class="retry__row">
                <text class="retry__row-label">已查询</text>
                <text class="retry__row-value num">{{ attempts }} 次</text>
              </view>
            </view>

            <view v-if="lastError" class="retry__soft">
              <text class="retry__soft-text">最近一次查询失败：{{ lastError }}（稍后自动重试）</text>
            </view>

            <view v-if="stage === 'timeout'" class="retry__note">
              <text class="retry__note-text">
                超时兜底：结果确认后会自动进入「抽卡记录」，也可以在记录里按卡池筛选查到。
                继续回查仍然使用同一个请求号，不会重复扣费。
              </text>
            </view>

            <view class="retry__acts">
              <aichar-button type="primary" size="lg" :block="true" label="立即再查" :loading="busy" @click="pollNow" />
              <view class="retry__side">
                <view class="retry__side-btn" role="button" @click="goHistory">
                  <text class="retry__side-label">记录</text>
                </view>
              </view>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 7 · 弱网补单 / 回查（02 §6.1.3 draw/retry，分包 draw）
 *
 * 这个页面只做**只读回查**（U08），三条红线：
 *  1. 绝不调 U06 —— 回查不是重抽，重抽会产生第二次扣费；
 *  2. 绝不换新 requestId —— 幂等键是"这一单"的身份，换键等于问另一单（01 §5.3）；
 *  3. 状态只认服务端 `DONE / PENDING / FAILED`，前端不猜"应该好了吧"。
 *
 * 轮询用指数退避（0.8s → 5s 封顶），并设 45s 兜底：到点转成"可继续回查"的说明态，
 * 而不是让用户盯着一个永远转的圈。
 */
import { computed, onBeforeUnmount, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { PAY_TYPE_LABEL } from '@aichar/shared/types'
import type { DrawRequestStatus } from '@/api'
import { fetchPoolDetail } from '@/api'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { isSessionError } from '@/composables/sessionRecovery'
import { useTheme } from '@/composables/useTheme'
import { useDrawStore } from '@/stores/draw'

/** 首次回查间隔（服务端受理后通常很快落库，先查一次避免无意义等待） */
const FIRST_DELAY_MS = 800
/** 退避上限：再慢也不超过 5s，用户的耐心值比流量更贵 */
const MAX_DELAY_MS = 5000
/** 兜底时长：超过就转说明态，交给用户手动再查 */
const TIMEOUT_MS = 45000

type PollStage = 'idle' | 'polling' | 'done' | 'failed' | 'timeout'

const platform = getPlatform()
const draw = useDrawStore()
const { rootClass } = useTheme()

const requestId = ref<string>('')
const code = ref<string>('')
const poolName = ref<string>('')
const stage = ref<PollStage>('idle')
/** 用 store 里 U06 失败时带回的 PENDING 快照起步：一进页面就能看到"这一单 + 已预扣" */
const status = ref<DrawRequestStatus | null>(draw.pending)
const times = ref<1 | 10>(draw.lastTimes)
const attempts = ref<number>(0)
const elapsed = ref<number>(0)
const busy = ref<boolean>(false)
const lastError = ref<string>('')
const errorText = ref<string>('')

let pollTimer: ReturnType<typeof setTimeout> | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let startedAt = 0
let disposed = false

const polling = computed<boolean>(() => stage.value === 'polling' || stage.value === 'idle')

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (!requestId.value) return 'empty'
  if (stage.value === 'failed') return 'error'
  if (status.value) return 'ready'
  if (stage.value === 'timeout') return 'ready'
  return 'loading'
})

const titleText = computed<string>(() => {
  if (stage.value === 'timeout') return '结果确认超时'
  if (stage.value === 'done') return '结果已确认'
  if (stage.value === 'failed') return '这次抽取未成功'
  return '正在确认抽取结果…'
})

const descText = computed<string>(() => {
  if (stage.value === 'timeout') return '仍未拿到最终结果。可以继续用同一请求号回查，不会重复扣费。'
  if (stage.value === 'done') return '结果已落库，正在跳转结果页。'
  if (stage.value === 'failed') return errorText.value || '服务端确认这次请求失败，资源不会被扣除。'
  return '网络不稳定，抽取请求可能已受理。此处只用同一请求号回查，不会重复抽卡。'
})

/** 抽取方式：优先用路由带过来的次数，其次用 store 里"这一单"的参数 */
const timesText = computed<string>(() => (times.value === 10 ? '十连' : '单抽'))

const preDeductText = computed<string>(() => {
  const current = status.value
  if (!current) return '查询中'
  if (!current.preDeducted || current.preDeductAmount <= 0) return '未预扣'
  const label = current.payType != null ? PAY_TYPE_LABEL[current.payType] : ''
  return `${label} ×${current.preDeductAmount}（已预扣）`
})

const elapsedText = computed<string>(() => {
  if (elapsed.value < 60) return `${elapsed.value} 秒`
  const minute = Math.floor(elapsed.value / 60)
  const second = elapsed.value % 60
  return `${minute} 分 ${second} 秒`
})

function clearPollTimer(): void {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = null
  }
}

function clearTickTimer(): void {
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

function clearAllTimers(): void {
  clearPollTimer()
  clearTickTimer()
}

/** 指数退避：第 n 次失败后等 0.8 × 1.6^(n-1)，封顶 5s */
function nextDelay(): number {
  const raw = FIRST_DELAY_MS * Math.pow(1.6, Math.max(0, attempts.value - 1))
  return Math.min(MAX_DELAY_MS, Math.round(raw))
}

function startTicker(): void {
  clearTickTimer()
  tickTimer = setInterval(() => {
    elapsed.value = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
  }, 1000)
}

function schedule(): void {
  clearPollTimer()
  if (Date.now() - startedAt >= TIMEOUT_MS) {
    stage.value = 'timeout'
    clearTickTimer()
    return
  }
  pollTimer = setTimeout(() => {
    void pollOnce()
  }, nextDelay())
}

/**
 * 查一次（U08）。
 * 注意：这里**没有**任何"重新发起抽卡"的分支，弱网下唯一允许的动作就是再查一次同一单。
 */
async function pollOnce(): Promise<void> {
  if (!requestId.value) return
  if (busy.value) {
    // 上一次查询还在飞：排下一轮，别把轮询链断在这里
    schedule()
    return
  }
  busy.value = true
  attempts.value += 1
  try {
    const next = await draw.pollStatus(requestId.value)
    if (disposed) return
    status.value = next
    lastError.value = ''

    if (next.state === 'DONE') {
      stage.value = 'done'
      clearAllTimers()
      goResult(next.batchId)
      return
    }
    if (next.state === 'FAILED') {
      stage.value = 'failed'
      errorText.value = next.failReason ?? '服务端确认这次抽取失败'
      clearAllTimers()
      return
    }
    stage.value = 'polling'
  } catch (err) {
    if (disposed || isSessionError(err)) {
      clearAllTimers()
      return
    }
    // 查询本身失败（网络/服务端）不等于抽取失败：保持轮询，只把原因轻提示出来
    lastError.value = err instanceof Error && err.message ? err.message : '查询失败'
    stage.value = 'polling'
  } finally {
    busy.value = false
  }
  if (stage.value === 'polling') schedule()
}

function pollNow(): void {
  if (!requestId.value) return
  clearPollTimer()
  void pollOnce()
}

function restart(): void {
  if (!requestId.value) return
  attempts.value = 0
  elapsed.value = 0
  lastError.value = ''
  errorText.value = ''
  stage.value = 'polling'
  startedAt = Date.now()
  startTicker()
  void pollOnce()
}

/**
 * AsyncState 的 `retry` 事件同时服务"错误态重试"和"空态下一步动作"：
 * 没有 requestId 时可做的唯一有意义的事就是回卡池，而不是对着空气再查一次。
 */
function onRetry(): void {
  if (!requestId.value) {
    goPool()
    return
  }
  restart()
}

async function loadPoolName(): Promise<void> {
  if (!code.value) return
  try {
    const detail = await fetchPoolDetail(code.value)
    poolName.value = detail.pool.name
  } catch (err) {
    // 池名只是展示用，取不到不影响回查本身
    poolName.value = ''
  }
}

function goResult(batchId: string | null): void {
  if (!batchId) {
    // 极端情况：DONE 但没给 batchId，退回记录页让用户自己查（不阻塞在这里）
    goHistory()
    return
  }
  platform.router.replace(
    `/pages/draw/result?batchId=${encodeURIComponent(batchId)}&requestId=${encodeURIComponent(requestId.value)}&code=${encodeURIComponent(code.value)}`,
  )
}

function goHistory(): void {
  platform.router.to('/pages/history/index')
}

function goPool(): void {
  platform.router.switchTab('/pages/pool/index')
}

function pageStackDepth(): number {
  try {
    const globalFn = (globalThis as { getCurrentPages?: () => Array<unknown> }).getCurrentPages
    if (typeof globalFn !== 'function') return 0
    const pages = globalFn()
    return Array.isArray(pages) ? pages.length : 0
  } catch {
    return 0
  }
}

function back(): void {
  if (pageStackDepth() > 1) {
    platform.router.back()
    return
  }
  goPool()
}

/** 桌面端导航（NavBar 在 ≥1024 隐藏，桌面只能靠 PCNav 横向跳转） */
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

bindRouteQueryReload(() => {
  const query = readRouteQuery()
  requestId.value = query.requestId ?? ''
  code.value = query.code ?? ''
  const raw = Number(query.times ?? '0')
  if (raw === 1 || raw === 10) times.value = raw
  if (!requestId.value) return
  //
  // 关键：回查页**只**认路由里的 requestId（可能是 store 传的，也可能是刷新后从地址栏来的），
  // 绝不重新生成——重新生成就是在问服务端另一单的状态。
  void loadPoolName()
  restart()
})

onBeforeUnmount(() => {
  disposed = true
  clearAllTimers()
})
</script>

<style scoped lang="scss">
.retry {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-6) 0;
}

.retry__head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  text-align: center;
}

.retry__spin {
  width: 44px;
  height: 44px;
  border: 3px solid var(--bg-3);
  border-top-color: var(--accent);
  border-radius: var(--radius-pill);
  animation: retry-spin 1s linear infinite;
}

.retry__mark {
  width: 40px;
  height: 40px;
  line-height: 40px;
  text-align: center;
  border-radius: var(--radius-pill);
  background: var(--warning-soft);
  color: var(--warning);
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
}

.retry__title {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.retry__desc {
  font-size: var(--fx-sm);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.retry__card {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-1);
}

.retry__row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.retry__row-label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.retry__row-value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  text-align: right;
  color: var(--text-1);
  word-break: break-all;
}

.retry__soft {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
}

.retry__soft-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--warning);
}

.retry__note {
  width: 100%;
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--bg-2);
}

.retry__note-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.retry__acts {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.retry__side {
  display: flex;
  flex-direction: row;
  gap: var(--space-2);
}

.retry__side-btn {
  flex: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  height: 40px;
  box-sizing: border-box;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-2);
}

.retry__side-label {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

@keyframes retry-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
