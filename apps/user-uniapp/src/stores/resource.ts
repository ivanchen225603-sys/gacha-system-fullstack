/**
 * 资源域 store（S7：商店 / 任务 / 货币流水）。
 *
 * 为什么这三件事要收敛到一个 store，而不是页面各自调接口：
 *  1. **幂等键**：U21 领取与 U23 兑换都要求 `requestId`。一次用户操作只能有一个键，
 *     重复点按必须复用同一个键（否则服务端会把两次点击当成两笔业务），
 *     所以"生成键 + 提交去重"必须只有一处实现；
 *  2. **余额联动**：兑换/领取成功会改变 `stores/user.ts` 里的 wallet。wallet 是全局共享状态，
 *     在这里打补丁才能保证"点完立刻准"，不用每个页面各写一遍；
 *  3. **游标分页**：流水用 `cursor` 翻页，游标与筛选条件属于跨页状态
 *     （钱包页只取前 N 条摘要 → 流水页要接着往下翻），放页面里会随页面销毁丢失。
 *
 * 边界：`stores/user.ts` 不是本域独占文件，这里**只读**它，
 * 仅通过 `refreshWallet()` 与钱包字段赋值来更新余额，不改它的结构与行为。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { HttpError } from '@aichar/shared'
import type { ClaimResult, LedgerItem, RedeemResult, ShopItem, Task, TaskList } from '@aichar/shared/schema'
import type { CurrencyType } from '@aichar/shared/types'
import { claimTask, fetchLedger, fetchShopItems, fetchTasks, redeemShopItem } from '@/api'
import { useUserStore } from '@/stores/user'

/** 流水筛选条件（`null` / 空串 = 不筛选，语义比 `0` / `'all'` 更安全） */
export interface LedgerFilter {
  currency: CurrencyType | null
  bizType: string
}

/** 一页流水条数：移动端首屏两屏半左右，翻页次数与单次载荷都不过量 */
const LEDGER_PAGE_SIZE = 20
/** 钱包页"最近流水"摘要条数 */
const LEDGER_PREVIEW_SIZE = 5

/**
 * 幂等键：时间戳 + 进程内自增 + 随机段。
 * 小程序没有 `crypto.randomUUID`，三端都能跑的写法只能是这样（与 `stores/draw.ts` 同一策略）。
 */
let sequence = 0
function nextRequestId(prefix: string): string {
  sequence += 1
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `${prefix}-${Date.now().toString(36)}-${sequence.toString(36)}-${rand}`
}

export const useResourceStore = defineStore('resource', () => {
  const user = useUserStore()

  // -------------------------------------------------------------------------
  // U22 / U23 商店
  // -------------------------------------------------------------------------
  /** `null` = 还没加载过（用于区分"加载中"与"列表为空"） */
  const shop = ref<ShopItem[] | null>(null)
  /** itemId → 是否正在兑换（按商品粒度防重复提交，不阻塞其它商品的浏览） */
  const redeeming = ref<Record<string, boolean>>({})
  /** itemId → 尚未确认结果的幂等键（非响应式：只参与请求，不参与渲染） */
  const pendingRedeemKeys: Record<string, string> = {}

  const shopReady = computed<boolean>(() => shop.value !== null)
  const shopList = computed<ShopItem[]>(() => shop.value ?? [])

  async function loadShop(): Promise<ShopItem[]> {
    const result = await fetchShopItems()
    shop.value = result.list
    return result.list
  }

  /**
   * 兑换商品（U23，幂等）。
   *
   * 幂等键策略（比"每次生成新键"更严格）：
   *  - 同一个商品在**未确认结果**期间复用同一个 `requestId`：断网/超时后重试，
   *    服务端会回放首次订单而不是再扣一次星尘；
   *  - 服务端明确拒绝（`HttpError`，业务错误码）说明这次请求已经有确定结论，
   *    键立即作废，用户下次点按是一笔新的订单（否则"补足星尘再买一次"会被当成重复请求）；
   *  - 成功后同样作废旧键，保证"同一件商品买两次"是两笔正常订单。
   *
   * 另外再加一道"本地在途"锁，让连点在网络往返期间根本不发第二个请求。
   */
  async function redeem(itemId: string, quantity = 1): Promise<RedeemResult> {
    if (redeeming.value[itemId]) throw new Error('该商品正在兑换中，请稍候')
    redeeming.value[itemId] = true

    const requestId = pendingRedeemKeys[itemId] ?? nextRequestId('redeem')
    pendingRedeemKeys[itemId] = requestId

    try {
      const result = await redeemShopItem({ itemId, quantity, requestId })
      delete pendingRedeemKeys[itemId]

      // 已兑换次数按服务端返回的数量推进，避免为了一个数字再打一次 U22
      const target = shop.value?.find((item) => item.itemId === result.itemId)
      if (target) target.boughtCount += result.quantity
      if (user.wallet) user.wallet.dust = result.currency.dust

      // 商品 type=1 会同时发放抽卡券，而 RedeemResult.currency 只含星尘，
      // 所以补一次 U16，保证券余额不滞后。刷新失败不影响"兑换已成功"的结论。
      await refreshWalletQuietly()
      return result
    } catch (err) {
      // 业务错误码 = 服务端已给出明确结论；其它（网络/超时/未知）保留键以便安全重试
      if (err instanceof HttpError) delete pendingRedeemKeys[itemId]
      throw err
    } finally {
      redeeming.value[itemId] = false
    }
  }

  /**
   * 刷新钱包但**不把失败抛给页面**。
   *
   * 资源域四页都是"列表/表单是主体，余额是配角"：U16 偶发失败不该把已经加载好的
   * 商品或流水整页变成错误页。失败时保留上一次的快照，页面照常可用。
   */
  async function refreshWalletQuietly(): Promise<void> {
    if (!user.isLoggedIn) return
    try {
      await user.refreshWallet()
    } catch {
      /* 余额条会显示上一次的缓存值，不影响主流程 */
    }
  }

  function isRedeeming(itemId: string): boolean {
    return redeeming.value[itemId] === true
  }

  // -------------------------------------------------------------------------
  // U20 / U21 任务
  // -------------------------------------------------------------------------
  const tasks = ref<TaskList | null>(null)
  /** taskId → 是否正在领取 */
  const claiming = ref<Record<string, boolean>>({})

  const taskList = computed<Task[]>(() => tasks.value?.list ?? [])
  const unclaimedCount = computed<number>(() => tasks.value?.unclaimedCount ?? 0)
  const dailyResetAt = computed<number>(() => tasks.value?.dailyResetAt ?? 0)

  /**
   * 按服务端给的分组顺序切段（`group` / `groupLabel` 都由接口下发），
   * 前端不维护"每日 / 成长"这类分组表，也不重排组内顺序。
   */
  const taskGroups = computed<{ key: string; label: string; list: Task[] }[]>(() => {
    const groups: { key: string; label: string; list: Task[] }[] = []
    for (const task of taskList.value) {
      const existing = groups.find((group) => group.key === task.group)
      if (existing) {
        existing.list.push(task)
        continue
      }
      groups.push({ key: task.group, label: task.groupLabel, list: [task] })
    }
    return groups
  })

  async function loadTasks(): Promise<TaskList> {
    const result = await fetchTasks()
    tasks.value = result
    return result
  }

  /**
   * 领取任务奖励（U21，幂等：已领取会回放首次结果而不是报错）。
   * 本地把该任务置为已领取并减 `unclaimedCount`，这样按钮立刻置灰，
   * 不需要整页重新请求。
   */
  async function claim(taskId: string): Promise<ClaimResult> {
    if (claiming.value[taskId]) throw new Error('该任务正在领取中，请稍候')
    claiming.value[taskId] = true
    try {
      const result = await claimTask(taskId, { requestId: nextRequestId('claim') })

      const current = tasks.value
      if (current) {
        const target = current.list.find((task) => task.taskId === result.taskId)
        // 幂等回放时 `claimed` 可能已是 true：只有"首次真正领取"才递减可领取数
        if (target && !target.claimed) {
          target.claimed = true
          current.unclaimedCount = Math.max(0, current.unclaimedCount - 1)
        }
      }

      if (user.wallet) {
        user.wallet.diamond = result.currency.diamond
        user.wallet.ticket = result.currency.ticket
        user.wallet.dust = result.currency.dust
      }
      return result
    } finally {
      claiming.value[taskId] = false
    }
  }

  function isClaiming(taskId: string): boolean {
    return claiming.value[taskId] === true
  }

  // -------------------------------------------------------------------------
  // U17 货币流水（游标分页 + 币种/业务类型筛选）
  // -------------------------------------------------------------------------
  const ledgerList = ref<LedgerItem[]>([])
  const ledgerCursor = ref<string | null>(null)
  const ledgerHasMore = ref<boolean>(false)
  const ledgerLoading = ref<boolean>(false)
  /** 是否成功取过至少一页：用来区分 AsyncState 的 loading 与 empty */
  const ledgerFetched = ref<boolean>(false)
  const ledgerFilter = ref<LedgerFilter>({ currency: null, bizType: '' })

  /** 钱包页的"最近流水"摘要（与流水页的完整列表互不干扰） */
  const ledgerPreview = ref<LedgerItem[] | null>(null)
  /** 请求代次：只有"最新一次"请求的响应能写入列表 */
  let ledgerToken = 0

  const ledgerFilterActive = computed<boolean>(
    () => ledgerFilter.value.currency !== null || ledgerFilter.value.bizType !== '',
  )

  /**
   * 取一页流水。
   * `reset=true` 用于"首屏 / 切换筛选"：先清空再取，避免筛选结果与新条件混在一起。
   *
   * 并发安全：用递增 token 标记"最新一次请求"。切换筛选时可能有请求还在路上，
   * 旧请求回来后如果 token 已变就丢弃结果 —— 否则列表会被上一个筛选条件的数据覆盖。
   */
  async function loadLedger(options: { reset?: boolean } = {}): Promise<LedgerItem[]> {
    const reset = options.reset === true
    const token = ++ledgerToken

    ledgerLoading.value = true
    if (reset) {
      // 清空的同时把"已取过数据"打回 false：切换筛选时页面应回到 loading 骨架，
      // 而不是先闪一下"没有流水"再出现列表
      ledgerFetched.value = false
      ledgerList.value = []
      ledgerCursor.value = null
      ledgerHasMore.value = false
    }
    try {
      const page = await fetchLedger({
        currency: ledgerFilter.value.currency ?? undefined,
        bizType: ledgerFilter.value.bizType || undefined,
        cursor: ledgerCursor.value ?? undefined,
        size: LEDGER_PAGE_SIZE,
      })
      // 期间又发起了更新的请求 → 丢弃本次结果
      if (token !== ledgerToken) return ledgerList.value
      ledgerList.value = reset ? page.list : [...ledgerList.value, ...page.list]
      ledgerCursor.value = page.nextCursor
      ledgerHasMore.value = page.hasMore
      ledgerFetched.value = true
      return ledgerList.value
    } finally {
      // 旧请求失败/结束时不能把新请求的 loading 状态清掉
      if (token === ledgerToken) ledgerLoading.value = false
    }
  }

  /** 钱包页摘要：只取最新几条，不进流水页的分页状态 */
  async function loadLedgerPreview(): Promise<LedgerItem[]> {
    const page = await fetchLedger({ size: LEDGER_PREVIEW_SIZE })
    ledgerPreview.value = page.list
    return page.list
  }

  function setLedgerCurrency(currency: CurrencyType | null): void {
    if (ledgerFilter.value.currency === currency) return
    ledgerFilter.value = { ...ledgerFilter.value, currency }
  }

  function setLedgerBizType(bizType: string): void {
    if (ledgerFilter.value.bizType === bizType) return
    ledgerFilter.value = { ...ledgerFilter.value, bizType }
  }

  /** 清空筛选（清空后仍需调用方 `loadLedger({ reset: true })` 重新取数） */
  function resetLedgerFilter(): void {
    ledgerFilter.value = { currency: null, bizType: '' }
  }

  return {
    // 商店
    shop,
    shopReady,
    shopList,
    redeeming,
    loadShop,
    redeem,
    isRedeeming,
    refreshWalletQuietly,
    // 任务
    tasks,
    taskList,
    taskGroups,
    unclaimedCount,
    dailyResetAt,
    claiming,
    loadTasks,
    claim,
    isClaiming,
    // 流水
    ledgerList,
    ledgerPreview,
    ledgerHasMore,
    ledgerLoading,
    ledgerFetched,
    ledgerFilter,
    ledgerFilterActive,
    loadLedger,
    loadLedgerPreview,
    setLedgerCurrency,
    setLedgerBizType,
    resetLedgerFilter,
  }
})
