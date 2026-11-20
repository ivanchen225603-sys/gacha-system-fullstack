<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="抽卡统计" :back="true" right-slot="记录" @back="back" @right="openHistory" />
    <aichar-pc-nav current="history" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="state"
          :error="errorText"
          empty-text="还没有抽卡记录，抽一次就会有统计"
          empty-action-text="去抽一发"
          @retry="onAsyncAction"
        >
          <view v-if="stats" class="stats">
            <!-- ① 总览：全部来自 U11，页面不做汇总计算 -->
            <aichar-section-title title="总览" :sub="`累计 ${formatNumber(stats.totalDraws)} 抽`" />
            <view class="stats__summary">
              <view class="stats__metrics">
                <view class="stats__metric">
                  <text class="stats__metric-value num">{{ ssrRateText }}</text>
                  <text class="stats__metric-label">SSR 出货率</text>
                </view>
                <view class="stats__metric">
                  <text class="stats__metric-value num">{{ avgPityText }}</text>
                  <text class="stats__metric-label">平均出金垫抽</text>
                </view>
              </view>

              <view class="stats__rarity">
                <view v-for="cell in rarityCells" :key="cell.key" class="stats__rarity-cell">
                  <text class="stats__rarity-value num" :style="{ color: cell.colorVar }">
                    {{ formatNumber(cell.count) }}
                  </text>
                  <text class="stats__rarity-label">{{ cell.label }}</text>
                </view>
              </view>

              <view class="stats__cost">
                <text class="stats__cost-label">累计消耗</text>
                <text class="stats__cost-value num">{{ costText }}</text>
              </view>
            </view>

            <!-- ② 实际产出 vs 公示概率：**必须并排**，只给一个数用户无法判断 -->
            <aichar-section-title
              title="实际产出与公示概率"
              :sub="benchmarkText"
              more="看公示"
              @more="openOdds"
            />
            <template v-if="rarityRows.length > 0">
              <view class="stats__legend">
                <view class="stats__legend-item">
                  <view class="stats__legend-swatch stats__legend-swatch--solid" aria-hidden="true" />
                  <text class="stats__legend-text">我的实际产出</text>
                </view>
                <view class="stats__legend-item">
                  <view class="stats__legend-swatch stats__legend-swatch--ghost" aria-hidden="true" />
                  <text class="stats__legend-text">公示综合概率（含保底）</text>
                </view>
                <text class="stats__legend-text">偏差单位 pp＝百分点</text>
              </view>
              <view class="stats__compare">
                <RateCompareRow
                  v-for="row in rarityRows"
                  :key="row.rarity"
                  :label="row.label"
                  :rarity="row.rarity"
                  :count="row.count"
                  :total="stats.totalDraws"
                  :published="row.published"
                />
              </view>
            </template>
            <text v-else class="stats__hint">
              当前没有可对比的公示数据（公示接口未返回稀有度概率），实际产出见上方总览。
            </text>

            <!-- ③ 保底进度 + 保底阶梯：数值全部来自 U03 的 pityProgress / U11 的平均垫抽 -->
            <template v-if="pity">
              <aichar-section-title title="保底进度" :sub="`保底组 ${pity.pityGroup}`" />
              <aichar-pity-bar :pity="pity" :pool-name="benchmarkName" />

              <aichar-section-title title="保底分布" :sub="`0 – ${pity.hardAt} 抽的规则区间`" />
              <view class="stats__ladder-card">
                <view class="stats__ladder">
                  <!-- 软保底起点标注放在轨道上方：窄屏下与右侧"90 必出"放在同一行会撞字 -->
                  <view class="stats__ladder-top">
                    <text class="stats__ladder-top-text num" :style="ladderSoftLabelStyle">
                      {{ pity.softStartAt }} 抽起软保底
                    </text>
                  </view>
                  <view class="stats__ladder-rail">
                    <view class="stats__ladder-zone stats__ladder-zone--base" :style="{ width: ladderBaseWidth }">
                      <text class="stats__ladder-zone-label">基础区</text>
                    </view>
                    <view class="stats__ladder-zone stats__ladder-zone--soft" :style="{ width: ladderSoftWidth }">
                      <text class="stats__ladder-zone-label stats__ladder-zone-label--soft">软保底</text>
                    </view>
                    <view class="stats__ladder-tick" :style="{ left: ladderBaseWidth }" aria-hidden="true" />
                    <view class="stats__ladder-wall" aria-hidden="true" />
                    <view
                      v-if="ladderAvgLeft"
                      class="stats__ladder-marker stats__ladder-marker--avg"
                      :style="{ left: ladderAvgLeft }"
                      aria-hidden="true"
                    />
                    <view class="stats__ladder-marker stats__ladder-marker--now" :style="{ left: ladderNowLeft }" aria-hidden="true" />
                  </view>
                  <view class="stats__ladder-axis">
                    <text class="stats__ladder-axis-text num">0</text>
                    <text class="stats__ladder-axis-text stats__ladder-axis-text--hard num">{{ pity.hardAt }} 抽必出</text>
                  </view>
                </view>

                <view class="stats__ladder-legend">
                  <view class="stats__ladder-key">
                    <view class="stats__ladder-key-dot" aria-hidden="true" />
                    <text class="stats__ladder-key-text num">{{ nowKeyText }}</text>
                  </view>
                  <view v-if="stats.avgPityForSsr > 0" class="stats__ladder-key">
                    <view class="stats__ladder-key-dot stats__ladder-key-dot--avg" aria-hidden="true" />
                    <text class="stats__ladder-key-text num">{{ avgKeyText }}</text>
                  </view>
                </view>

                <text class="stats__ladder-note">
                  阶梯高度 = 规则区间（基础区 / 软保底提升区 / 硬保底），横轴按抽数刻度。
                  间隔保底：每 {{ pity.srInterval }} 抽必出 {{ rarityLabel(pity.srIntervalMinRarity) }} 及以上。
                </text>
              </view>
            </template>

            <!-- ④ 收集率与分卡池分布 -->
            <aichar-section-title
              title="图鉴收集率"
              :sub="`${stats.collectRate.owned} / ${stats.collectRate.total}`"
            />
            <view class="stats__collect">
              <view class="stats__collect-head">
                <text class="stats__collect-label">已收集</text>
                <text class="stats__collect-value num">{{ formatRate(stats.collectRate.percent) }}</text>
              </view>
              <view class="stats__bar">
                <view class="stats__bar-fill" :style="{ width: collectWidth }" />
              </view>
            </view>

            <aichar-section-title title="按卡池分布" :sub="`${stats.byPool.length} 个卡池`" />
            <view class="stats__pools">
              <view
                v-for="row in poolRows"
                :key="row.poolId"
                class="stats__pool"
                role="button"
                @tap.stop="openPool(row.poolId)"
              >
                <view class="stats__pool-top">
                  <text class="stats__pool-name">{{ row.poolName }}</text>
                  <text class="stats__pool-meta num">
                    {{ formatNumber(row.draws) }} 抽 · SSR {{ formatNumber(row.ssr) }}
                  </text>
                </view>
                <view class="stats__pool-track">
                  <view class="stats__pool-fill" :style="{ width: row.width }" />
                </view>
              </view>
            </view>

            <view class="stats__actions">
              <aichar-button type="ghost" size="lg" :block="true" label="查看抽卡记录" @click="openHistory" />
              <aichar-button type="ghost" size="lg" :block="true" label="查看概率公示" @click="openOdds" />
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
 * 页 10 · 抽卡统计（02 §1.7 history/stats）
 *
 * 数据链：
 *  - U11 `fetchDrawStats()`      → 总抽数 / 各稀有度产出 / 消耗 / 收集率 / 分卡池分布
 *  - U02 `fetchPools()`          → 把 `byPool[].poolId` 换成可跳转的 `code`
 *  - U05 `fetchPoolRates(code)`  → **公示口径**（与概率公示页同一接口、同一规则版本）
 *  - U03 `fetchPoolDetail(code)` → 距硬保底的进度（`pityProgress`，服务端算好）
 *
 * 为什么公示值要单独取一个卡池：U11 是**账号级**汇总，而公示概率是**卡池级**配置，
 * 两者口径不同，不能拿一个池的概率去解释全部池的产出。这里取"抽数最多的卡池"作为
 * 对照基准，并在副标题里写清楚对照的是哪个池 —— 不写清楚就是误导。
 *
 * 这一页的技术卖点是「实测出货率 vs 公示率」：用**两条横向条形**并排（见 RateCompareRow），
 * 差异不用用户自己算。保底部分用**阶梯图**表达规则区间 + 当前垫抽位置：
 * U11 只给平均出金垫抽、U03 只给当前垫抽，没有逐次垫抽直方图，
 * 所以这里不编造分布，只把"规则阶梯 + 我在哪"画清楚（需要真直方图要在契约里加字段）。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { rarityColorVar, rarityLabel } from '@aichar/shared/domain'
import { formatCurrency, formatNumber, formatRate } from '@aichar/shared/format'
import { RARITY, type Rarity } from '@aichar/shared/types'
import type { DrawStats, PoolDetail, PoolRates, PoolSummary } from '@/api'
import { fetchDrawStats, fetchPoolDetail, fetchPoolRates, fetchPools } from '@/api'
import RateCompareRow from '@/components/history/RateCompareRow.vue'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

const stats = ref<DrawStats | null>(null)
const rates = ref<PoolRates | null>(null)
const detail = ref<PoolDetail | null>(null)
const poolList = ref<PoolSummary[]>([])
const benchmarkName = ref<string>('')
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const errorText = ref<string>('')

const pity = computed(() => detail.value?.pityProgress ?? null)

const ssrRateText = computed<string>(() => (stats.value ? formatRate(stats.value.ssrRate) : '—'))

const avgPityText = computed<string>(() => {
  const value = stats.value?.avgPityForSsr ?? 0
  return value > 0 ? `${value.toFixed(1)} 抽` : '—'
})

const costText = computed<string>(() => {
  const current = stats.value
  if (!current) return '—'
  if (current.totalDiamondCost <= 0 && current.totalTicketCost <= 0) return '—'
  return `${formatCurrency(current.totalDiamondCost, 'diamond')} / ${formatCurrency(current.totalTicketCost, 'ticket')}`
})

const benchmarkText = computed<string>(() =>
  benchmarkName.value ? `对照卡池：${benchmarkName.value}` : '对照卡池：全量公示口径',
)

const collectWidth = computed<string>(() => {
  const percent = stats.value?.collectRate.percent ?? 0
  return `${Math.min(100, Math.max(0, percent * 100)).toFixed(2)}%`
})

/** 四档稀有度计数（SSR / SR / R / N 都要展示，N 的数量同样是统计信息） */
const rarityCells = computed(() => {
  const current = stats.value
  const byRarity = current?.byRarity
  return [
    { key: 'r5', label: 'SSR 数量', count: current?.ssrCount ?? byRarity?.r5 ?? 0, colorVar: rarityColorVar(RARITY.SSR) },
    { key: 'r4', label: 'SR 数量', count: current?.srCount ?? byRarity?.r4 ?? 0, colorVar: rarityColorVar(RARITY.SR) },
    { key: 'r3', label: 'R 数量', count: current?.rCount ?? byRarity?.r3 ?? 0, colorVar: rarityColorVar(RARITY.R) },
    { key: 'r2', label: 'N 数量', count: byRarity?.r2 ?? 0, colorVar: rarityColorVar(RARITY.N) },
  ]
})

interface CompareRow {
  rarity: Rarity
  label: string
  count: number
  published: number
}

/**
 * 对比行：稀有度与公示概率来自 U05，产出次数来自 U11。
 * 只做"哪一档对哪一档"的配对，不改变任何一侧的数值。
 */
const rarityRows = computed<CompareRow[]>(() => {
  const current = stats.value
  const rateData = rates.value
  if (!current || !rateData) return []
  const counts: Record<number, number> = {
    2: current.byRarity.r2,
    3: current.byRarity.r3,
    4: current.byRarity.r4,
    5: current.byRarity.r5,
  }
  return rateData.rarityRates.map((row) => ({
    rarity: row.rarity,
    label: row.label,
    count: counts[row.rarity] ?? 0,
    published: row.comprehensiveRate,
  }))
})

// ---------------------------------------------------------------------------
// 保底阶梯：规则区间按抽数刻度铺开，标记"当前垫抽"与"历史平均出金垫抽"
// ---------------------------------------------------------------------------
/** 标记位置限幅：贴边时不要把标记顶出轨道 */
function clampPct(value: number): number {
  return Math.min(98, Math.max(2, value))
}

const ladderBaseWidth = computed<string>(() => {
  const current = pity.value
  if (!current || current.hardAt <= 0) return '0%'
  return `${clampPct((current.softStartAt / current.hardAt) * 100)}%`
})

const ladderSoftWidth = computed<string>(() => {
  const current = pity.value
  if (!current || current.hardAt <= 0) return '0%'
  const percent = ((current.hardAt - current.softStartAt) / current.hardAt) * 100
  return `${Math.max(0, Math.min(100, percent))}%`
})

/** 软保底标注：越过 58% 之后改为右对齐，避免窄屏上文字被推出轨道外 */
const ladderSoftLabelStyle = computed<Record<string, string>>(() => {
  const current = pity.value
  if (!current || current.hardAt <= 0) return { left: '0%' }
  const percent = Math.min(100, Math.max(0, (current.softStartAt / current.hardAt) * 100))
  return {
    left: `${percent}%`,
    transform: percent > 58 ? 'translateX(-100%)' : 'translateX(-50%)',
  }
})

const ladderNowLeft = computed<string>(() => {
  const current = pity.value
  if (!current || current.hardAt <= 0) return '0%'
  return `${clampPct((current.sinceLastSsr / current.hardAt) * 100)}%`
})

const ladderAvgLeft = computed<string>(() => {
  const current = pity.value
  const average = stats.value?.avgPityForSsr ?? 0
  if (!current || current.hardAt <= 0 || average <= 0) return ''
  return `${clampPct((average / current.hardAt) * 100)}%`
})

const nowKeyText = computed<string>(() => {
  const current = pity.value
  return current ? `当前垫 ${current.sinceLastSsr} 抽` : ''
})

const avgKeyText = computed<string>(() => `历史平均出金 ${avgPityText.value}`)

/** 分卡池分布：条长按"抽数最多的池"归一，只为看清各池占比 */
const poolRows = computed(() => {
  const rows = stats.value?.byPool ?? []
  const max = Math.max(1, ...rows.map((row) => row.draws))
  return rows.map((row) => ({
    ...row,
    width: `${Math.min(100, Math.max(0, (row.draws / max) * 100)).toFixed(1)}%`,
  }))
})

async function load(): Promise<void> {
  errorText.value = ''
  state.value = 'loading'
  try {
    const nextStats = await fetchDrawStats()
    stats.value = nextStats

    const pools = await fetchPools()
    poolList.value = [...pools.on, ...pools.upcoming, ...pools.ended, ...pools.closed]

    // 对照卡池：抽数最多的那张；没有记录时退化为第一个在售池，再退化为任意池
    const top = [...nextStats.byPool].sort((a, b) => b.draws - a.draws)[0]
    const chosen =
      (top ? poolList.value.find((item) => item.id === top.poolId) : undefined) ??
      pools.on[0] ??
      poolList.value[0]

    if (chosen) {
      benchmarkName.value = chosen.name
      const [rateData, detailData] = await Promise.all([
        fetchPoolRates(chosen.code),
        fetchPoolDetail(chosen.code),
      ])
      rates.value = rateData
      detail.value = detailData
    } else {
      rates.value = null
      detail.value = null
      benchmarkName.value = ''
    }

    state.value = nextStats.totalDraws > 0 ? 'ready' : 'empty'
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载抽卡统计失败'
    state.value = 'error'
  }
}

/** AsyncState 的 action 同时承担"错误重试"与"空态下一步" */
function onAsyncAction(): void {
  if (state.value === 'empty') {
    platform.router.to('/pages/pool/index')
    return
  }
  void load()
}

function openPool(poolId: string): void {
  const found = poolList.value.find((item) => item.id === poolId)
  if (!found) {
    // 不静默失败：卡池可能已归档，给出明确反馈而不是点了没反应
    platform.toast.show('该卡池已不可访问', { tone: 'info' })
    return
  }
  platform.router.to(`/pages/pool/detail?code=${encodeURIComponent(found.code)}`)
}

function openOdds(): void {
  const code = detail.value?.pool.code ?? ''
  platform.router.to(code ? `/pages/compliance/odds?code=${encodeURIComponent(code)}` : '/pages/compliance/odds')
}

function openHistory(): void {
  platform.router.to('/pages/history/index')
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

.stats {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

// ---------------------------------------------------------------------------
// ① 总览（三带式摘要卡：关键指标 / 稀有度计数 / 累计消耗）
// ---------------------------------------------------------------------------
.stats__summary {
  display: flex;
  flex-direction: column;
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(110% 120% at 100% 0%, var(--accent-soft), transparent 58%),
    var(--bg-card);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.stats__metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.stats__metric {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3-5) var(--space-4);
}

.stats__metric + .stats__metric {
  border-left: var(--border-hairline) solid var(--line);
}

.stats__metric-value {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  line-height: var(--lh-tight);
}

.stats__metric-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.stats__rarity {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: var(--border-hairline) solid var(--line);
  border-bottom: var(--border-hairline) solid var(--line);
}

.stats__rarity-cell {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  align-items: center;
  padding: var(--space-2-5) var(--space-1);
}

.stats__rarity-cell + .stats__rarity-cell {
  border-left: var(--border-hairline) solid var(--line);
}

.stats__rarity-value {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
}

.stats__rarity-label {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

.stats__cost {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2-5) var(--space-4);
}

.stats__cost-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.stats__cost-value {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-align: right;
}

// ---------------------------------------------------------------------------
// ② 对比（+ 图例）
// ---------------------------------------------------------------------------
.stats__legend {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-4);
  margin-bottom: var(--space-2);
}

.stats__legend-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1-5);
}

.stats__legend-swatch {
  width: calc(var(--space-4) + var(--space-1-5)); // 22px
  height: calc(var(--space-2) + var(--space-0-5)); // 11px
  border-radius: var(--radius-pill);
  background: var(--text-2);
}

.stats__legend-swatch--ghost {
  opacity: 0.45;
}

.stats__legend-text {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.stats__compare {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.stats__hint {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

// ---------------------------------------------------------------------------
// ③ 保底阶梯
// ---------------------------------------------------------------------------
.stats__ladder-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  padding: var(--space-3-5) var(--space-4) var(--space-3);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.stats__ladder {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

/* 软保底标注行：给上方标签留出固定高度，避免与轨道重叠 */
.stats__ladder-top {
  position: relative;
  height: calc(var(--space-4) + var(--space-0-5)); // 18px
}

.stats__ladder-top-text {
  position: absolute;
  bottom: 0;
  transform: translateX(-50%);
  font-size: var(--fx-2xs);
  color: var(--warning);
  white-space: nowrap;
}

/* 阶梯：基础区矮 → 软保底区高 → 硬保底竖墙。用描边而不是填色定义块体，
   因为填色在 7 套主题里对比度差异太大（浅色主题下深色填充、深色主题下浅色填充都会翻车）。 */
.stats__ladder-rail {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: flex-end;
  height: calc(var(--space-8) + var(--space-2)); // 48px
}

.stats__ladder-zone {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  height: 100%;
  overflow: hidden;
  border: var(--border-hairline) solid var(--line-2);
  border-bottom: none;
  border-radius: var(--radius-xs) var(--radius-xs) 0 0;
  background: var(--bg-input);
}

.stats__ladder-zone--base {
  height: 56%;
  border-top: 2px solid var(--line-2);
}

.stats__ladder-zone--soft {
  height: 100%;
  border-top: 2px solid var(--warning);
  background: var(--warning-soft);
}

.stats__ladder-zone-label {
  padding: var(--space-0-5) var(--space-1);
  font-size: var(--fx-2xs);
  line-height: 1.2;
  color: var(--text-3);
  white-space: nowrap;
}

.stats__ladder-zone-label--soft {
  color: var(--warning);
}

.stats__ladder-tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--line-2);
}

.stats__ladder-wall {
  position: absolute;
  top: 0;
  bottom: 0;
  right: 0;
  width: 3px;
  border-radius: var(--radius-pill);
  background: var(--rarity-5);
}

.stats__ladder-marker {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
}

.stats__ladder-marker--now {
  background: var(--accent);
}

.stats__ladder-marker--avg {
  border-left: 2px dashed var(--text-3);
  background: transparent;
}

.stats__ladder-axis {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  min-height: calc(var(--space-4) + var(--space-1)); // 20px
}

.stats__ladder-axis-text {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

.stats__ladder-axis-text--hard {
  color: var(--rarity-5);
}

.stats__ladder-legend {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-4);
}

.stats__ladder-key {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1-5);
}

.stats__ladder-key-dot {
  width: calc(var(--space-2) + var(--space-0-5)); // 10px
  height: calc(var(--space-2) + var(--space-0-5));
  border-radius: var(--radius-pill);
  background: var(--accent);
}

.stats__ladder-key-dot--avg {
  background: transparent;
  border: 2px dashed var(--text-3);
}

.stats__ladder-key-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}

.stats__ladder-note {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

// ---------------------------------------------------------------------------
// ④ 收集率 / 分卡池
// ---------------------------------------------------------------------------
.stats__collect {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.stats__collect-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
}

.stats__collect-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.stats__collect-value {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.stats__bar {
  height: 10px;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  overflow: hidden;
}

.stats__bar-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  transition: width var(--dur-base) var(--ease-out);
}

.stats__pools {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.stats__pool {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-height: calc(var(--space-8) + var(--space-1)); // 44px 热区
  padding: var(--space-2-5) var(--space-3-5);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition:
    transform var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.stats__pool:active {
  transform: scale(0.995);
}

.stats__pool-top {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.stats__pool-name {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stats__pool-meta {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-2);
}

.stats__pool-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  overflow: hidden;
}

.stats__pool-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--accent);
  opacity: 0.5;
  transition: width var(--dur-base) var(--ease-out);
}

.stats__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

@media (hover: hover) {
  .stats__pool:hover {
    transform: translateY(-2px);
    border-color: var(--line-2);
  }
}

@include bp.up(sm) {
  .stats__metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stats__actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
}
</style>
