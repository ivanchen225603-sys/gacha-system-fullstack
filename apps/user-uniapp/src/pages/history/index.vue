<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="抽卡记录" :back="true" @back="back" />
    <aichar-pc-nav current="history" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <!-- 筛选条：稀有度 + 卡池。卡池选项来自"已加载记录里出现过的池"，不额外打 U02 -->
        <!-- 吸顶：滚动时保留筛选上下文；统计入口移到顶栏右侧，避免筛选条被按钮挤成三行 -->
        <view class="filter">
          <view class="filter__row">
            <view
              v-for="item in rarityFilters"
              :key="`r-${item.label}`"
              class="filter__tap"
              role="button"
              :aria-pressed="history.rarity === item.value ? 'true' : 'false'"
              @click.stop="history.setRarity(item.value)"
            >
              <aichar-chip
                :label="item.label"
                :active="history.rarity === item.value"
                @click="history.setRarity(item.value)"
              />
            </view>
            <!-- 统计入口放在吸顶条里：桌面端二级顶栏会被 PCNav 盖住，放顶栏滚动后就点不到了 -->
            <view class="filter__tap filter__tap--stats" role="button" aria-label="抽卡统计" @click.stop="openStats">
              <aichar-chip label="抽卡统计" @click="openStats" />
            </view>
          </view>

          <view v-if="history.poolOptions.length > 0" class="filter__scroll">
            <view class="filter__tap" role="button" @click.stop="history.setPool('')">
              <aichar-chip label="全部卡池" :active="history.poolId === ''" @click="history.setPool('')" />
            </view>
            <view
              v-for="pool in history.poolOptions"
              :key="pool.id"
              class="filter__tap"
              role="button"
              @click.stop="history.setPool(pool.id)"
            >
              <aichar-chip
                :label="pool.name"
                :active="history.poolId === pool.id"
                @click="history.setPool(pool.id)"
              />
            </view>
          </view>
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="history.errorText"
          :empty-text="emptyText"
          :empty-action-text="emptyActionText"
          @retry="onAsyncAction"
        >
          <view class="list">
            <RecordItem
              v-for="item in history.items"
              :key="item.recordId"
              :record="item"
              @open="openBatch"
              @inspect="openInspect"
            />
          </view>

          <!-- 加载更多的失败单独提示：已有数据不该被一次分页失败清空 -->
          <view v-if="history.status === 'error'" class="list__error">
            <text class="list__error-text">{{ history.errorText }}</text>
            <aichar-button type="ghost" size="sm" label="重试" @click="loadMore" />
          </view>

          <view class="list__foot">
            <aichar-button
              v-if="history.hasMore"
              type="ghost"
              size="lg"
              :block="true"
              :loading="history.status === 'loading-more'"
              :label="history.status === 'loading-more' ? '加载中…' : '加载更多记录'"
              @click="loadMore"
            />
            <text v-else class="list__end num">已加载全部 {{ history.items.length }} 条记录</text>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <!-- 单条记录核验：U10 的 seed / pitySnapshot 属审计字段，前端不展示，只展示可核验口径 -->
    <aichar-modal v-model:visible="inspectVisible" position="bottom">
      <view class="inspect">
        <view class="inspect__head">
          <text class="inspect__title">记录核验信息</text>
          <view class="inspect__close" role="button" aria-label="关闭" @tap.stop="inspectVisible = false" @click.stop="inspectVisible = false">
            <text class="inspect__close-text">关闭</text>
          </view>
        </view>

        <aichar-async-state
          :state="inspectState"
          :error="inspectError"
          empty-text="没有可展示的核验信息"
          @retry="reloadInspect"
        >
          <view class="inspect__rows">
            <view v-for="row in inspectRows" :key="row.label" class="inspect__row">
              <text class="inspect__label">{{ row.label }}</text>
              <text class="inspect__value" :class="{ 'is-mono': row.mono }">{{ row.value }}</text>
            </view>
          </view>
          <text class="inspect__note">
            抽卡结果由服务端按公示规则与算法版本生成；如需复核，请携带记录号与批次号联系客服。
          </text>
          <aichar-button type="primary" size="lg" :block="true" label="查看该批完整结果" @click="openInspectedBatch" />
        </aichar-async-state>
      </view>
    </aichar-modal>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 8 · 抽卡记录（02 §1.7 history/index，分包 history）
 *
 * 数据链：U09 → `useHistoryStore()`（列表 + 筛选 + 游标分页）；U10 → 单条核验浮层。
 *
 * 三条硬约束：
 *  1. **零字面量**：卡名、卡池名、稀有度文案、时间全部来自接口/store；
 *  2. **排序由服务端定**：store 里只做稳定倒序兜底，页面不重排；
 *  3. **空态要分两种**：「还没有抽过」给"去抽一发"，「筛选无结果」给"清除筛选" ——
 *     否则用户会把"筛没了"误判成"记录丢了"。
 *
 * 交互层：筛选条吸顶（滚动时仍可改筛选）；chip 视觉 30px、外层点击区 44px；
 * 统计入口放在顶栏右侧（桌面端二级页顶栏保留右动作，不依赖页面内按钮）。
 */
import { computed, onMounted, ref } from 'vue'
import { onReachBottom } from '@dcloudio/uni-app'

import { getPlatform } from '@aichar/platform'
import { rarityLabel } from '@aichar/shared/domain'
import { RARITY, type Rarity } from '@aichar/shared/types'
import { formatDateTime } from '@aichar/shared/format'
import RecordItem from '@/components/history/RecordItem.vue'
import { useTheme } from '@/composables/useTheme'
import { useHistoryStore } from '@/stores/history'
import { fetchDrawRecordDetail, type DrawRecordDetail, type DrawRecordItem } from '@/api'

const platform = getPlatform()
const history = useHistoryStore()
const { rootClass } = useTheme()

/** 稀有度筛选项：文案走 shared 的 `rarityLabel`，页面不写 'SSR' 字面量 */
const rarityFilters: Array<{ value: Rarity | null; label: string }> = [
  { value: null, label: '全部' },
  { value: RARITY.SSR, label: rarityLabel(RARITY.SSR) },
  { value: RARITY.SR, label: rarityLabel(RARITY.SR) },
  { value: RARITY.R, label: rarityLabel(RARITY.R) },
]

/**
 * AsyncState 四态：
 *  - 有数据就先给 ready（分页失败只影响"更多"，不该把已看到的列表藏起来）
 *  - 没数据看 status
 */
const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (history.items.length > 0) return 'ready'
  if (history.status === 'error') return 'error'
  if (history.status === 'ready') return 'empty'
  return 'loading'
})

const emptyText = computed<string>(() =>
  history.filtersActive ? '当前筛选条件下没有记录' : '还没有抽卡记录，去抽一次试试',
)
const emptyActionText = computed<string>(() => (history.filtersActive ? '清除筛选' : '去抽一发'))

// ---------------------------------------------------------------------------
// 单条核验浮层（U10）
// ---------------------------------------------------------------------------
const inspectVisible = ref<boolean>(false)
const inspectRecord = ref<DrawRecordItem | null>(null)
const inspectDetail = ref<DrawRecordDetail | null>(null)
const inspectState = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const inspectError = ref<string>('')

interface InspectRow {
  label: string
  value: string
  /** 记录号 / 批次号 / 版本号这类"要逐字比对"的字段用等宽字体 */
  mono?: boolean
}

const inspectRows = computed<InspectRow[]>(() => {
  const detail = inspectDetail.value
  if (!detail) return []
  return [
    { label: '记录号', value: detail.record.recordId, mono: true },
    { label: '批次号', value: detail.record.batchId, mono: true },
    { label: '该批第几次', value: `第 ${detail.record.seq} 抽` },
    { label: '抽卡序号', value: `第 ${detail.drawIndex} 抽` },
    { label: '卡池', value: detail.record.poolName },
    { label: '结果', value: `${detail.record.cardName} · ${rarityLabel(detail.record.rarity)}` },
    { label: '算法版本', value: detail.algorithmVersion, mono: true },
    { label: '卡池配置版本', value: `v${detail.poolVersion}`, mono: true },
    { label: '时间', value: formatDateTime(detail.record.createdAt), mono: true },
  ]
})

async function loadInspect(recordId: string): Promise<void> {
  inspectState.value = 'loading'
  inspectError.value = ''
  inspectDetail.value = null
  try {
    inspectDetail.value = await fetchDrawRecordDetail(recordId)
    inspectState.value = 'ready'
  } catch (err) {
    inspectError.value = err instanceof Error && err.message ? err.message : '加载记录详情失败'
    inspectState.value = 'error'
  }
}

function reloadInspect(): void {
  const record = inspectRecord.value
  if (record) void loadInspect(record.recordId)
}

function openInspect(record: DrawRecordItem): void {
  inspectRecord.value = record
  inspectVisible.value = true
  void loadInspect(record.recordId)
}

function openInspectedBatch(): void {
  const record = inspectRecord.value
  if (!record) return
  inspectVisible.value = false
  openBatch(record)
}

// ---------------------------------------------------------------------------
// 导航
// ---------------------------------------------------------------------------
function openBatch(record: DrawRecordItem): void {
  platform.router.to(`/pages/history/batch?batchId=${encodeURIComponent(record.batchId)}`)
}

function openStats(): void {
  platform.router.to('/pages/history/stats')
}

/** 按钮/触底共用；包一层是为了不让 DOM 事件对象漏进 store 的签名 */
function loadMore(): void {
  void history.loadMore()
}

function back(): void {
  platform.router.back()
}

function onAsyncAction(): void {
  if (history.status === 'error') {
    void history.loadFirst()
    return
  }
  if (history.filtersActive) {
    void history.clearFilters()
    return
  }
  platform.router.to('/pages/pool/index')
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

/** 触底加载更多（小程序/App/H5 的原生页面滚动都能触发；PC 端另有显式按钮兜底） */
onReachBottom(() => {
  if (history.hasMore) loadMore()
})

onMounted(() => {
  // 从批次页返回时 store 里已有数据，不重复请求
  if (!history.loadedOnce && history.status !== 'loading') void history.loadFirst()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

// ---------------------------------------------------------------------------
// 筛选条（吸顶）
//
// top 偏移：移动端顶栏 44px；桌面端由 PCNav（56px）承载导航。
// 这里不能写 top: 0 —— 顶栏是 sticky 且 z-index 更高，筛选项会滑到它后面。
// ---------------------------------------------------------------------------
.filter {
  position: sticky;
  top: var(--layout-nav-h);
  z-index: var(--z-sticky);
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  /* 通栏背景：负边距吃掉 page-body 的左右 padding，避免滚动时内容从两侧露出 */
  margin: calc(-1 * var(--space-4)) calc(-1 * var(--space-4)) var(--space-3);
  padding: var(--space-2) var(--space-4);
  background: var(--bg-nav);
  border-bottom: var(--border-hairline) solid var(--line);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

@include bp.up(sm) {
  .filter {
    margin-left: calc(-1 * var(--space-6));
    margin-right: calc(-1 * var(--space-6));
    padding-left: var(--space-6);
    padding-right: var(--space-6);
  }
}

@include bp.up(md) {
  .filter {
    top: var(--layout-pcnav-h);
    margin-left: 0;
    margin-right: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-lg);
  }
}

.filter__row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-1);
}

/* 卡池多时横向滚动一行，避免吸顶条被撑成三四行高 */
.filter__scroll {
  display: flex;
  flex-direction: row;
  gap: var(--space-1);
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.filter__scroll::-webkit-scrollbar {
  display: none;
}

/* chip 视觉 30px，点击热区 44px（设计规范：筛选 chip ≥44px） */
.filter__tap {
  display: inline-flex;
  align-items: center;
  flex: none;
  min-height: calc(var(--space-8) + var(--space-1)); // 44px
  cursor: pointer;
}

/* 统计入口推到行尾，与筛选语义分开 */
.filter__tap--stats {
  margin-left: auto;
}

// ---------------------------------------------------------------------------
// 列表
// ---------------------------------------------------------------------------
.list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.list__error {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
}

.list__error-text {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-xs);
  color: var(--danger);
}

.list__foot {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: var(--space-4);
}

.list__end {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

// ---------------------------------------------------------------------------
// 核验浮层
// ---------------------------------------------------------------------------
.inspect {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  padding-bottom: calc(var(--space-4) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  border-radius: var(--radius-lg);
  background: var(--bg-1);
}

.inspect__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.inspect__title {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.inspect__close {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--space-8) + var(--space-1)); // 44×44
  min-height: calc(var(--space-8) + var(--space-1));
  padding: 0 var(--space-2-5);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  cursor: pointer;
}

.inspect__close-text {
  font-size: var(--fx-xs);
  color: var(--text-2);
  white-space: nowrap;
}

.inspect__rows {
  display: flex;
  flex-direction: column;
}

.inspect__row {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.inspect__row:last-child {
  border-bottom: none;
}

.inspect__label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.inspect__value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  text-align: right;
  word-break: break-all;
}

.inspect__value.is-mono {
  font-family: var(--font-mono);
  font-size: var(--fx-xs);
}

.inspect__note {
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--text-3);
}

@media (hover: hover) {
  .inspect__close:hover {
    background: var(--bg-hover);
    border-color: var(--line-2);
  }
}
</style>
