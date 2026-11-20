<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="概率公示" :back="true" right-slot="合规说明" @back="back" @right="openCompliance" />
    <aichar-pc-nav current="odds" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <!-- 卡池切换：公示概率是"卡池级"配置，必须先讲清"这是哪个池的规则" -->
        <view v-if="pools.length > 0" class="odds__pools">
          <view
            v-for="item in pools"
            :key="item.code"
            class="odds__pool-tap"
            role="button"
            :aria-pressed="item.code === activeCode ? 'true' : 'false'"
            @click.stop="selectPool(item.code)"
          >
            <aichar-chip
              :label="item.name"
              :value="poolStatusLabel(item.displayStatus)"
              :active="item.code === activeCode"
              @click="selectPool(item.code)"
            />
          </view>
        </view>

        <aichar-async-state
          :state="state"
          :error="errorText"
          empty-text="暂无可公示的卡池"
          empty-action-text="重新加载"
          @retry="bootstrap"
        >
          <view v-if="rates" class="odds">
            <!-- ① 规则版本 / 生效时间 / 生效范围：合规页第一眼必须能回答"按哪一版规则、从什么时候开始" -->
            <view class="odds__rule">
              <view class="odds__rule-rail" aria-hidden="true" />
              <view class="odds__rule-main">
                <text class="odds__rule-kicker">概率公示 · 当前适用规则</text>
                <text class="odds__rule-version">{{ rates.ruleVersion }}</text>
                <view class="odds__rule-meta">
                  <view class="odds__rule-meta-item">
                    <text class="odds__rule-meta-label">生效时间</text>
                    <text class="odds__rule-meta-value num">{{ effectiveText }}</text>
                  </view>
                  <view class="odds__rule-meta-item">
                    <text class="odds__rule-meta-label">生效范围</text>
                    <text class="odds__rule-meta-value">{{ rates.scope }}</text>
                  </view>
                  <view v-if="poolTitle" class="odds__rule-meta-item">
                    <text class="odds__rule-meta-label">适用卡池</text>
                    <text class="odds__rule-meta-value">{{ poolTitle }}</text>
                  </view>
                </view>
                <text class="odds__rule-note">
                  本页数据由服务端下发，前端只做格式化展示，不参与任何概率计算。
                </text>
              </view>
            </view>

            <!-- ② 基础概率 / 含保底综合概率（全部来自 U05，页面不算概率） -->
            <aichar-section-title title="稀有度概率" :sub="'单抽基础概率 + 含保底综合概率'" />
            <RateTable :rates="rates.rarityRates" />

            <!-- ③ 保底规则：硬保底抽数 / 软保底起点 / 间隔保底 -->
            <aichar-section-title title="保底规则" />
            <view v-if="pity" class="odds__pity">
              <view class="odds__pity-row">
                <view class="odds__pity-dot odds__pity-dot--r5" aria-hidden="true" />
                <text class="odds__pity-label">5 星硬保底</text>
                <text class="odds__pity-value num">{{ pity.hardAt }} 抽内必出</text>
              </view>
              <view class="odds__pity-row">
                <view class="odds__pity-dot odds__pity-dot--soft" aria-hidden="true" />
                <text class="odds__pity-label">软保底起点</text>
                <text class="odds__pity-value num">第 {{ pity.softStartAt }} 抽起概率提升</text>
              </view>
              <view class="odds__pity-row">
                <view class="odds__pity-dot odds__pity-dot--r4" aria-hidden="true" />
                <text class="odds__pity-label">间隔保底</text>
                <text class="odds__pity-value">
                  每 <text class="num">{{ pity.srInterval }}</text> 抽必出 {{ rarityLabel(pity.srIntervalMinRarity) }} 及以上
                </text>
              </view>
            </view>

            <!-- ④ 规则条款：有序列表（合规文本必须能逐条引用，所以带序号） -->
            <view class="odds__clauses">
              <view v-for="(line, index) in rates.guaranteeText" :key="`g-${index}`" class="odds__clause">
                <text class="odds__clause-index num">{{ clauseNo(index) }}</text>
                <text class="odds__clause-text">{{ line }}</text>
              </view>
            </view>

            <!-- ⑤ UP 卡概率分布 -->
            <template v-if="rates.up5.length > 0">
              <aichar-section-title title="当期 UP · 5 星" :sub="`${rates.up5.length} 张 · 出 SSR 后按占比分配`" />
              <view class="odds__ups">
                <view v-for="up in rates.up5" :key="up.cardId" class="odds__up">
                  <view class="odds__up-main">
                    <text class="odds__up-star" aria-hidden="true">★★★★★</text>
                    <text class="odds__up-name">{{ up.name }}</text>
                  </view>
                  <view class="odds__up-badges">
                    <view class="odds__up-pill">
                      <text class="odds__up-pill-label">单抽</text>
                      <text class="odds__up-rate num">{{ formatRate(up.rate) }}</text>
                    </view>
                    <view class="odds__up-pill odds__up-pill--accent">
                      <text class="odds__up-pill-label">出 SSR 后占</text>
                      <text class="odds__up-share num">{{ formatRate(up.shareOfSsr) }}</text>
                    </view>
                  </view>
                </view>
              </view>
            </template>

            <template v-if="rates.up4.length > 0">
              <aichar-section-title title="当期 UP · 4 星" :sub="`${rates.up4.length} 张 · 4 星 UP 无大保底`" />
              <view class="odds__ups">
                <view v-for="up in rates.up4" :key="up.cardId" class="odds__up">
                  <view class="odds__up-main">
                    <text class="odds__up-star odds__up-star--sr" aria-hidden="true">★★★★</text>
                    <text class="odds__up-name">{{ up.name }}</text>
                  </view>
                  <view class="odds__up-badges">
                    <view class="odds__up-pill">
                      <text class="odds__up-pill-label">占比</text>
                      <text class="odds__up-share num">{{ formatRate(up.share) }}</text>
                    </view>
                  </view>
                </view>
              </view>
            </template>

            <!-- ⑥ 口径说明：长段落统一 1.8 行距，左竖线做"这是说明不是规则"的视觉区分 -->
            <aichar-section-title title="保底共享与继承" />
            <view class="odds__note">
              <text class="odds__note-text">{{ rates.inheritanceNote }}</text>
            </view>

            <aichar-section-title title="综合概率的测算口径" />
            <view class="odds__note">
              <text class="odds__note-text">{{ simulationText }}</text>
            </view>

            <!-- ⑦ 出口：理性消费与我的记录 -->
            <view class="odds__actions">
              <aichar-button
                type="ghost"
                size="lg"
                :block="true"
                label="查看合规与防沉迷说明"
                @click="openCompliance"
              />
              <aichar-button type="ghost" size="lg" :block="true" label="查看我的抽卡记录" @click="openHistory" />
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 22 · 概率公示（02 §1.7 compliance/odds）—— **合规核心页，不允许留占位**
 *
 * 本页的三条呈现纪律：
 *  1. **先讲口径，再给数字**：顶部"规则版本 + 生效时间 + 生效范围"是合规检查项，
 *     做成醒目条而不是一条小胶囊——版本号是这一页最该被截图审计的东西；
 *  2. **数字必须等宽**：概率全部 `.num`，且"单抽基础概率"与"含保底综合概率"永远并排出现，
 *     避免用户把综合概率当成单抽概率；
 *  3. **不算概率**：页面只做格式化（`formatRate`），所有数值来自 U05，仿真口径段落
 *     原文来自服务端，行距 1.8，便于逐条阅读。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { rarityLabel } from '@aichar/shared/domain'
import { formatDateTime, formatNumber, formatRate } from '@aichar/shared/format'
import { POOL_DISPLAY_LABEL } from '@aichar/shared/types'
import type { PoolDetail, PoolRates, PoolSummary } from '@/api'
import { fetchPoolDetail, fetchPoolRates, fetchPools } from '@/api'
import RateTable from '@/components/compliance/RateTable.vue'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

const pools = ref<PoolSummary[]>([])
const rates = ref<PoolRates | null>(null)
const detail = ref<PoolDetail | null>(null)
const activeCode = ref<string>('')
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const errorText = ref<string>('')

const pity = computed(() => detail.value?.pityProgress ?? null)

const poolTitle = computed<string>(() => detail.value?.pool.name ?? '')

const effectiveText = computed<string>(() => {
  const rateData = rates.value
  if (!rateData) return ''
  return `${formatDateTime(rateData.effectiveAt)}（北京时间）`
})

const simulationText = computed<string>(() => {
  const rateData = rates.value
  if (!rateData) return ''
  const simulated = rateData.simulated
  return `综合概率由与线上同一份规则（${rateData.ruleVersion}）的 ${formatNumber(
    simulated.sampleSize,
  )} 次蒙特卡洛仿真得出，95% 置信区间 ${simulated.ci95}，仿真时间 ${formatDateTime(
    simulated.simulatedAt,
  )}。客户端不推算概率、也不显示逐步递增曲线。`
})

/** 条款序号：01 / 02 …（等宽，便于口头引用"第 4 条"） */
function clauseNo(index: number): string {
  return String(index + 1).padStart(2, '0')
}

function poolStatusLabel(status: PoolSummary['displayStatus']): string {
  return POOL_DISPLAY_LABEL[status] ?? ''
}

async function selectPool(code: string): Promise<void> {
  activeCode.value = code
  errorText.value = ''
  state.value = 'loading'
  try {
    const [rateData, detailData] = await Promise.all([fetchPoolRates(code), fetchPoolDetail(code)])
    if (activeCode.value !== code) return
    rates.value = rateData
    detail.value = detailData
    state.value = rateData.rarityRates.length > 0 ? 'ready' : 'empty'
  } catch (err) {
    if (activeCode.value !== code) return
    rates.value = null
    detail.value = null
    errorText.value = err instanceof Error && err.message ? err.message : '加载概率公示失败'
    state.value = 'error'
  }
}

async function bootstrap(): Promise<void> {
  errorText.value = ''
  state.value = 'loading'
  try {
    const list = await fetchPools()
    pools.value = [...list.on, ...list.upcoming, ...list.ended, ...list.closed]

    const query = readRouteQuery()
    const requested = query.code ? pools.value.find((item) => item.code === query.code) : undefined
    const chosen = requested ?? list.on[0] ?? pools.value[0]

    if (!chosen) {
      rates.value = null
      detail.value = null
      state.value = 'empty'
      return
    }
    await selectPool(chosen.code)
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载卡池列表失败'
    state.value = 'error'
  }
}

function openCompliance(): void {
  platform.router.to('/pages/compliance/compliance')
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

bindRouteQueryReload(() => {
  void bootstrap()
})
onMounted(() => {
  void bootstrap()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

// ---------------------------------------------------------------------------
// 卡池切换（触控热区 ≥44px：chip 视觉仍是 30px，外层撑开点击区域）
// ---------------------------------------------------------------------------
.odds__pools {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.odds__pool-tap {
  display: inline-flex;
  align-items: center;
  min-height: calc(var(--space-8) + var(--space-1)); // 44px
  cursor: pointer;
}

.odds {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding-bottom: var(--space-4);
}

// ---------------------------------------------------------------------------
// ① 规则版本条
// ---------------------------------------------------------------------------
.odds__rule {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  overflow: hidden;
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(90% 120% at 0% 0%, var(--accent-soft), transparent 62%),
    var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.odds__rule-rail {
  flex: none;
  width: 4px;
  background: var(--grad-btn);
}

.odds__rule-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  flex: 1;
  min-width: 0;
  padding: var(--space-3-5) var(--space-4);
}

.odds__rule-kicker {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-medium);
  letter-spacing: 0.14em;
  color: var(--text-3);
}

.odds__rule-version {
  font-family: var(--font-mono);
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  letter-spacing: 0.01em;
  color: var(--accent);
  word-break: break-word;
}

.odds__rule-meta {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-1-5);
  margin-top: var(--space-1);
  padding-top: var(--space-2-5);
  border-top: var(--border-hairline) solid var(--line);
}

@include bp.up(sm) {
  .odds__rule-meta {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-1) var(--space-4);
  }
}

.odds__rule-meta-item {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
}

.odds__rule-meta-label {
  flex: none;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.odds__rule-meta-value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  overflow-wrap: anywhere;
}

.odds__rule-note {
  font-size: var(--fx-xs);
  line-height: var(--lh-loose);
  color: var(--text-3);
}

// ---------------------------------------------------------------------------
// ③ 保底规则
// ---------------------------------------------------------------------------
.odds__pity {
  display: flex;
  flex-direction: column;
  padding: 0 var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.odds__pity-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.odds__pity-row:last-child {
  border-bottom: none;
}

.odds__pity-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
}

.odds__pity-dot--r5 {
  background: var(--rarity-5);
}

.odds__pity-dot--r4 {
  background: var(--rarity-4);
}

.odds__pity-dot--soft {
  background: var(--warning);
}

.odds__pity-label {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.odds__pity-value {
  flex: none;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-align: right;
}

// ---------------------------------------------------------------------------
// ④ 条款（有序列表）
// ---------------------------------------------------------------------------
.odds__clauses {
  display: flex;
  flex-direction: column;
  padding: var(--space-1) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.odds__clause {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-2-5);
  padding: var(--space-2-5) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.odds__clause:last-child {
  border-bottom: none;
}

.odds__clause-index {
  flex: none;
  min-width: calc(var(--space-6) + var(--space-1));
  font-family: var(--font-mono);
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  line-height: var(--lh-loose);
  color: var(--accent);
}

.odds__clause-text {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

// ---------------------------------------------------------------------------
// ⑤ UP 卡
// ---------------------------------------------------------------------------
.odds__ups {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.odds__up {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

@include bp.up(sm) {
  .odds__up {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}

.odds__up-main {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.odds__up-star {
  flex: none;
  font-size: var(--fx-xs);
  letter-spacing: 0.04em;
  color: var(--rarity-5);
  white-space: nowrap;
}

.odds__up-star--sr {
  color: var(--rarity-4);
}

.odds__up-name {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.odds__up-badges {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1-5);
}

.odds__up-pill {
  display: inline-flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-1);
  padding: var(--space-0-5) var(--space-2-5);
  border-radius: var(--radius-pill);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
}

.odds__up-pill--accent {
  background: var(--rarity-5-soft);
  border-color: var(--rarity-5);
}

.odds__up-pill-label {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.odds__up-rate {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.odds__up-pill--accent .odds__up-pill-label {
  color: var(--text-2);
}

.odds__up-share {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.odds__up-pill--accent .odds__up-share {
  color: var(--rarity-5);
}

// ---------------------------------------------------------------------------
// ⑥ 口径说明
// ---------------------------------------------------------------------------
.odds__note {
  padding: var(--space-3) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-left: 3px solid var(--accent-2);
  border-radius: var(--radius-md);
  background: var(--bg-1);
}

.odds__note-text {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

// ---------------------------------------------------------------------------
// ⑦ 出口
// ---------------------------------------------------------------------------
.odds__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  margin-top: var(--space-4);
}
</style>
