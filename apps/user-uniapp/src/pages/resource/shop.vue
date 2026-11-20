<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="星尘商店" :back="true" right-slot="钱包" @back="back" @right="go('/pages/resource/wallet')" />
    <aichar-pc-nav current="shop" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content">
        <view class="shop__balance">
          <view>
            <text class="shop__balance-label">可用星尘</text>
            <text class="shop__amount num">{{ user.wallet ? formatNumber(dust) : '—' }}</text>
          </view>
          <aichar-button type="ghost" size="sm" label="我的钱包 ›" @click="go('/pages/resource/wallet')" />
        </view>

        <!-- 分类来自接口 typeName（U22 没有"稀有度"字段，所以不造这一维） -->
        <view class="shop__filters">
          <aichar-chip label="全部" :value="String(resource.shopList.length)" :active="typeFilter === ''" @click="setType('')" />
          <aichar-chip
            v-for="option in typeOptions"
            :key="option.value"
            :label="option.label"
            :value="String(option.count)"
            :active="typeFilter === option.value"
            @click="setType(option.value)"
          />
          <aichar-chip label="只看在售" icon="✓" :active="onlyOnSale" @click="toggleOnlyOnSale" />
          <aichar-chip label="可立即兑换" :active="onlyAffordable" @click="onlyAffordable = !onlyAffordable" />
        </view>

        <view v-if="receipt" class="shop__receipt">
          <view><text class="shop__receipt-title">{{ receipt.name }} ×{{ receipt.amount }} 已到账</text>
            <text>消耗 {{ receipt.spent }} 星尘 · 剩余 {{ receipt.balance }} 星尘</text></view>
          <aichar-button type="ghost" size="sm" :label="receipt.ticket ? '查看抽卡券 ›' : '查看背包 ›'" @click="openReceipt" />
        </view>
        <text v-if="failureText" class="shop__failure">{{ failureText }}</text>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="商店暂时没有可兑换的商品"
          empty-action-text="刷新"
          @retry="load"
        >
          <view class="shop__list">
            <ShopItemCard
              v-for="item in visibleItems"
              :key="item.itemId"
              :item="item"
              :dust="dust"
              :busy="resource.isRedeeming(item.itemId)"
              @redeem="askRedeem"
            />
          </view>

          <!-- "筛选后没结果"与"商店本身为空"是两件事，必须给不同的下一步 -->
          <aichar-empty-state
            v-if="visibleItems.length === 0"
            icon="◇"
            text="当前筛选条件下没有商品"
            action-text="清空筛选"
            @action="clearFilters"
          />
        </aichar-async-state>
      </view>
    </view>

    <aichar-confirm-modal
      v-model:visible="confirmVisible"
      :title="confirmTitle"
      :desc="confirmDesc"
      :cost-text="confirmCost"
      :actions="confirmActions"
      @action="onConfirmAction"
      @close="closeConfirm"
    />
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 15 · 兑换商店（02 §1.7 resource/shop，U22 列表 + U23 兑换）
 *
 * 这一页要证明的四件事：
 *  1. **零业务数据字面量**：商品名/描述/价格/库存/型号标签全部来自 U22，
 *     页面里连"抽卡券"这种商品名都没有（分类用的也是接口的 `typeName`）；
 *  2. **二次确认**：任何兑换都先过 `ConfirmModal`，确认按钮上写明消耗与当前余额；
 *  3. **幂等 + 防重复提交**：`requestId` 由 store 生成，连点在网络往返期间不会发第二个请求；
 *  4. **失败要有明确文案**：星尘不足 / 已达上限 / 已售罄或未开放分别给不同提示，
 *     错误码来自 `HttpError`（mock 与服务端共用同一套 ERROR_CODE）。
 *
 * 关于支付能力：商店的计价币种是**星尘**（U22 `priceDust`），不存在钻石/现金支付路径，
 * 因此这一页不渲染任何"钻石购买"按钮 —— 不是隐藏，而是本来就没有这条业务路径。
 * 能力位（`getPayCapabilities()`）在钱包页用于说明"本端可用资源"，见 wallet.vue。
 */
import { computed, onMounted, ref } from 'vue'
import {
  type ConfirmAction,
} from '@aichar/ui'
import { getPlatform } from '@aichar/platform'
import { HttpError } from '@aichar/shared'
import { ERROR_CODE } from '@aichar/shared/schema'
import type { ShopItem } from '@aichar/shared/schema'
import { formatNumber } from '@aichar/shared/format'
import ShopItemCard from '@/components/resource/ShopItemCard.vue'
import { useTheme } from '@/composables/useTheme'
import { useResourceStore } from '@/stores/resource'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const resource = useResourceStore()
const user = useUserStore()
const { rootClass } = useTheme()

const errorText = ref<string>('')
const receipt = ref<{name:string;amount:number;spent:number;balance:number;ticket:boolean}>()
function openReceipt() {
  if (receipt.value?.ticket) go('/pages/resource/tickets')
  else platform.router.switchTab('/pages/collection/bag')
}
const failureText = ref<string>('')

/** 分类筛选值：`''` = 全部；其余是 `String(item.type)`（U22 的 type 是 1~4 的枚举） */
const typeFilter = ref<string>('')
const onlyOnSale = ref<boolean>(false)
const onlyAffordable = ref(false)

/** 待确认的商品：`ConfirmModal` 打开期间一直指向它，避免"确认时商品被换掉" */
const pending = ref<ShopItem | null>(null)
const confirmVisible = ref<boolean>(false)
const submitting = ref<boolean>(false)

const dust = computed<number>(() => user.wallet?.dust ?? 0)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!resource.shopReady) return 'loading'
  return resource.shopList.length > 0 ? 'ready' : 'empty'
})

/**
 * 分类选项由接口数据聚合，不维护"1 抽卡券 / 2 徽章 …"这种前端映射表：
 * 一旦后台改了商品分类文案，这里自动跟着变。
 */
const typeOptions = computed<{ value: string; label: string; count: number }[]>(() => {
  const map = new Map<string, { value: string; label: string; count: number }>()
  for (const item of resource.shopList) {
    const key = String(item.type)
    const existing = map.get(key)
    if (existing) existing.count += 1
    else map.set(key, { value: key, label: item.typeName, count: 1 })
  }
  return [...map.values()]
})

/** 与 ShopItemCard 同一口径：限量兑满即视为"不在售"（组件里负责展示原因，这里只负责筛选） */
function isSoldOut(item: ShopItem): boolean {
  return item.perUserLimit > 0 && item.boughtCount >= item.perUserLimit
}

const visibleItems = computed<ShopItem[]>(() =>
  resource.shopList.filter((item) => {
    if (typeFilter.value && String(item.type) !== typeFilter.value) return false
    if ((onlyOnSale.value || onlyAffordable.value) && (!item.enabled || isSoldOut(item))) return false
    if (onlyAffordable.value && (!user.wallet || item.priceDust > dust.value)) return false
    return true
  }),
)

const confirmTitle = computed<string>(() => (pending.value ? `兑换 ${pending.value.name}` : '兑换确认'))

const confirmDesc = computed<string>(() => {
  const item = pending.value
  if (!item) return ''
  const pieces = [item.desc, `每次获得 ×${formatNumber(item.amount)}`, item.stockText]
  return pieces.filter((piece) => piece.length > 0).join(' · ')
})

const confirmCost = computed<string>(() => {
  const item = pending.value
  if (!item) return ''
  return `本次消耗：${formatNumber(item.priceDust)} 星尘（当前余额 ${formatNumber(dust.value)}）`
})

const confirmActions = computed<ConfirmAction[]>(() => {
  const item = pending.value
  const notEnough = item !== null && dust.value < item.priceDust
  const blocked = item === null || submitting.value || notEnough
  return [
    {
      key: 'confirm',
      label: submitting.value ? '兑换中…' : '确认兑换',
      type: 'primary',
      disabled: blocked,
      reason: notEnough ? '星尘不足' : '',
    },
    { key: 'cancel', label: '取消', type: 'ghost' },
  ]
})

/**
 * 兑换失败文案：错误码 → 用户能据此行动的一句话。
 * 服务端下发的 `err.message` 只做兜底，因为"星尘不足"这四个字不告诉用户去哪儿拿星尘。
 */
function explainRedeemError(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.code === ERROR_CODE.DUST_NOT_ENOUGH) {
      return '星尘不足：可在任务中心领取奖励，或把重复卡牌转化为星尘后再来'
    }
    if (err.code === ERROR_CODE.SHOP_ITEM_UNAVAILABLE) {
      return '该商品已售罄、已达兑换上限或暂未开放'
    }
    if (err.code === ERROR_CODE.NOT_FOUND) return '商品不存在或已下架，请刷新列表'
    if (err.code === ERROR_CODE.UNAUTHORIZED || err.code === ERROR_CODE.TOKEN_EXPIRED) {
      return '登录状态已失效，请重新登录后再兑换'
    }
    if (err.message) return err.message
  }
  return err instanceof Error && err.message ? err.message : '兑换失败，请稍后重试'
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    await resource.loadShop()
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载商店失败'
    return
  }
  // 余额是配角：刷新失败只影响余额条，不该把已加载好的商品列表整页变成错误页
  await resource.refreshWalletQuietly()
}

function setType(value: string): void {
  typeFilter.value = value
}

function toggleOnlyOnSale(): void {
  onlyOnSale.value = !onlyOnSale.value
}

function clearFilters(): void {
  typeFilter.value = ''
  onlyOnSale.value = false
  onlyAffordable.value = false
}

function askRedeem(itemId: string): void {
  const target = resource.shopList.find((item) => item.itemId === itemId)
  if (!target) return
  pending.value = target
  failureText.value = ''
  confirmVisible.value = true
}

function closeConfirm(): void {
  confirmVisible.value = false
}

async function submitRedeem(): Promise<void> {
  const item = pending.value
  if (!item || submitting.value) return
  submitting.value = true
  failureText.value = ''
  try {
    const result = await resource.redeem(item.itemId, 1)
    closeConfirm()
    receipt.value = { name:result.item.name,amount:result.item.amount,spent:result.priceDustTotal,balance:result.currency.dust,ticket:item.type === 1 }
    platform.toast.show(
      `已兑换 ${result.item.name} ×${result.quantity} · 余额 ${formatNumber(result.currency.dust)} 星尘`,
      { tone: 'success' },
    )
  } catch (err) {
    // 失败时关掉确认框再给文案：避免用户以为"再点一次"就能过
    closeConfirm()
    failureText.value = explainRedeemError(err)
    platform.toast.show(failureText.value, { tone: 'error' })
  } finally {
    submitting.value = false
  }
}

function onConfirmAction(key: string): void {
  if (key !== 'confirm') {
    closeConfirm()
    return
  }
  void submitRedeem()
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
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.shop__balance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-4);
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: radial-gradient(ellipse at top right, var(--accent-soft), transparent 70%), var(--bg-card);
  border: 1px solid var(--line-2);
}
.shop__balance-label {
  display: block;
  font-size: var(--fx-sm);
  color: var(--text-2);
}
.shop__amount {
  font-size: clamp(32px, 5vw, 46px);
  line-height: 1.25;
  color: var(--accent-3);
}

.shop__filters {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

/* 触控端：筛选 chip 热区补到 44px（字号不变，只加高） */
@include bp.down(md) {
  .shop__filters :deep(.aichar-chip) {
    min-height: 44px;
  }
}

.shop__failure {
  display: block;
  margin-bottom: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--danger);
}

.shop__list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: var(--space-2-5);
}

@include bp.up(sm) {
  .shop__list {
    gap: var(--space-3);
  }
}
/* 触控端：页面内所有按钮（重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
.shop__receipt {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px;flex-wrap:wrap;margin:12px 0;background:var(--bg-2);border-left:2px solid var(--accent);font-size:13px;color:var(--text-2)}
.shop__receipt-title {display:block;color:var(--text-1);font-size:18px}
</style>
