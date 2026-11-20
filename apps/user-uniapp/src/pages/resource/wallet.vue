<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="钱包与资源" :back="true" right-slot="流水" @back="back" @right="go('/pages/resource/ledger')" />
    <aichar-pc-nav current="shop" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="账户还没有任何资源记录"
          empty-action-text="去任务中心"
          @retry="onRetry"
        >
          <view v-if="wallet" class="wallet">
            <!-- ① 三种货币各占一张卡：结构完全一致，只有主色不同（钻石金 / 券 accent / 星尘紫） -->
            <view class="wallet__grid">
              <CurrencyCard
                v-for="(card, index) in currencyCards"
                :key="card.key"
                :class="{ 'wallet__last-single': index === currencyCards.length - 1 && index % 2 === 0 }"
                :label="card.label"
                :value="card.value"
                :note="card.note"
                :icon="card.icon"
                :tone="card.tone"
              />
            </view>

            <text class="wallet__rule">
              扣减顺序固定为 免费次数 → 抽卡券 → 钻石；单次抽取只用一种资源，不做混合扣减。
            </text>

            <!-- ② 今日免费单独成条：它是唯一"过了今天就没"的资源，不该混在币种卡里 -->
            <view class="wallet__free" role="button" @tap="openPool" @click="openPool">
              <view class="wallet__free-icon" aria-hidden="true">
                <text class="wallet__free-icon-text">✧</text>
              </view>
              <view class="wallet__free-main">
                <view class="wallet__free-title-row">
                  <text class="wallet__free-title">今日免费</text>
                  <text class="wallet__free-badge" :class="{ 'is-empty': freeToday <= 0 }">
                    {{ freeToday > 0 ? '可立即使用' : '今日已用完' }}
                  </text>
                </view>
                <text class="wallet__free-note">每日 00:00 重置 · 优先于抽卡券与钻石，仅用于单抽</text>
              </view>
              <view class="wallet__free-value-wrap">
                <text class="wallet__free-value num">{{ freeToday }}</text>
                <text class="wallet__free-unit">次</text>
              </view>
              <text class="wallet__free-arrow" aria-hidden="true">›</text>
            </view>

            <!-- ③ 今日消耗与抽卡统计：同一次 U16 返回，右栏并排，避免两段孤立的长条 -->
            <view class="wallet__stats">
              <view class="wallet__panel">
                <view class="wallet__panel-head">
                  <text class="wallet__panel-title">今日消耗</text>
                  <text class="wallet__panel-hint">按币种分别统计</text>
                </view>
                <view class="wallet__rows">
                  <view v-for="row in todayCostRows" :key="row.key" class="wallet__row">
                    <text class="wallet__row-label">{{ row.label }}</text>
                    <text class="wallet__row-value num">{{ row.value }}</text>
                  </view>
                </view>
              </view>

              <view class="wallet__panel">
                <view class="wallet__panel-head">
                  <text class="wallet__panel-title">抽卡统计</text>
                  <text class="wallet__panel-hint">服务端口径，前端不重算</text>
                </view>
                <view class="wallet__rows">
                  <view v-for="row in statRows" :key="row.key" class="wallet__row">
                    <text class="wallet__row-label">{{ row.label }}</text>
                    <text class="wallet__row-value num">{{ row.value }}</text>
                  </view>
                </view>
              </view>
            </view>

            <!-- ④ 支付能力：能力位为 false 的项不进数组 → DOM 里不存在（不是 CSS 隐藏） -->
            <aichar-section-title title="本端可用资源" :sub="capabilitySub" />
            <view class="wallet__methods">
              <aichar-tag v-for="method in availableMethods" :key="method.key" :text="method.label" tone="info" size="md" />
            </view>
            <view v-if="!capabilities.diamond" class="wallet__warn">
              <text class="wallet__warn-text">
                当前端不提供钻石购买，也不做任何外部支付引导（iOS 微信规则）；可继续使用免费次数、抽卡券与星尘。
              </text>
            </view>

            <!-- ⑤ 充值口径说明：首版没有充值入口，写清楚资源从哪来 -->
            <view class="wallet__note">
              <text class="wallet__note-title">关于充值</text>
              <text class="wallet__note-text">
                首版不支持真实货币充值，页面也不展示充值入口：钻石来自任务与活动发放、重复卡牌转化；
                抽卡券来自任务、活动与兑换商店；星尘来自重复卡牌转化与任务奖励。
              </text>
            </view>

            <!-- ⑤ 最近流水摘要：独立四态，取数失败不影响上面的余额 -->
            <aichar-section-title title="最近流水" :more="preview.length > 0 ? '查看全部' : ''" @more="go('/pages/resource/ledger')" />
            <aichar-async-state
              :state="previewState"
              :error="previewError"
              empty-text="还没有货币流水"
              empty-action-text="去任务中心"
              @retry="onPreviewRetry"
            >
              <view class="wallet__ledger">
                <LedgerRow v-for="row in preview" :key="row.ledgerId" :item="row" />
              </view>
            </aichar-async-state>

            <!-- ⑥ 主入口：两个都指向"能拿到资源"的下一步，不留死链 -->
            <view class="wallet__entries">
              <aichar-button type="primary" size="md" block label="做任务获取资源" @click="go('/pages/resource/tasks')" />
              <aichar-button type="ghost" size="md" block label="用星尘兑换道具" @click="go('/pages/resource/shop')" />
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 16 · 钱包 / 资源（02 §1.7 resource/wallet，U16 + U17 摘要）
 *
 * 三件不能混的事：
 *  1. **币种语义**：钻石 / 抽卡券 / 星尘各有独立来源与用途，一张卡一个语义块，
 *     不画"汇率"、不做换算，也不在这里实现扣减（扣减顺序只在抽取时由服务端决定）；
 *  2. **支付能力**：`getPayCapabilities()` 的能力位决定"本端可用资源"列表项与警示条，
 *     iOS 小程序 `diamond=false` 时钻石相关项**不渲染**（数组里没有 ≠ 用 CSS 藏起来）；
 *  3. **四态**：主区（U16）与"最近流水"（U17 摘要）各自一套 loading/empty/error/ready，
 *     流水取数失败不会把余额区域一起拖成错误页。
 *
 * 数据来源：余额与统计全部来自 U16（`useUserStore().wallet`），流水摘要来自 U17（store 里单独一页）。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { CURRENCY_LABEL } from '@aichar/shared/types'
import { formatNumber } from '@aichar/shared/format'
import type { PayCapabilities } from '@aichar/shared/domain'
import type { LedgerItem, Wallet } from '@aichar/shared/schema'
import CurrencyCard from '@/components/resource/CurrencyCard.vue'
import LedgerRow from '@/components/resource/LedgerRow.vue'
import { useTheme } from '@/composables/useTheme'
import { useResourceStore } from '@/stores/resource'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const resource = useResourceStore()
const user = useUserStore()
const { rootClass } = useTheme()

const errorText = ref<string>('')
const previewError = ref<string>('')

const wallet = computed<Wallet | null>(() => user.wallet)
const preview = computed<LedgerItem[]>(() => resource.ledgerPreview ?? [])
const capabilities = computed<PayCapabilities>(() => platform.pay.getPayCapabilities())
/** 今日免费次数：单独成条展示，所以从钱包快照里单独取一个值（不混进三币种卡片） */
const freeToday = computed<number>(() => wallet.value?.freeToday ?? 0)

/**
 * "空账户"判定：接口恒返回账户快照，所以 empty 只能由"所有资源为 0 且从未抽过卡"来定义。
 * 这是真实可达的新账号状态（不是为了让四态齐全而编的假分支）。
 */
const isEmptyAccount = computed<boolean>(() => {
  const current = wallet.value
  if (!current) return false
  return (
    current.diamond === 0 &&
    current.ticket === 0 &&
    current.dust === 0 &&
    current.freeToday === 0 &&
    current.drawStats.totalDraws === 0
  )
})

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!wallet.value) return 'loading'
  return isEmptyAccount.value ? 'empty' : 'ready'
})

const previewState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (previewError.value) return 'error'
  if (resource.ledgerPreview === null) return 'loading'
  return preview.value.length > 0 ? 'ready' : 'empty'
})

const currencyCards = computed<
  { key: string; label: string; value: string; note: string; icon: string; tone: 'diamond' | 'ticket' | 'dust' }[]
>(() => {
  const current = wallet.value
  if (!current) return []
  return [
    {
      key: 'diamond',
      label: CURRENCY_LABEL[1],
      value: formatNumber(current.diamond),
      note: '任务与活动发放、重复转化获得；抽取时优先级最低',
      icon: '◆',
      tone: 'diamond',
    },
    {
      key: 'ticket',
      label: CURRENCY_LABEL[2],
      value: formatNumber(current.ticket),
      note: '任意开放卡池可用；与钻石同时持有时优先扣券',
      icon: '▤',
      tone: 'ticket',
    },
    {
      key: 'dust',
      label: CURRENCY_LABEL[3],
      value: formatNumber(current.dust),
      note: '重复卡牌转化获得；可在兑换商店换取道具',
      icon: '✦',
      tone: 'dust',
    },
  ]
})

const todayCostRows = computed<{ key: string; label: string; value: string }[]>(() => {
  const current = wallet.value
  if (!current) return []
  return [
    { key: 'diamond', label: CURRENCY_LABEL[1], value: formatNumber(current.todayCost.diamond) },
    { key: 'ticket', label: CURRENCY_LABEL[2], value: formatNumber(current.todayCost.ticket) },
    { key: 'dust', label: CURRENCY_LABEL[3], value: formatNumber(current.todayCost.dust) },
  ]
})

const statRows = computed<{ key: string; label: string; value: string }[]>(() => {
  const stats = wallet.value?.drawStats
  if (!stats) return []
  return [
    { key: 'total', label: '累计抽卡', value: `${formatNumber(stats.totalDraws)} 次` },
    { key: 'ssr', label: 'SSR 次数', value: `${formatNumber(stats.ssrCount)} 次` },
    { key: 'pity', label: '平均出货', value: stats.avgPity > 0 ? `${stats.avgPity} 抽 / SSR` : '暂无' },
  ]
})

/** 能力位为 false 的资源**不进入数组**，模板里也就不会渲染出这一项 */
const availableMethods = computed<{ key: string; label: string }[]>(() => {
  const rows: { key: string; label: string }[] = []
  const caps = capabilities.value
  if (caps.free) rows.push({ key: 'free', label: '免费次数' })
  if (caps.ticket) rows.push({ key: 'ticket', label: CURRENCY_LABEL[2] })
  if (caps.diamond) rows.push({ key: 'diamond', label: CURRENCY_LABEL[1] })
  return rows
})

const capabilitySub = computed<string>(() => (capabilities.value.diamond ? '含钻石' : '本端不含钻石（规则限制）'))

async function loadPreview(): Promise<void> {
  previewError.value = ''
  try {
    await resource.loadLedgerPreview()
  } catch (err) {
    previewError.value = err instanceof Error && err.message ? err.message : '加载流水失败'
  }
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    await user.refreshWallet()
    await loadPreview()
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载钱包失败'
  }
}

/** AsyncState 的空态与错误态共用一个回调：空态给"下一步"，错误态重试 */
function onRetry(): void {
  if (asyncState.value === 'empty') {
    go('/pages/resource/tasks')
    return
  }
  void load()
}

function onPreviewRetry(): void {
  if (previewState.value === 'empty') {
    go('/pages/resource/tasks')
    return
  }
  void loadPreview()
}

function go(path: string): void {
  platform.router.to(path)
}

/** 免费次数只在卡池里用：卡池是 tabBar 页，小程序必须 switchTab */
function openPool(): void {
  platform.router.switchTab('/pages/pool/index')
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

.wallet {
  display: flex;
  flex-direction: column;
  padding-bottom: var(--space-2);
}

/* 三币种同排：小屏 3 列（数值可读优先），说明文字从 sm 起才出现 */
.wallet__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2-5);
}

.wallet__last-single {
  grid-column: span 2;
}

@include bp.up(sm) {
  .wallet__grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .wallet__last-single {
    grid-column: auto;
  }
}

.wallet__rule {
  display: block;
  margin-top: var(--space-2);
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

/* 今日免费：单独成条、整条可点（去卡池用掉），它是页面上唯一带"紧迫感"的资源 */
.wallet__free {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--grad-banner);
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}

.wallet__free:active {
  transform: scale(0.995);
}

@media (hover: hover) {
  .wallet__free:hover {
    border-color: var(--accent);
  }
}

.wallet__free-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex: none;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--accent);
}

.wallet__free-icon-text {
  font-size: var(--fx-lg);
  line-height: 1;
  color: var(--accent);
}

.wallet__free-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-1);
}

.wallet__free-title-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.wallet__free-title {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.wallet__free-badge {
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
  white-space: nowrap;
}

.wallet__free-badge.is-empty {
  background: var(--bg-input);
  color: var(--text-3);
}

.wallet__free-note {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.wallet__free-value-wrap {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-0);
  flex: none;
}

.wallet__free-value {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.wallet__free-unit {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.wallet__free-arrow {
  flex: none;
  font-size: var(--fx-lg);
  line-height: 1;
  color: var(--text-3);
}

/* 今日消耗 / 抽卡统计：两张同构小面板，桌面并排，移动端上下 */
.wallet__stats {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.wallet__panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.wallet__panel-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  padding-bottom: var(--space-2);
  border-bottom: var(--border-hairline) solid var(--line);
}

.wallet__panel-title {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.wallet__panel-hint {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.wallet__rows {
  display: flex;
  flex-direction: column;
}

.wallet__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: 32px;
}

.wallet__row + .wallet__row {
  border-top: var(--border-hairline) solid var(--line);
}

.wallet__row-label {
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.wallet__row-value {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.wallet__methods {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.wallet__warn {
  margin-top: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
}

.wallet__warn-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--warning);
}

/* 关于充值：阅读型说明卡，与上面的统计数据卡同圆角同底色 */
.wallet__note {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
}

.wallet__note-title {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.wallet__note-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

.wallet__ledger {
  display: flex;
  flex-direction: column;
  padding: 0 var(--space-4);
  background: var(--bg-card);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
}

.wallet__entries {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-5);
}

@include bp.up(sm) {
  .wallet__stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .wallet__grid {
    gap: var(--space-3);
  }
}
/* 触控端：页面内所有按钮（底部两个 CTA / 重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
