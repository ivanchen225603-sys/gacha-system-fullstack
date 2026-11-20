/**
 * 记录域 store（U09：抽卡记录列表 + 筛选 + 游标分页）。
 *
 * 为什么要有 store，而不是像 stats/batch 那样在页面里 `useRequest`：
 *  1. 「记录列表 → 批次详情 → 返回」时不该重新打一次 U09，也不该把已加载的页数清零；
 *     页面内的 ref 会随组件销毁一起消失，而二级页返回在小程序里是**保留页面实例**的，
 *     一旦重新请求，用户会看到列表闪一下空白（体验断裂 + 无谓请求）。
 *  2. 稀有度/卡池筛选条件必须"跟着用户走"：从批次页返回后仍停在原筛选上。
 *
 * 合并与排序口径（只在这里写一次，页面不重复）：
 *  - 服务端已按时间倒序返回（mock 用 unshift 写入），这里仍做一次**稳定**倒序排序兜底：
 *    游标分页期间若有新记录写入，offset 游标会错位，靠排序 + 去重才能保证"倒序且不重复"；
 *  - 去重按 `recordId`，避免错位把同一条记录渲染两次。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { DrawRecordItem } from '@/api'
import { fetchDrawRecords } from '@/api'
import type { Rarity } from '@aichar/shared/types'

/** 单页条数：20 是"一屏半"的经验值，够触发触底加载又不至于一次渲染过多行 */
const PAGE_SIZE = 20

export type HistoryStatus = 'idle' | 'loading' | 'loading-more' | 'ready' | 'error'

export interface HistoryPoolOption {
  id: string
  name: string
}

export const useHistoryStore = defineStore('history', () => {
  const items = ref<DrawRecordItem[]>([])
  const nextCursor = ref<string | null>(null)
  const hasMore = ref<boolean>(false)
  const status = ref<HistoryStatus>('idle')
  const errorText = ref<string>('')
  /** 是否完成过至少一次加载：用来区分"还在加载"与"确实一条都没有" */
  const loadedOnce = ref<boolean>(false)

  const rarity = ref<Rarity | null>(null)
  const poolId = ref<string>('')
  /** 卡池筛选选项：由已加载记录里出现过的池累加得出（不额外打 U02，也不会漏掉已下架池） */
  const poolOptions = ref<HistoryPoolOption[]>([])

  const filtersActive = computed<boolean>(() => rarity.value !== null || poolId.value !== '')

  function rememberPools(list: readonly DrawRecordItem[]): void {
    const known = new Set(poolOptions.value.map((option) => option.id))
    const added: HistoryPoolOption[] = []
    for (const item of list) {
      if (known.has(item.poolId)) continue
      known.add(item.poolId)
      added.push({ id: item.poolId, name: item.poolName })
    }
    if (added.length > 0) poolOptions.value = [...poolOptions.value, ...added]
  }

  /** 合并 + 去重 + 稳定倒序（界线见下方注释，勿与"单批次内不排序"混淆） */
  function merge(incoming: readonly DrawRecordItem[]): void {
    const seen = new Set(items.value.map((item) => item.recordId))
    const merged = [...items.value]
    for (const item of incoming) {
      if (seen.has(item.recordId)) continue
      seen.add(item.recordId)
      merged.push(item)
    }

    // ⚠️ 这里的 sort 是**跨页合并的补偿**，不是"重排服务端给的演出顺序"，两者不可混为一谈：
    //   1. 本 store 处理的是 U09 记录**列表**，服务端用 offset 语义的游标分页：翻页期间若有新
    //      记录写入，后一页的 offset 会整体偏移 → 同一条记录可能重复出现、或插入点错位。
    //      因此必须 `recordId` 去重 + 按 createdAt 倒序归位，这是分页合并的必要动作。
    //   2. 与单批次 `batch.cards[]` 的顺序无关。那边的契约是：服务端保证按 `seq` 升序下发，
    //      **单批次内前端一律不排序**（`schema/draw.ts` 顶部要求）——`history/batch.vue` 就是
    //      直接遍历 `batch.cards`，没有 sort；若那里收到非升序，属服务端违约，应报 bug。
    //   3. 数据本身已是倒序时（服务端 unshift 写入），该 sort 是恒等操作：
    //      `b.createdAt - a.createdAt` 相等时 Array#sort 的稳定排序会保留原有相对顺序。
    merged.sort((a, b) => b.createdAt - a.createdAt)
    items.value = merged
  }

  /** 首屏 / 切换筛选后的重新加载：清空列表再取第一页 */
  async function loadFirst(): Promise<void> {
    status.value = 'loading'
    errorText.value = ''
    nextCursor.value = null
    hasMore.value = false
    items.value = []
    try {
      const page = await fetchDrawRecords({
        rarity: rarity.value ?? undefined,
        poolId: poolId.value === '' ? undefined : poolId.value,
        size: PAGE_SIZE,
      })
      merge(page.list)
      rememberPools(page.list)
      nextCursor.value = page.nextCursor
      hasMore.value = page.hasMore
      loadedOnce.value = true
      status.value = 'ready'
    } catch (err) {
      errorText.value = err instanceof Error && err.message ? err.message : '加载抽卡记录失败'
      status.value = 'error'
    }
  }

  /** 触底加载更多：用服务端给的 nextCursor，不在前端算偏移量 */
  async function loadMore(): Promise<void> {
    if (!hasMore.value || status.value === 'loading' || status.value === 'loading-more') return
    const cursor = nextCursor.value
    if (!cursor) {
      hasMore.value = false
      return
    }
    status.value = 'loading-more'
    errorText.value = ''
    try {
      const page = await fetchDrawRecords({
        rarity: rarity.value ?? undefined,
        poolId: poolId.value === '' ? undefined : poolId.value,
        cursor,
        size: PAGE_SIZE,
      })
      merge(page.list)
      rememberPools(page.list)
      nextCursor.value = page.nextCursor
      hasMore.value = page.hasMore
      status.value = 'ready'
    } catch (err) {
      // 加载更多失败不清空已有列表：用户仍能看到已加载的部分，只需重试下一页
      errorText.value = err instanceof Error && err.message ? err.message : '加载更多记录失败'
      status.value = 'error'
    }
  }

  async function setRarity(next: Rarity | null): Promise<void> {
    if (rarity.value === next) return
    rarity.value = next
    await loadFirst()
  }

  async function setPool(next: string): Promise<void> {
    if (poolId.value === next) return
    poolId.value = next
    await loadFirst()
  }

  async function clearFilters(): Promise<void> {
    rarity.value = null
    poolId.value = ''
    await loadFirst()
  }

  /** 重置（登出 / 强制刷新用）：筛选与选项一起清，避免换账号后看到上一个账号的卡池筛选 */
  function reset(): void {
    items.value = []
    nextCursor.value = null
    hasMore.value = false
    status.value = 'idle'
    errorText.value = ''
    loadedOnce.value = false
    rarity.value = null
    poolId.value = ''
    poolOptions.value = []
  }

  return {
    items,
    status,
    errorText,
    loadedOnce,
    hasMore,
    rarity,
    poolId,
    poolOptions,
    filtersActive,
    loadFirst,
    loadMore,
    setRarity,
    setPool,
    clearFilters,
    reset,
  }
})
