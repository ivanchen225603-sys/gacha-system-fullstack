<template>
  <view class="page-root" :class="rootClass">
    <AlbumStage
      v-show="!showList"
      tabbed
      manageable
      :inventory="albumCards"
      :failure="albumFailure"
      :signed-in="user.isLoggedIn"
      @refresh="refreshAlbum"
      @manage="openManagement"
    >
      <aichar-nav-bar title="圣衣收藏册" :back="false" />
      <aichar-pc-nav current="collection" @change="onPCNav" />
    </AlbumStage>
    <aichar-pc-nav v-if="showList" current="collection" @change="onPCNav" />
    <view v-if="showList" class="page-body has-tabbar">
      <view class="gallery-links">
        <button class="gallery-back" @click="showList = false">‹ 返回角色图鉴</button>
      </view>
      <view class="page-content">
        <!-- ① 汇总：环形收集率（主）+ 已获得/总数 + 各稀有度分布 —— 全部来自 U12 的 summary -->
        <view class="gallery__summary surface">
          <view class="gallery__summary-head">
            <view
              class="gallery__ring"
              :style="ringStyle"
              role="img"
              :aria-label="`收集率 ${collection.collectRate}%`"
            >
              <view class="gallery__ring-inner">
                <text class="num gallery__ring-num">{{ collection.collectRate }}<text class="gallery__ring-unit">%</text></text>
                <text class="gallery__ring-label">收集率</text>
              </view>
            </view>

            <view class="gallery__summary-main">
              <text class="gallery__summary-title">图鉴收集</text>
              <view class="gallery__summary-count">
                <text class="num gallery__summary-value">{{ collection.ownedCount }}</text>
                <text class="num gallery__summary-total">/ {{ collection.totalCount }} 张</text>
              </view>
              <text class="gallery__summary-note">
                {{ missingCount > 0 ? `还差 ${missingCount} 张点亮全部图鉴` : '全部图鉴已点亮' }}
              </text>
            </view>

            <view class="gallery__summary-side">
              <view class="gallery__summary-rare">
                <view v-for="row in collection.rarityDistribution" :key="row.rarity" class="gallery__rare">
                  <aichar-rarity-badge :rarity="asRarity(row.rarity)" variant="label" />
                  <text class="num gallery__rare-count">{{ row.count }}</text>
                </view>
              </view>
              <text
                v-if="collection.newCount > 0"
                class="gallery__clear-new"
                :class="{ 'is-busy': markingRead }"
                role="button"
                @click="onMarkAllRead"
              >{{ markingRead ? '正在清除…' : `清除 ${collection.newCount} 张新卡红点` }}</text>
            </view>
          </view>

          <!-- 稀有度构成条：已收集部分按稀有度分色，灰色部分 = 还没点亮的卡 -->
          <view class="gallery__dist" aria-hidden="true">
            <view
              v-for="row in collection.rarityDistribution"
              :key="`dist-${row.rarity}`"
              class="gallery__dist-seg"
              :class="`is-r${row.rarity}`"
              :style="{ width: `${distWidth(row.count)}%` }"
            />
            <view class="gallery__dist-rest" :style="{ width: `${distWidth(missingCount)}%` }" />
          </view>
        </view>

        <!-- ② 筛选：稀有度 / 仅看新获得 + 系列与排序（每项都直接触发服务端重查） -->
        <view class="gallery__filters surface">
          <view class="gallery__toolbar">
            <scroll-view class="gallery__rarity" scroll-x :show-scrollbar="false" enable-flex>
              <view class="gallery__rarity-inner">
                <aichar-chip label="全部" :active="collection.filters.rarity === null" @click="setRarity(null)" />
                <aichar-chip
                  v-for="row in collection.rarityDistribution"
                  :key="`r-${row.rarity}`"
                  :label="rarityLabel(asRarity(row.rarity))"
                  :active="collection.filters.rarity === row.rarity"
                  @click="setRarity(row.rarity)"
                />
                <aichar-chip
                  label="仅看新获得"
                  :active="collection.filters.onlyNew"
                  @click="setOnlyNew(!collection.filters.onlyNew)"
                />
              </view>
            </scroll-view>
          </view>

          <view class="gallery__picks">
            <picker mode="selector" :range="sortLabels" :value="sortIndex" @change="onSortChange">
              <view class="gallery__pick">
                <text class="gallery__pick-label">{{ sortLabels[sortIndex] }}</text>
                <text class="gallery__pick-caret">▾</text>
              </view>
            </picker>
            <picker
              v-if="seriesLabels.length > 1"
              mode="selector"
              :range="seriesLabels"
              :value="seriesIndex"
              @change="onSeriesChange"
            >
              <view class="gallery__pick">
                <text class="gallery__pick-label">{{ seriesLabels[seriesIndex] }}</text>
                <text class="gallery__pick-caret">▾</text>
              </view>
            </picker>
            <view class="gallery__pick gallery__pick--convert" role="button" @click="goConvert">
              <text class="gallery__pick-label accent">重复卡转化 ›</text>
            </view>
          </view>
        </view>

        <!-- ③ 卡牌网格：已获得按筛选结果，未获得补剪影格 -->
        <aichar-async-state
          :state="asyncState"
          :error="collection.errorText"
          empty-text="当前筛选下还没有卡牌"
          empty-action-text="刷新"
          @retry="reload"
        >
          <view class="gallery__grid" :style="galleryStyle">
            <aichar-card-face
              v-for="item in collection.list"
              :key="item.cardId"
              :card="toFace(item)"
              :count="item.count"
              :new-flag="item.isNew"
              size="md"
              @click="openDetail"
            />
            <aichar-card-face
              v-for="silhouette in silhouettes"
              :key="silhouette.cardId"
              :card="silhouette"
              :owned="false"
              :show-meta="true"
              size="md"
            />
          </view>

          <view v-if="collection.hasMore" class="gallery__more">
            <aichar-button type="ghost" :loading="collection.loadingMore" @click="loadMore">加载更多</aichar-button>
          </view>
          <text v-else-if="silhouettes.length > 0" class="gallery__hint t-xs">
            还有 {{ silhouettes.length }} 张未获得，去卡池抽卡点亮图鉴
          </text>
          <text v-if="collection.loadMoreError" class="t-xs danger gallery__more-error">
            {{ collection.loadMoreError }}，可再点一次「加载更多」
          </text>
        </aichar-async-state>
      </view>
    </view>

    <aichar-tab-bar current="collection" @change="onTab" />
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 11 · 图鉴（02 §1.7 collection/index，tabBar 第 2 项；02 §5.2 矩阵：U12 + U15）
 */
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import {
  type CardFaceData,
} from '@aichar/ui'
import { getPlatform } from '@aichar/platform'
import { rarityLabel } from '@aichar/shared/domain'
import type { Rarity } from '@aichar/shared/types'
import type { MyCardItem } from '@/api'
import AlbumStage from '@/components/AlbumStage.vue'
import { useAlbumInventory } from '@/composables/useAlbumInventory'
import { currentPage, goToLogin } from '@/composables/sessionRecovery'
import { useUserStore } from '@/stores/user'
import { useGridLayout } from '@/composables/useGridLayout'
import { useTheme } from '@/composables/useTheme'
import { useCollectionStore, type CollectionSort } from '@/stores/collection'

const SILHOUETTE_LIMIT = 60

const platform = getPlatform()
const collection = useCollectionStore()
const { rootClass } = useTheme()
const user = useUserStore()
const { cards: albumCards, failure: albumFailure, refresh: refreshAlbum } = useAlbumInventory()
const showList = ref(false)
const { galleryStyle } = useGridLayout()

const markingRead = ref<boolean>(false)

const hasFilters = computed<boolean>(
  () => collection.filters.rarity !== null || collection.filters.series !== '' || collection.filters.onlyNew,
)

/** 还差多少张：只用于文案，不参与业务判断 */
const missingCount = computed<number>(() => Math.max(0, collection.totalCount - collection.ownedCount))

/**
 * 环形进度：把百分比写进 CSS 变量，由 `conic-gradient` 画弧。
 * 不写死色值（用 --accent / --bg-input），7 套主题自动跟着换；
 * 小程序若不支持 conic-gradient，会整条声明失效 → 退化成灰底圆环 + 中心百分比，仍然可读。
 */
const ringStyle = computed<Record<string, string>>(() => ({
  '--ring-value': `${Math.min(100, Math.max(0, collection.collectRate))}%`,
}))

/** 构成条单段宽度：按"张数 / 总张数"换算，0 张的稀有度自动消失 */
function distWidth(count: number): number {
  if (collection.totalCount <= 0) return 0
  return (count / collection.totalCount) * 100
}

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (collection.errorText) return 'error'
  if (!collection.loaded) return 'loading'
  if (collection.list.length > 0) return 'ready'
  return collection.totalCount > collection.ownedCount ? 'ready' : 'empty'
})

const silhouettes = computed<CardFaceData[]>(() => {
  if (hasFilters.value || collection.hasMore) return []
  const missing = Math.max(0, collection.totalCount - collection.ownedCount)
  const capped = Math.min(missing, SILHOUETTE_LIMIT)
  return Array.from({ length: capped }, (_, index) => ({
    cardId: `silhouette-${index}`,
    name: '',
    title: '',
    rarity: 3 as Rarity,
    style: 'silver' as const,
    color: '',
  }))
})

function toFace(item: MyCardItem): CardFaceData {
  return {
    cardId: item.cardId,
    name: item.name,
    title: item.title,
    rarity: item.rarity,
    style: item.style,
    color: item.color,
    image: item.thumbUrl || item.imageUrl || '',
  }
}

function asRarity(value: number): Rarity {
  if (value === 5) return 5
  if (value === 4) return 4
  if (value === 2) return 2
  return 3
}

const sortOptions: Array<{ value: CollectionSort; label: string }> = [
  { value: 'obtainedAt', label: '按获得时间' },
  { value: 'rarity', label: '按稀有度' },
]

const sortLabels = computed<string[]>(() => sortOptions.map((option) => option.label))

const sortIndex = computed<number>(() => {
  const index = sortOptions.findIndex((option) => option.value === collection.filters.sortBy)
  return index >= 0 ? index : 0
})

const seriesLabels = computed<string[]>(() => ['全部系列', ...collection.seriesOptions])

const seriesIndex = computed<number>(() => {
  if (!collection.filters.series) return 0
  const index = seriesLabels.value.indexOf(collection.filters.series)
  return index >= 0 ? index : 0
})

function onSortChange(event: { detail: { value: string } }): void {
  const option = sortOptions[Number(event.detail.value)]
  if (option) void setSort(option.value)
}

function onSeriesChange(event: { detail: { value: string } }): void {
  const label = seriesLabels.value[Number(event.detail.value)]
  void setSeries(label && label !== '全部系列' ? label : '')
}

async function reload(): Promise<void> {
  await collection.load()
}

async function loadMore(): Promise<void> {
  await collection.loadMore()
}

async function setRarity(value: number | null): Promise<void> {
  if (collection.filters.rarity === value) return
  await collection.applyFilters({ rarity: value })
}

async function setSeries(value: string): Promise<void> {
  if (collection.filters.series === value) return
  await collection.applyFilters({ series: value })
}

async function setOnlyNew(value: boolean): Promise<void> {
  await collection.applyFilters({ onlyNew: value })
}

async function setSort(value: CollectionSort): Promise<void> {
  if (collection.filters.sortBy === value) return
  await collection.applyFilters({ sortBy: value })
}

async function onMarkAllRead(): Promise<void> {
  if (markingRead.value) return
  markingRead.value = true
  try {
    const cleared = await collection.markAllRead()
    platform.toast.show(`已清除 ${cleared} 张新卡红点`, { tone: 'success' })
  } catch (err) {
    platform.toast.show(err instanceof Error && err.message ? err.message : '清除失败', { tone: 'error' })
  } finally {
    markingRead.value = false
  }
}

function openDetail(cardId: string): void {
  platform.router.to(`/pages/collection/detail?cardId=${encodeURIComponent(cardId)}`)
}

function goConvert(): void {
  platform.router.to('/pages/collection/convert')
}

function onTab(id: string): void {
  if (id === 'collection') return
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

function openManagement(): void {
  showList.value = true
  if (!collection.loaded && !collection.loading) void reload()
}

onShow(() => {
  if (!user.isLoggedIn) {
    goToLogin(currentPage())
    return
  }
  if (showList.value && !collection.loaded && !collection.loading) void reload()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.gallery-links { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.gallery-back { margin: 0 0 var(--space-3); width: fit-content; background: var(--bg-2); color: var(--accent); font-size: var(--fx-sm); }
.gallery__summary {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  margin-bottom: var(--space-3);
  background: var(--grad-banner);
  border-color: var(--line-2);
}

.gallery__summary-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}

/* 环形进度：外圈 conic-gradient + 内圈实心，形成 donut */
.gallery__ring {
  position: relative;
  flex: none;
  width: 84px;
  height: 84px;
  border-radius: 50%;
  background: var(--bg-input);
  background-image: conic-gradient(var(--accent) var(--ring-value, 0%), var(--bg-input) 0);
  box-shadow: inset 0 0 0 var(--border-hairline) var(--line);
}

.gallery__ring-inner {
  position: absolute;
  top: 6px;
  right: 6px;
  bottom: 6px;
  left: 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border-radius: 50%;
  background: var(--bg-card-solid);
}

.gallery__ring-num {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: 1;
  color: var(--accent);
}

.gallery__ring-unit {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.gallery__ring-label {
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.gallery__summary-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.gallery__summary-title {
  font-size: var(--fx-2xs);
  letter-spacing: 0.08em;
  color: var(--text-3);
}

.gallery__summary-count {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-1);
  min-width: 0;
}

.gallery__summary-value {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.gallery__summary-total {
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-3);
}

.gallery__summary-note {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}

.gallery__summary-side {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--space-2);
  flex: 1 1 100%;
  width: 100%;
  padding-top: var(--space-2);
  border-top: var(--border-hairline) solid var(--line);
}

@include bp.up(md) {
  .gallery__summary-side {
    flex: none;
    width: auto;
    align-items: flex-end;
    margin-left: auto;
    padding-top: 0;
    border-top: none;
  }
}

/* 稀有度构成条：撑满整行宽度，把"已收集 / 未收集"的比例画出来 */
.gallery__dist {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 6px;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.gallery__dist-seg {
  height: 100%;
  flex: none;
}

.gallery__dist-seg.is-r5 {
  background: var(--rarity-5);
}

.gallery__dist-seg.is-r4 {
  background: var(--rarity-4);
}

.gallery__dist-seg.is-r3 {
  background: var(--rarity-3);
}

.gallery__dist-seg.is-r2 {
  background: var(--rarity-2);
}

.gallery__dist-rest {
  height: 100%;
  flex: none;
  background: transparent;
}

.gallery__summary-rare {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-1-5);
}

.gallery__rare {
  display: flex;
  align-items: center;
  gap: var(--space-1-5);
  padding: 2px var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.gallery__rare-count {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

/* 清除新卡红点：原本是 24px 高的文字，移动端点不准 → 提成 44px 触控胶囊 */
.gallery__clear-new {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  min-height: 32px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .gallery__clear-new:hover {
    background: var(--bg-hover);
    border-color: var(--accent);
  }
}

.gallery__clear-new.is-busy {
  opacity: 0.6;
}

.gallery__filters {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  margin-bottom: var(--space-4);
}

.gallery__toolbar {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.gallery__rarity {
  flex: 1;
  min-width: 0;
  width: 0;
  white-space: nowrap;
}

/* 触屏端 chip 一行放不下：右缘做淡出，明确"还能继续滑"而不是被裁掉 */
@include bp.down(md) {
  .gallery__rarity {
    -webkit-mask-image: linear-gradient(90deg, var(--text-1) 88%, transparent 100%);
    mask-image: linear-gradient(90deg, var(--text-1) 88%, transparent 100%);
  }
}

.gallery__rarity-inner {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding-bottom: 2px;
}

/* 筛选 chip：可点元素一律 44px 热区（移动/平板/小程序），桌面收到 34px 保持信息密度 */
.gallery__filters :deep(.aichar-chip),
.gallery__clear-new,
.gallery__pick {
  min-height: 44px;
}

@include bp.up(md) {
  .gallery__filters :deep(.aichar-chip),
  .gallery__clear-new,
  .gallery__pick {
    min-height: 34px;
  }
}

.gallery__toggle {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 var(--space-3);
  box-sizing: border-box;
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  cursor: pointer;
}

.gallery__toggle.is-on {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.gallery__toggle-text {
  font-size: var(--fx-xs);
  color: var(--text-2);
  white-space: nowrap;
}

.gallery__toggle.is-on .gallery__toggle-text {
  color: var(--accent);
  font-weight: var(--fw-bold);
}

.gallery__picks {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.gallery__pick {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1);
  padding: 0 var(--space-3);
  box-sizing: border-box;
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  cursor: pointer;
}

.gallery__pick--convert {
  margin-left: auto;
  border-color: var(--line-2);
  background: var(--accent-soft);
}

.gallery__pick-label {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--text-2);
  white-space: nowrap;
}

.gallery__pick-caret {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.gallery__grid {
  align-items: stretch;
  row-gap: var(--space-3);
}

/**
 * 未获得卡：只保留剪影（虚线框 + 压低透明度），去掉压在图徽正中的「未收录」文字。
 * 理由：那句话正好盖住卡面唯一的视觉焦点（圣徽），远看像一块污渍；
 * 而"未获得"三字本来就在卡面下方，信息没有丢失。
 */
.gallery__grid :deep(.aichar-face__lock-pill) {
  display: none;
}

/**
 * NEW / UP 角标统一：同一位置、同一尺寸、同一描边语言（soft 底 + 主色描边），
 * 只靠色相区分"新获得"与"概率提升"。原来的 NEW 是实心红块 + 大圆角，
 * 和 UP 的细描边完全不是一套东西，并排时像两种组件。
 *
 * 位置补偿：NEW 画在卡面 stage 内（已含 CardFace 的 8px/4px 内边距），
 * UP 定位在整卡左上角，所以 UP 要补上同样的内边距，两者才会落在同一条基线上。
 */
.gallery__grid :deep(.aichar-art__new),
.gallery__grid :deep(.aichar-face__up) {
  z-index: 4;
  padding: 1px var(--space-1-5);
  border-radius: var(--radius-xs);
  border: var(--border-hairline) solid;
  box-shadow: none;
  letter-spacing: 0.06em;
}

.gallery__grid :deep(.aichar-art__new) {
  top: var(--space-1);
  left: var(--space-1);
  border-color: var(--danger);
  background: var(--danger-soft);
}

.gallery__grid :deep(.aichar-face__up) {
  top: calc(var(--space-2) + var(--space-1));
  left: calc(var(--space-1) + var(--space-1));
  border-color: var(--rarity-5);
  background: var(--rarity-5-soft);
}

.gallery__grid :deep(.aichar-art__new-text) {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--danger);
}

.gallery__grid :deep(.aichar-face__up-text) {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--rarity-5);
}

.gallery__more {
  display: flex;
  justify-content: center;
  padding: var(--space-4) 0;
}

.gallery__hint {
  display: block;
  padding: var(--space-3) 0;
  text-align: center;
}

.gallery__more-error {
  display: block;
  padding-bottom: var(--space-3);
  text-align: center;
}
</style>
