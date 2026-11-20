/**
 * 抽卡域 store（S5 的核心状态机）。
 *
 * 三件事必须在这里收敛，不能散到页面：
 *  1. `requestId` —— 一次抽卡一个幂等键；弱网重试/回查必须复用同一个（01 §5.3）
 *  2. `PENDING`  —— 服务端"结果确认中"，页面只负责跳回查页，不重新发起抽卡
 *  3. 结果与钱包 —— 抽卡成功后 `currency` 快照直接覆盖钱包，避免再打一次 U16
 */
import { ref } from 'vue'
import { defineStore } from 'pinia'
import { HttpError } from '@aichar/shared'
import { ERROR_CODE } from '@aichar/shared/schema'
import type { DrawExecuteResult, DrawRequestStatus } from '@/api'
import { executeDraw, fetchDrawRequestStatus } from '@/api'
import { useUserStore } from '@/stores/user'
import { useCollectionStore } from '@/stores/collection'
import type { PayType } from '@aichar/shared/types'

/** 幂等键：时间戳 + 进程内自增 + 随机段，够用且三端都能跑（小程序没有 crypto.randomUUID） */
let sequence = 0
function nextRequestId(): string {
  sequence += 1
  const rand = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0')
  return `req-${Date.now().toString(36)}-${sequence.toString(36)}-${rand}`
}

export type DrawPhase = 'idle' | 'requesting' | 'revealing' | 'done' | 'pending' | 'error'

export const useDrawStore = defineStore('draw', () => {
  const user = useUserStore()

  const phase = ref<DrawPhase>('idle')
  const requestId = ref<string>('')
  const result = ref<DrawExecuteResult | null>(null)
  const pending = ref<DrawRequestStatus | null>(null)
  const errorText = ref<string>('')
  /** 当前抽卡参数（回查页 / 结果页刷新用） */
  const lastPoolId = ref<string>('')
  const lastTimes = ref<1 | 10>(1)

  /**
   * 发起一次抽卡。
   * 返回 `{ kind: 'done' }` 表示已拿到结果；`{ kind: 'pending' }` 表示要跳弱网回查页。
   */
  async function draw(input: {
    poolId: string
    times: 1 | 10
    expectPayType?: PayType
    expectedPoolVersion?: number
    /** 复用既有 requestId（弱网"再试一次"） */
    requestId?: string
  }): Promise<{ kind: 'done' } | { kind: 'pending'; requestId: string }> {
    phase.value = 'requesting'
    errorText.value = ''
    lastPoolId.value = input.poolId
    lastTimes.value = input.times
    const id = input.requestId ?? nextRequestId()
    requestId.value = id

    try {
      const response = await executeDraw({
        poolId: input.poolId,
        times: input.times,
        requestId: id,
        expectPayType: input.expectPayType,
        expectedPoolVersion: input.expectedPoolVersion,
      })
      result.value = response
      useCollectionStore().reset()
      phase.value = 'revealing'
      // 钱包用抽卡响应里的快照覆盖：少一次请求，也不会出现"演出时余额是旧的"
      if (user.wallet) {
        user.wallet.diamond = response.currency.diamond
        user.wallet.ticket = response.currency.ticket
        user.wallet.dust = response.currency.dust
        user.wallet.freeToday = response.currency.freeToday
      }
      return { kind: 'done' }
    } catch (err) {
      // 弱网：服务端已受理但结果未落库（30015），不是失败，转回查
      if (err instanceof HttpError && err.code === ERROR_CODE.DRAW_PENDING) {
        phase.value = 'pending'
        pending.value = (err.data ?? null) as DrawRequestStatus | null
        return { kind: 'pending', requestId: id }
      }
      phase.value = 'error'
      errorText.value = err instanceof Error && err.message ? err.message : '抽卡失败，请稍后重试'
      throw err
    }
  }

  /** U08 只读回查：绝不触发新抽卡 */
  async function pollStatus(id: string): Promise<DrawRequestStatus> {
    const status = await fetchDrawRequestStatus(id)
    if (status.state === 'DONE' && (pending.value?.requestId !== id || pending.value.state !== 'DONE')) {
      useCollectionStore().reset()
    }
    pending.value = status
    if (status.state === 'DONE') {
      phase.value = 'done'
      if (status.currency && user.wallet) {
        user.wallet.diamond = status.currency.diamond
        user.wallet.ticket = status.currency.ticket
        user.wallet.dust = status.currency.dust
        user.wallet.freeToday = status.currency.freeToday
      }
    } else if (status.state === 'FAILED') {
      phase.value = 'error'
      errorText.value = status.failReason ?? '抽卡失败'
    }
    return status
  }

  function markRevealed(): void {
    phase.value = 'done'
  }

  function reset(): void {
    phase.value = 'idle'
    requestId.value = ''
    result.value = null
    pending.value = null
    errorText.value = ''
  }

  return {
    phase,
    requestId,
    result,
    pending,
    errorText,
    lastPoolId,
    lastTimes,
    draw,
    pollStatus,
    markRevealed,
    reset,
  }
})
