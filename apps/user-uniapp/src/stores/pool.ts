/**
 * 卡池域 store：列表 + 当前卡池详情 + 卡池内容。
 *
 * 页面（pool/index、pool/detail）只从这里取数据，**不各自请求**，
 * 这样"列表点进详情"不会重复打 U02，且返回列表时不会闪空白。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { PoolCardItem, PoolDetail, PoolList, PoolSummary } from '@/api'
import { fetchPoolCards, fetchPoolDetail, fetchPools } from '@/api'

export const usePoolStore = defineStore('pool', () => {
  const list = ref<PoolList | null>(null)
  const detail = ref<PoolDetail | null>(null)
  const cards = ref<PoolCardItem[]>([])
  const cardsNextCursor = ref<string | null>(null)
  const cardsHasMore = ref<boolean>(false)

  /** 首屏"进行中"的卡池（列表页主区块） */
  const activePools = computed<PoolSummary[]>(() => list.value?.on ?? [])
  const upcomingPools = computed<PoolSummary[]>(() => list.value?.upcoming ?? [])
  const endedPools = computed<PoolSummary[]>(() => list.value?.ended ?? [])

  async function loadPools(): Promise<PoolList> {
    const next = await fetchPools()
    list.value = next
    return next
  }

  async function loadDetail(code: string): Promise<PoolDetail> {
    const next = await fetchPoolDetail(code)
    detail.value = next
    return next
  }

  /** 卡池内容（未获得剪影）；`reset=true` 用于切换卡池时清空上一池的残留 */
  async function loadCards(code: string, reset = false): Promise<PoolCardItem[]> {
    if (reset) {
      cards.value = []
      cardsNextCursor.value = null
    }
    const page = await fetchPoolCards(code, {
      cursor: cardsNextCursor.value ?? undefined,
      size: 40,
    })
    cards.value = [...cards.value, ...page.list]
    cardsNextCursor.value = page.nextCursor
    cardsHasMore.value = page.hasMore
    return cards.value
  }

  function clearDetail(): void {
    detail.value = null
    cards.value = []
    cardsNextCursor.value = null
    cardsHasMore.value = false
  }

  return {
    list,
    detail,
    cards,
    cardsHasMore,
    activePools,
    upcomingPools,
    endedPools,
    loadPools,
    loadDetail,
    loadCards,
    clearDetail,
  }
})
