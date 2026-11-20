<template>
  <view class="page-root" :class="rootClass">
    <aichar-pc-nav current="bag" @change="onPCNav" />
    <ObservatoryStage v-if="!showItems" title="背包" image="/static/observatory/bag.webp" side-art>
      <view class="vault">
        <button class="vault__row" @click="platform.router.to('/pages/resource/tickets')"><text>抽卡券</text><text class="vault__amount">{{ user.wallet?.ticket ?? '—' }} 张</text></button>
        <button class="vault__row" @click="openDust"><text>星尘</text><text class="vault__amount">{{ user.wallet?.dust ?? '—' }}</text></button>
        <button v-if="walletError" class="obs-link" @click="loadWallet">余额获取失败，重试</button>
      </view>
      <view class="obs-actions vault-actions">
        <button class="obs-action" @click="goShop">星尘商店 ›</button>
        <button class="obs-link" @click="showItems = true">道具与余卡 ›</button>
      </view>
    </ObservatoryStage>
    <view v-else class="page-body has-tabbar">
      <view class="bag-tools">
        <aichar-button type="ghost" size="sm" label="‹ 返回背包" @click="showItems = false" />
        <aichar-button type="ghost" size="sm" label="重复卡转化" @click="platform.router.to('/pages/collection/convert')" />
      </view>
      <view class="page-content is-narrow">
        <!-- 汇总：件数来自真实道具列表，不写死任何数量 -->
        <view class="bag__summary surface">
          <view class="bag__summary-main">
            <text class="num bag__summary-value">{{ items.length }}</text>
            <text class="bag__summary-unit">种道具</text>
            <text class="bag__summary-sep" aria-hidden="true">·</text>
            <text class="num bag__summary-value">{{ totalCount }}</text>
            <text class="bag__summary-unit">件</text>
          </view>
          <text class="bag__summary-note">完成任务或在兑换商店获得的道具会进这里</text>
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="背包还是空的，完成任务或在商店兑换可以获得道具"
          empty-action-text="去卡池抽卡"
          @retry="onRetry"
        >
          <!-- 按道具类型分组展示（类型名由接口下发 itemTypeName，页面不维护映射表） -->
          <view class="bag__groups">
            <view v-for="group in groups" :key="group.key" class="bag__group surface">
              <view class="bag__group-head">
                <view class="bag__group-badge" aria-hidden="true">
                  <text class="bag__group-badge-text">{{ firstChar(group.name) }}</text>
                </view>
                <text class="bag__group-name">{{ group.name }}</text>
                <text class="num bag__group-count">{{ group.items.length }} 种 · {{ groupTotal(group) }} 件</text>
              </view>

              <view class="bag__list">
                <view v-for="item in group.items" :key="item.itemId" class="bag__item">
                  <!-- 图标位用道具名首字占位：接口 iconUrl 可能为空，且包内不放图片资源 -->
                  <view class="bag__icon">
                    <text class="bag__icon-text">{{ firstChar(item.name) }}</text>
                  </view>
                  <view class="bag__meta grow">
                    <text class="bag__name">{{ item.name }}</text>
                    <text class="bag__sub">{{ expireText(item) }}</text>
                  </view>
                  <text class="num bag__count">×{{ item.count }}</text>
                </view>
              </view>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <aichar-tab-bar current="bag" @change="onTab" />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 13 · 背包（02 §1.7 collection/bag，tabBar 第 3 项；02 §5.2 矩阵：U19）
 *
 * 数据链：U19 `fetchItems` → 道具列表（`itemType` + `itemTypeName` + `count` + `expireAt`）。
 *
 * 两个刻意的选择：
 *  1. **不画分组映射表**：分组名直接用接口下发 `itemTypeName`（服务端翻译），
 *     这样后台新增道具类型时用户端零改动；
 *  2. **不用 `<image :src="item.iconUrl">`**：`iconUrl` 允许为空，且包内 0 字节图片资源是
 *     硬约束（02 §6.4-19），图标位统一用文字占位，等美术给图再换成 CardArt 同类外壳。
 */
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { CURRENCY } from '@aichar/shared/types'
import ObservatoryStage from '@/components/ObservatoryStage.vue'
import { useResourceStore } from '@/stores/resource'
import { useUserStore } from '@/stores/user'

import { getPlatform } from '@aichar/platform'
import { formatDateTime } from '@aichar/shared/format'
import type { Item } from '@/api'
import { fetchItems } from '@/api'
import { useTheme } from '@/composables/useTheme'

interface ItemGroup {
  key: string
  name: string
  items: Item[]
}

const platform = getPlatform()
const { rootClass } = useTheme()

const user = useUserStore()
const resource = useResourceStore()
const showItems = ref(false)
const walletError = ref(false)

function openDust(): void {
  resource.resetLedgerFilter()
  resource.setLedgerCurrency(CURRENCY.DUST)
  platform.router.to('/pages/resource/ledger')
}

async function loadWallet(): Promise<void> {
  walletError.value = false
  try {
    await user.refreshWallet()
  } catch {
    walletError.value = true
  }
}

const items = ref<Item[]>([])
const errorText = ref<string>('')
const loaded = ref<boolean>(false)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!loaded.value) return 'loading'
  return items.value.length > 0 ? 'ready' : 'empty'
})

const totalCount = computed<number>(() => items.value.reduce((sum, item) => sum + item.count, 0))

/** 按 itemType 分组；分组顺序按出现顺序（服务端已排好），不在这里二次排序 */
const groups = computed<ItemGroup[]>(() => {
  const map = new Map<string, ItemGroup>()
  for (const item of items.value) {
    const key = String(item.itemType)
    const existing = map.get(key)
    if (existing) existing.items.push(item)
    else map.set(key, { key, name: item.itemTypeName, items: [item] })
  }
  return Array.from(map.values())
})

function groupTotal(group: ItemGroup): number {
  return group.items.reduce((sum, item) => sum + item.count, 0)
}

function firstChar(text: string): string {
  return text ? (Array.from(text)[0] ?? '') : ''
}

/** 过期时间：`null` = 永久有效（接口口径），不自己编造时间 */
function expireText(item: Item): string {
  return item.expireAt ? `${formatDateTime(item.expireAt)} 过期` : '永久有效'
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    const result = await fetchItems()
    items.value = result.list
    loaded.value = true
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载背包失败'
  }
}

/**
 * AsyncState 的空态按钮与错误态重试共用 `retry`：
 * 空态是"加载成功但没有道具"，刷新没有意义 → 直接把用户送去能拿到道具的卡池；
 * 错误态才是真重试。
 */
function onRetry(): void {
  if (asyncState.value === 'empty') {
    platform.router.switchTab('/pages/pool/index')
    return
  }
  void load()
}

function goShop(): void {
  platform.router.to('/pages/resource/shop')
}

function onTab(id: string): void {
  if (id === 'bag') return
  if (id === 'pool') platform.router.switchTab('/pages/pool/index')
  else if (id === 'collection') platform.router.switchTab('/pages/collection/index')
  else if (id === 'mine') platform.router.switchTab('/pages/mine/index')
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

onShow(() => {
  void loadWallet()
  void load()
})
</script>

<style scoped lang="scss">
.vault {
  position: absolute; bottom: 26%; left: 5%; right: 5%; padding: 0 16px;
  background: var(--bg-glass); border: 1px solid var(--line-2); border-radius: var(--radius-lg);
}
.vault__row { display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 7px 2px; background: transparent; color: var(--accent-3); font: 600 18px/1.4 "Songti SC", SimSun, serif; }
.vault__row::after { border: none; }
.vault__row + .vault__row { border-top: 1px solid var(--line); }
.vault__amount { font-size: 24px; font-variant-numeric: tabular-nums; }
.bag-tools { display: flex; gap: var(--space-2); margin-bottom: var(--space-3); }
@media (orientation: landscape) {
  .vault, .vault-actions { left: auto; right: 6%; width: 37%; }
  .vault { bottom: 37%; }
  .vault-actions .obs-action { min-width: 80%; }
}
.bag__summary {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-3);
}

.bag__summary-main {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-1);
}

.bag__summary-value {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.bag__summary-unit {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.bag__summary-sep {
  padding: 0 var(--space-0-5);
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.bag__summary-note {
  flex: 1 1 100%;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.bag__groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

/* 一个类型 = 一张卡：类型抬头 + 分隔的明细行，避免"每件道具一张卡"的碎片感 */
.bag__group {
  overflow: hidden;
}

.bag__group-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-3);
  border-bottom: var(--border-hairline) solid var(--line);
  background: var(--bg-input);
}

.bag__group-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: var(--radius-xs);
  border: var(--border-hairline) solid var(--line-2);
  background: var(--bg-card-solid);
}

.bag__group-badge-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.bag__group-name {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.bag__group-count {
  margin-left: auto;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.bag__list {
  display: flex;
  flex-direction: column;
}

.bag__item {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  min-height: 44px;
  padding: var(--space-2-5) var(--space-3);
  border-bottom: var(--border-hairline) solid var(--line);
}

.bag__item:last-child {
  border-bottom: none;
}

.bag__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex: none;
  border-radius: var(--radius-sm);
  background: var(--bg-3);
  border: var(--border-hairline) solid var(--line);
}

.bag__icon-text {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.bag__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.bag__name {
  overflow: hidden;
  font-size: var(--fx-base);
  color: var(--text-1);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bag__sub {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

/* 数量是最需要"对齐比较"的数字：等宽 + 右侧固定宽度 */
.bag__count {
  flex: none;
  min-width: 48px;
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-align: right;
}
</style>
