/**
 * 收集域 store（页 11 图鉴 / 页 12 详情 / 页 14 转化 共用）。
 *
 * 为什么必须有它（而不是三页各请求一次）：
 *  1. 三页看的是**同一份**"我持有什么卡"。详情页标记已读、转化页把卡转成星尘之后，
 *     图鉴列表必须立刻跟着变（否则返回列表还会看到"新获得"红点与旧数量）。
 *  2. 筛选 + 游标分页是图鉴页独有的复杂状态（稀有度 / 系列 / 仅看新 / 排序 + nextCursor），
 *     放页面里会和"详情页读一份、转化页读一份"的临时状态互相污染。
 *
 * 三条硬约束（与 02 §3.3 DoD 对齐）：
 *  - 数据只来自 U12（`fetchMyCards`），store 里**零业务字面量**（没有卡名/系列/稀有度文案）；
 *  - 错误信息也归 store 管，页面从 `errorText` 派生 AsyncState 的 error 态，不允许只写成功态；
 *  - 页面不得在本地重排列表：排序口径只有 `sortBy` 一个开关，交给服务端排（U12 支持两种）。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { MyCardItem, MyCardList } from '@/api'
import { fetchMyCards, markCardsRead } from '@/api'

/** 排序口径：只允许接口支持的两种（U12 `sortBy`），不在前端做第三种本地排序 */
export type CollectionSort = 'obtainedAt' | 'rarity'

/** 图鉴筛选条件（`null` / 空串 = 该维度不筛） */
export interface CollectionFilters {
  rarity: number | null
  series: string
  onlyNew: boolean
  sortBy: CollectionSort
}

/** 单页条数：24 张能在移动端 3 列下凑成整行，桌面 5 列也刚好整行 */
const PAGE_SIZE = 24

function defaultFilters(): CollectionFilters {
  return { rarity: null, series: '', onlyNew: false, sortBy: 'obtainedAt' }
}

export const useCollectionStore = defineStore('collection', () => {
  /** 当前已加载的卡牌（游标分页累加） */
  const list = ref<MyCardItem[]>([])
  /** 服务端汇总：总卡数 / 已获得 / 各稀有度分布（未获得剪影数量也靠它算） */
  const summary = ref<MyCardList['summary'] | null>(null)
  const filters = ref<CollectionFilters>(defaultFilters())
  const nextCursor = ref<string | null>(null)
  const hasMore = ref(false)
  const loading = ref(false)
  const loadingMore = ref(false)
  const errorText = ref('')
  /**
   * 「加载更多」的错误单独放：如果复用 `errorText`，第 2 页失败会把整页翻成错误态，
   * 把已经看到的卡全遮掉 —— 这是典型的"分页错误把小屏体验毁掉"。
   */
  const loadMoreError = ref('')
  /** 是否成功加载过一次：用来区分「首屏 loading」与「筛完是空」 */
  const loaded = ref(false)
  /** 系列筛选项：由真实返回数据累积而来（接口没有"系列清单"接口，不能手写） */
  const seriesOptions = ref<string[]>([])

  const ownedCount = computed<number>(() => summary.value?.owned ?? list.value.length)
  const totalCount = computed<number>(() => summary.value?.total ?? 0)
  /** 收集率（0~100 整数百分比，仅用于展示，不参与业务判断） */
  const collectRate = computed<number>(() => {
    if (totalCount.value <= 0) return 0
    return Math.min(100, Math.round((ownedCount.value / totalCount.value) * 100))
  })
  /** 当前列表中未读新卡数量（红点批量清除用） */
  const newCount = computed<number>(() => list.value.filter((item) => item.isNew).length)
  /** 稀有度分布（顺序固定 5→4→3，空值兜底 0） */
  const rarityDistribution = computed<Array<{ rarity: number; count: number }>>(() => {
    const byRarity = summary.value?.byRarity
    return [
      { rarity: 5, count: byRarity?.r5 ?? 0 },
      { rarity: 4, count: byRarity?.r4 ?? 0 },
      { rarity: 3, count: byRarity?.r3 ?? 0 },
      { rarity: 2, count: byRarity?.r2 ?? 0 },
    ]
  })

  function rememberSeries(items: MyCardItem[]): void {
    if (items.length === 0) return
    const next = new Set(seriesOptions.value)
    for (const item of items) if (item.series) next.add(item.series)
    seriesOptions.value = Array.from(next)
  }

  /** 首屏 / 换筛选后的重新加载（覆盖式） */
  async function load(): Promise<void> {
    loading.value = true
    errorText.value = ''
    loadMoreError.value = ''
    nextCursor.value = null
    try {
      const page = await fetchMyCards({
        rarity: filters.value.rarity ?? undefined,
        series: filters.value.series || undefined,
        // 只在开启时传 true：接口把 undefined 视作"不筛"，传 false 会让服务端多一次无意义判断
        isNew: filters.value.onlyNew ? true : undefined,
        sortBy: filters.value.sortBy,
        size: PAGE_SIZE,
      })
      list.value = page.list
      summary.value = page.summary
      nextCursor.value = page.nextCursor
      hasMore.value = page.hasMore
      loaded.value = true
      rememberSeries(page.list)
    } catch (err) {
      errorText.value = err instanceof Error && err.message ? err.message : '加载图鉴失败'
    } finally {
      loading.value = false
    }
  }

  /** 加载更多（游标分页）；失败只提示不清空已有列表 */
  async function loadMore(): Promise<void> {
    if (loadingMore.value || !hasMore.value) return
    loadingMore.value = true
    loadMoreError.value = ''
    try {
      const page = await fetchMyCards({
        rarity: filters.value.rarity ?? undefined,
        series: filters.value.series || undefined,
        isNew: filters.value.onlyNew ? true : undefined,
        sortBy: filters.value.sortBy,
        cursor: nextCursor.value ?? undefined,
        size: PAGE_SIZE,
      })
      list.value = [...list.value, ...page.list]
      summary.value = page.summary
      nextCursor.value = page.nextCursor
      hasMore.value = page.hasMore
      rememberSeries(page.list)
    } catch (err) {
      loadMoreError.value = err instanceof Error && err.message ? err.message : '加载更多失败'
    } finally {
      loadingMore.value = false
    }
  }

  /** 变更筛选后立刻重载（页面只调这一个方法，避免"改了状态忘了请求"） */
  async function applyFilters(patch: Partial<CollectionFilters>): Promise<void> {
    filters.value = { ...filters.value, ...patch }
    await load()
  }

  /**
   * 标记已读（消除"新获得"红点）。
   * 失败时向上抛错：列表页可以静默、详情页可以忽略（进页面即调用，但失败不阻塞渲染）。
   */
  async function markRead(cardIds: string[]): Promise<number> {
    const ids = cardIds.filter((id) => id.length > 0)
    if (ids.length === 0) return 0
    const result = await markCardsRead({ cardIds: ids })
    const cleared = new Set(ids)
    list.value = list.value.map((item) => (cleared.has(item.cardId) ? { ...item, isNew: false } : item))
    return result.cleared
  }

  /** 批量清除当前列表里所有新卡标记 */
  async function markAllRead(): Promise<number> {
    const ids = list.value.filter((item) => item.isNew).map((item) => item.cardId)
    return markRead(ids)
  }

  /** 转化 / 抽卡之后让图鉴失效，下次进入重新拉取（保留筛选条件与系列选项） */
  function reset(): void {
    list.value = []
    summary.value = null
    nextCursor.value = null
    hasMore.value = false
    errorText.value = ''
    loadMoreError.value = ''
    loaded.value = false
  }

  return {
    list,
    summary,
    filters,
    hasMore,
    loading,
    loadingMore,
    errorText,
    loadMoreError,
    loaded,
    seriesOptions,
    ownedCount,
    totalCount,
    collectRate,
    newCount,
    rarityDistribution,
    load,
    loadMore,
    applyFilters,
    markRead,
    markAllRead,
    reset,
  }
})
