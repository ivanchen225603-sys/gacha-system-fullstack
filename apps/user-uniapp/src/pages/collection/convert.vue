<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="卡牌转化" :back="true" right-slot="图鉴" @back="back" @right="goGallery" />
    <aichar-pc-nav current="collection" @change="onPCNav" />

    <view class="page-body convert__body">
      <view class="page-content">
        <!-- ① 当前资源（来自 U16）：作为"转化后余额"的对照基准 -->
        <view class="convert__wallet surface">
          <view class="convert__wallet-item">
            <text class="convert__wallet-label">当前钻石</text>
            <text class="num convert__wallet-value">{{ walletDiamond }}</text>
          </view>
          <view class="convert__wallet-sep" aria-hidden="true" />
          <view class="convert__wallet-item">
            <text class="convert__wallet-label">当前星尘</text>
            <text class="num convert__wallet-value">{{ walletDust }}</text>
          </view>
          <aichar-button type="ghost" size="sm" label="去星尘商店 ›" @click="platform.router.to('/pages/resource/shop')" />
        </view>

        <text v-if="receipt" class="convert__receipt">{{ receipt }}</text>
        <!-- ② 规则提示：可转化范围与"至少保留 1 张"来自接口给出的 convertibleCount -->
        <text class="t-xs dim convert__note">
          只列出持有 2 张以上的卡牌；转化会保留 1 张，图鉴不会变黑。确认前可预览星尘与钻石收益。
        </text>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="没有多余的重复卡牌可以转化"
          empty-action-text="去图鉴看看"
          @retry="reload"
        >
          <view class="convert__toolbar">
            <text class="convert__toolbar-text">
              已选 <text class="num convert__toolbar-num">{{ selected.length }}</text> /
              <text class="num">{{ candidates.length }}</text> 种
            </text>
            <aichar-button type="ghost" size="sm" @click="toggleAll">{{ allSelected ? '取消全选' : '全选' }}</aichar-button>
          </view>

          <view class="convert__list">
            <view
              v-for="row in rows"
              :key="row.item.cardId"
              class="convert__row surface"
              :class="{ 'is-selected': isSelected(row.item.cardId) }"
              role="checkbox"
              :aria-checked="isSelected(row.item.cardId) ? 'true' : 'false'"
              @tap.stop="onRowTap(row.item.cardId)"
              @click.stop="onRowTap(row.item.cardId)"
            >
              <!-- 勾选框：视觉 26px，但整行都是热区（远超 44px） -->
              <view class="convert__check" aria-hidden="true">
                <text v-if="isSelected(row.item.cardId)" class="convert__check-mark">✓</text>
              </view>
              <aichar-card-art
                :image="row.item.thumbUrl || row.item.imageUrl"
                :card-style="row.item.style"
                :color="row.item.color"
                :rarity="row.item.rarity"
                :alt="row.item.name"
                size="sm"
                :show-stars="false"
              />
              <view class="convert__meta grow">
                <view class="convert__head">
                  <aichar-rarity-badge :rarity="row.item.rarity" variant="label" />
                  <text class="t-base convert__card-name">{{ row.item.name }}</text>
                </view>
                <text class="convert__count">持有 {{ row.item.count }} 张 · 可转化 {{ row.maxConvertible }} 张</text>
                <view class="convert__reward">
                  <text class="convert__reward-label">收益</text>
                  <text class="num convert__reward-value">+{{ formatNumber(row.diamond) }}</text>
                  <text class="convert__reward-unit">钻</text>
                  <text class="convert__reward-divider" aria-hidden="true">/</text>
                  <text class="num convert__reward-value">+{{ formatNumber(row.dust) }}</text>
                  <text class="convert__reward-unit">星尘</text>
                </view>
              </view>
            </view>
          </view>

          <!-- ③ 结算条：决策信息（能得到多少 + 转化后余额）必须比"确认"按钮更显眼 -->
          <view class="convert__footer surface">
            <view class="convert__preview">
              <text class="convert__preview-label">
                {{ totalConvertCount > 0 ? `预计获得 · 共转化 ${totalConvertCount} 张` : '选中的卡牌会显示转化收益' }}
              </text>
              <view v-if="totalConvertCount > 0" class="convert__gains">
                <view class="convert__gain">
                  <text class="num convert__gain-value">+{{ formatNumber(previewDiamond) }}</text>
                  <text class="convert__gain-unit">钻石</text>
                </view>
                <view class="convert__gain">
                  <text class="num convert__gain-value">+{{ formatNumber(previewDust) }}</text>
                  <text class="convert__gain-unit">星尘</text>
                </view>
              </view>
              <text v-else class="convert__preview-empty">勾选任意卡牌即可看到合计收益</text>
              <text v-if="totalConvertCount > 0" class="num convert__preview-after">
                转化后钻石 {{ walletDiamond }} → {{ walletDiamond + previewDiamond }}
              </text>
            </view>
            <aichar-button
              type="primary"
              size="lg"
              :block="true"
              :disabled="selected.length === 0"
              :loading="submitting"
              label="确认转化"
              @click="openConfirm"
            />
          </view>
        </aichar-async-state>
      </view>
    </view>

    <aichar-tab-bar current="collection" @change="onTab" />

    <!-- ④ 二次确认：转化不可撤销，必须有确认弹窗 -->
    <aichar-confirm-modal
      :visible="confirmVisible"
      title="确认转化"
      :desc="confirmDesc"
      :cost-text="confirmCost"
      :actions="confirmActions"
      @action="onConfirmAction"
      @close="confirmVisible = false"
    />
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 14 · 重复转化（02 §1.7 collection/convert；02 §5.2 矩阵：U13 + U14）
 */
import { computed, onMounted, ref } from 'vue'
import {
  type ConfirmAction,
} from '@aichar/ui'
import { getPlatform } from '@aichar/platform'
import { convertTotal } from '@aichar/shared/domain'
import { formatNumber } from '@aichar/shared/format'
import type { MyCardItem } from '@/api'
import { convertCards, fetchMyCards } from '@/api'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { useTheme } from '@/composables/useTheme'
import { useCollectionStore } from '@/stores/collection'
import { useUserStore } from '@/stores/user'

interface ConvertRow {
  item: MyCardItem
  maxConvertible: number
  diamond: number
  dust: number
}

const platform = getPlatform()
const collection = useCollectionStore()
const user = useUserStore()
const { rootClass } = useTheme()

const candidates = ref<MyCardItem[]>([])
const selected = ref<string[]>([])
const errorText = ref<string>('')
const loaded = ref<boolean>(false)
const submitting = ref<boolean>(false)
const receipt = ref('')
const confirmVisible = ref<boolean>(false)

const requestIds = new Map<string, string>()
let sequence = 0

const walletDiamond = computed<number>(() => user.wallet?.diamond ?? 0)
const walletDust = computed<number>(() => user.wallet?.dust ?? 0)

function requestIdFor(cardId: string): string {
  const cached = requestIds.get(cardId)
  if (cached) return cached
  sequence += 1
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  const id = `cvt-${Date.now().toString(36)}-${sequence.toString(36)}-${rand}`
  requestIds.set(cardId, id)
  return id
}

const rows = computed<ConvertRow[]>(() =>
  candidates.value.map((item) => {
    const total = convertTotal(item.rarity, item.count, item.count - 1)
    return {
      item,
      maxConvertible: total.maxConvertible,
      diamond: total.diamond,
      dust: total.dust,
    }
  }),
)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!loaded.value) return 'loading'
  return rows.value.length > 0 ? 'ready' : 'empty'
})

const selectedRows = computed<ConvertRow[]>(() => rows.value.filter((row) => selected.value.includes(row.item.cardId)))

const allSelected = computed<boolean>(
  () => rows.value.length > 0 && selected.value.length === rows.value.length,
)

const previewDiamond = computed<number>(() => selectedRows.value.reduce((sum, row) => sum + row.diamond, 0))
const previewDust = computed<number>(() => selectedRows.value.reduce((sum, row) => sum + row.dust, 0))
const totalConvertCount = computed<number>(() =>
  selectedRows.value.reduce((sum, row) => sum + row.maxConvertible, 0),
)

const confirmDesc = computed<string>(
  () => `将转化 ${selectedRows.value.length} 种卡牌共 ${totalConvertCount.value} 张，转化后不可撤销。`,
)
const confirmCost = computed<string>(
  () => `预计获得 +${formatNumber(previewDiamond.value)} 钻 / +${formatNumber(previewDust.value)} 星尘`,
)
const confirmActions = computed<ConfirmAction[]>(() => [
  {
    key: 'confirm',
    label: submitting.value ? '转化中…' : '确认转化',
    type: 'primary',
    disabled: submitting.value,
  },
  { key: 'cancel', label: '再想想', type: 'ghost', disabled: submitting.value },
])

function isSelected(cardId: string): boolean {
  return selected.value.includes(cardId)
}

function toggle(cardId: string): void {
  if (submitting.value) return
  selected.value = isSelected(cardId)
    ? selected.value.filter((id) => id !== cardId)
    : [...selected.value, cardId]
}

let lastRowTapAt = 0
let lastRowTapId = ''

function onRowTap(cardId: string): void {
  const at = Date.now()
  if (lastRowTapId === cardId && at - lastRowTapAt < 250) return
  lastRowTapId = cardId
  lastRowTapAt = at
  toggle(cardId)
}

function toggleAll(): void {
  if (submitting.value) return
  selected.value = allSelected.value ? [] : rows.value.map((row) => row.item.cardId)
}

async function reload(): Promise<void> {
  errorText.value = ''
  try {
    const rows: MyCardItem[] = []
    let cursor: string | undefined
    do {
      const page = await fetchMyCards({ size: 50, sortBy: 'rarity', cursor })
      rows.push(...page.list.filter(item => item.count > 1))
      cursor = page.hasMore ? page.nextCursor ?? undefined : undefined
    } while (cursor)
    candidates.value = rows
    loaded.value = true
    const { cardId } = readRouteQuery()
    if (cardId && candidates.value.some((item) => item.cardId === cardId)) {
      selected.value = [cardId]
    } else {
      selected.value = selected.value.filter((id) => candidates.value.some((item) => item.cardId === id))
    }
    await user.refreshWallet().catch(() => null)
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载可转化卡牌失败'
  }
}

function openConfirm(): void {
  if (submitting.value || selected.value.length === 0) return
  confirmVisible.value = true
}

function onConfirmAction(key: string): void {
  if (key === 'cancel') {
    confirmVisible.value = false
    return
  }
  if (key === 'confirm') {
    confirmVisible.value = false
    void submit()
  }
}

async function submit(): Promise<void> {
  if (submitting.value) return
  const targets = [...selectedRows.value]
  if (targets.length === 0) return

  submitting.value = true
  let diamondGain = 0
  let dustGain = 0
  receipt.value = ''
  let doneCount = 0
  try {
    for (const row of targets) {
      const result = await convertCards({
        cardId: row.item.cardId,
        count: row.maxConvertible,
        requestId: requestIdFor(row.item.cardId),
      })
      requestIds.delete(row.item.cardId)
      diamondGain += result.diamondGain
      dustGain += result.dustGain
      doneCount += 1
      if (user.wallet) {
        user.wallet.diamond = result.currency.diamond
        user.wallet.dust = result.currency.dust
      }
    }
    platform.toast.show(
      `转化成功 +${formatNumber(diamondGain)} 钻 / +${formatNumber(dustGain)} 星尘`,
      { tone: 'success' },
    )
    receipt.value = '已入账 · ' + formatNumber(dustGain) + ' 星尘 ／ ' + formatNumber(diamondGain) + ' 钻石'
    collection.reset()
    await reload()
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : '转化失败，请稍后重试'
    const prefix = doneCount > 0 ? `已成功 ${doneCount} 种，剩余失败：` : ''
    platform.toast.show(`${prefix}${message}`, { tone: 'error' })
    if (doneCount > 0) await reload()
  } finally {
    submitting.value = false
  }
}

function back(): void {
  platform.router.back()
}

function goGallery(): void {
  platform.router.switchTab('/pages/collection/index')
}

function onTab(id: string): void {
  if (id === 'collection') {
    goGallery()
    return
  }
  if (id === 'pool') platform.router.switchTab('/pages/pool/index')
  else if (id === 'bag') platform.router.switchTab('/pages/collection/bag')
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

bindRouteQueryReload(reload)
onMounted(() => {
  void reload()
})

defineExpose({ submit, openConfirm, onConfirmAction, toggle, reload })
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.convert__body {
  padding-bottom: calc(var(--layout-tabbar-h) + env(safe-area-inset-bottom, 0px) + var(--space-6));
}

.convert__wallet {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-2);
}

.convert__wallet-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.convert__wallet-label {
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.convert__wallet-value {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.convert__wallet-sep {
  width: var(--border-hairline);
  align-self: stretch;
  min-height: 28px;
  background: var(--line);
}

.convert__wallet-note {
  margin-left: auto;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

@include bp.down(sm) {
  .convert__wallet-note {
    flex: 1 1 100%;
    margin-left: 0;
  }
}

.convert__note {
  display: block;
  margin-bottom: var(--space-3);
  line-height: var(--lh-loose);
}

.convert__toolbar {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}

/* 触控端把"全选"提到 44px，桌面保持紧凑 */
@include bp.down(md) {
  .convert__toolbar :deep(.aichar-btn) {
    min-height: 44px;
  }
}

.convert__toolbar-text {
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.convert__toolbar-num {
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.convert__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-2);
}

/* 整行即热区（高度远超 44px），勾选框只是视觉标记 */
.convert__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  cursor: pointer;
  user-select: none;
  transition: border-color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .convert__row:hover {
    border-color: var(--line-2);
    transform: translateY(-1px);
  }
}

.convert__row.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.convert__check {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: var(--radius-xs);
  border: var(--border-hairline) solid var(--line-2);
  background: var(--bg-input);
}

.convert__row.is-selected .convert__check {
  border-color: var(--accent);
  background: var(--accent);
}

.convert__check-mark {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
}

.convert__meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  min-width: 0;
}

.convert__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.convert__card-name {
  font-weight: var(--fw-bold);
}

.convert__count {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

/* 每行的决策信息：收益用强调色 + 等宽数字 */
.convert__reward {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin-top: var(--space-0-5);
}

.convert__reward-label {
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.convert__reward-value {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.convert__reward-unit {
  font-size: var(--fx-2xs);
  color: var(--text-2);
}

.convert__reward-divider {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

/* ③ 结算条 */
.convert__footer {
  position: sticky;
  bottom: calc(var(--layout-tabbar-h) + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-sticky);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  margin-top: var(--space-4);
  background: var(--bg-card-solid);
  border-color: var(--line-2);
  box-shadow: var(--shadow);
}

.convert__preview {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.convert__preview-label {
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.convert__gains {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-5);
}

.convert__gain {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-1);
}

.convert__gain-value {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.convert__gain-unit {
  font-size: var(--fx-xs);
  color: var(--text-2);
}

.convert__preview-empty {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.convert__preview-after {
  font-size: var(--fx-2xs);
  color: var(--text-2);
}

@include bp.up(md) {
  .convert__list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
    align-items: stretch;
  }

  .convert__footer {
    bottom: var(--space-4);
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-4);
  }

  .convert__footer :deep(.aichar-btn.is-block) {
    width: auto;
    min-width: 220px;
  }
}
.convert__receipt {display:block;padding:14px 16px;border-left:2px solid var(--accent);background:var(--accent-soft);margin:12px 0;color:var(--text-1)}
</style>
