<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="合规与适龄提示" :back="true" right-slot="概率公示" @back="back" @right="openOdds" />
    <aichar-pc-nav current="odds" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="state"
          :error="errorText"
          empty-text="暂无可展示的合规信息"
          empty-action-text="重新加载"
          @retry="load"
        >
          <view v-if="status" class="cpl">
            <!-- ① 账号状态：实名 / 年龄判定 / 今日与本次会话的抽取量 -->
            <aichar-section-title
              title="账号与实名状态"
              :sub="status.realnameRequired ? '本服要求实名后方可抽取' : '首版实名为预留能力'"
            />
            <view class="cpl__card">
              <view class="cpl__status">
                <view class="cpl__status-main">
                  <view class="cpl__status-dot" :class="{ 'is-verified': status.realnameStatus === 'verified' }" aria-hidden="true" />
                  <view class="cpl__status-texts">
                    <text class="cpl__status-label">实名状态</text>
                    <text class="cpl__status-value">{{ realnameLabel }}</text>
                  </view>
                </view>
                <aichar-tag :text="minorLabel" tone="info" size="md" />
              </view>

              <view class="cpl__rows">
                <view class="cpl__row">
                  <text class="cpl__label">今日已抽</text>
                  <text class="cpl__value num">{{ formatNumber(status.todayDraws) }} 次</text>
                </view>
                <view v-if="status.dailyLimit > 0" class="cpl__row">
                  <text class="cpl__label">每日上限</text>
                  <text class="cpl__value num">{{ formatNumber(status.dailyLimit) }} 次</text>
                </view>
                <view class="cpl__row">
                  <text class="cpl__label">本次会话</text>
                  <text class="cpl__value num">{{ formatNumber(status.sessionDraws) }} 次</text>
                </view>
                <view v-if="status.restUntil" class="cpl__row">
                  <text class="cpl__label">休息至</text>
                  <text class="cpl__value num">{{ restText }}</text>
                </view>
              </view>
            </view>

            <!-- ② 理性消费提示：阈值数组与当前进度都由 U27 下发，页面只判断"到没到" -->
            <aichar-section-title title="理性消费提示" :sub="thresholdSub" />
            <view class="cpl__card">
              <view class="cpl__rows">
                <view v-for="threshold in status.warnThresholds" :key="threshold" class="cpl__row">
                  <text class="cpl__label num">本次会话满 {{ formatNumber(threshold) }} 次</text>
                  <aichar-tag
                    :text="status.sessionDraws >= threshold ? '已提示' : '未达阈值'"
                    :tone="status.sessionDraws >= threshold ? 'limited' : 'info'"
                    size="sm"
                  />
                </view>
              </view>
              <text class="cpl__note">{{ warnNoteText }}</text>
            </view>

            <!-- ③ 健康游戏与适龄提示：文案来自 minorNotice，页面不写死任何合规条文 -->
            <aichar-section-title title="健康游戏与适龄提示" />
            <view class="cpl__card">
              <text class="cpl__note cpl__note--body">{{ status.minorNotice }}</text>
              <view class="cpl__divider" aria-hidden="true" />
              <text class="cpl__note cpl__note--body">{{ minorNoteText }}</text>
            </view>

            <!-- ④ 合规要点：有序列表（条款要能逐条引用，序号用等宽） -->
            <aichar-section-title title="合规要点" :sub="`${status.rules.length} 项`" />
            <view class="cpl__rules">
              <view v-for="(rule, index) in status.rules" :key="rule.key" class="cpl__rule">
                <text class="cpl__rule-index num">{{ clauseNo(index) }}</text>
                <view class="cpl__rule-body">
                  <text class="cpl__rule-title">{{ rule.title }}</text>
                  <text class="cpl__rule-desc">{{ rule.desc }}</text>
                </view>
              </view>
            </view>

            <!-- 次级出口留在内容里，主操作吸底（见 StickyActions） -->
            <view class="cpl__links">
              <aichar-button type="ghost" size="lg" :block="true" label="查看抽卡记录" @click="openHistory" />
              <aichar-button type="ghost" size="lg" :block="true" label="查看抽卡统计" @click="openStats" />
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <StickyActions v-if="status">
      <aichar-button type="primary" size="lg" :block="true" label="打开概率公示" @click="openOdds" />
      <aichar-button
        type="ghost"
        size="lg"
        :label="status.realnameStatus === 'verified' ? '实名信息' : '实名认证'"
        @click="openRealname"
      />
    </StickyActions>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 24 · 合规与适龄提示（02 §1.7 compliance/compliance）
 *
 * 数据链：U27 `fetchComplianceStatus()` —— 实名状态、年龄判定、理性消费阈值、合规要点全文下发。
 *
 * 三条"不做"：
 *  1. **不写死合规文案**：阈值数组、未成年人提示、合规要点全部来自接口，改文案不用发版；
 *  2. **不在前端算限额**：`dailyLimit` / `todayDraws` 都是服务端口径，页面只做比较展示；
 *  3. **不臆造适龄标识分级**（如 8+/12+）：接口没有该字段，页面只呈现服务端给的年龄判定
 *     与 `minorNotice`，避免在合规页出现无出处的内容。
 *
 * 排版按"阅读型页面"处理：760px 栏宽、正文 / 说明段落统一 `--lh-loose`（1.8）、
 * 合规要点用带序号的有序列表；主操作吸底并留出 iOS 安全区。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { formatDateTime, formatNumber } from '@aichar/shared/format'
import type { RealnameStatus } from '@aichar/shared/types'
import type { ComplianceStatus } from '@/api'
import { fetchComplianceStatus } from '@/api'
import StickyActions from '@/components/compliance/StickyActions.vue'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

const status = ref<ComplianceStatus | null>(null)
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const errorText = ref<string>('')

/** 实名状态 → 展示文案（纯枚举映射，不含业务数字） */
const REALNAME_LABEL: Record<RealnameStatus, string> = {
  none: '未实名',
  pending: '审核中',
  verified: '已实名',
}

const realnameLabel = computed<string>(() => {
  const current = status.value
  return current ? REALNAME_LABEL[current.realnameStatus] ?? '未实名' : ''
})

const minorLabel = computed<string>(() => {
  const current = status.value
  if (!current) return ''
  return current.isMinor ? '未成年人' : '成年用户'
})

const restText = computed<string>(() => formatDateTime(status.value?.restUntil))

/** 静态说明文案：写成常量而不是模板换行，避免中文段落里混进多余空格 */
const warnNoteText =
  '达到阈值时会弹出提醒，可选择查看统计、先休息或继续；首版不提供真实货币充值，但仍请合理安排时间与支出。'

const minorNoteText = computed<string>(
  () =>
    `完成实名后按年龄段应用相应限制；未实名时按最严档位处理。适龄提示的具体年龄分级以发行方备案材料为准，本页只展示当前账号的判定结果（${minorLabel.value}）。`,
)

const thresholdSub = computed<string>(() => {
  const current = status.value
  if (!current || current.warnThresholds.length === 0) return '本服未配置提示阈值'
  if (current.warnLevel <= 0) return '本次会话尚未触发提示'
  return `本次会话已触发第 ${current.warnLevel} 档提示`
})

function clauseNo(index: number): string {
  return String(index + 1).padStart(2, '0')
}

async function load(): Promise<void> {
  errorText.value = ''
  state.value = 'loading'
  try {
    const result = await fetchComplianceStatus()
    status.value = result
    // 接口正常返回即视为 ready：合规信息即使全为默认值也应该展示（不是"空列表"语义）
    state.value = 'ready'
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载合规信息失败'
    state.value = 'error'
  }
}

function openOdds(): void {
  platform.router.to('/pages/compliance/odds')
}

function openRealname(): void {
  platform.router.to('/pages/compliance/realname')
}

function openHistory(): void {
  platform.router.to('/pages/history/index')
}

function openStats(): void {
  platform.router.to('/pages/history/stats')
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

.cpl {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  /* 给吸底操作区留出高度（48 按钮 + 上下 8 + 安全区），否则最后一行会被盖住 */
  padding-bottom: calc(var(--space-8) + var(--space-5) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
}

@include bp.up(md) {
  .cpl {
    padding-bottom: 0;
  }
}

.cpl__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3-5) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

/* ---- 账号状态头 ---- */
.cpl__status {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-bottom: var(--space-3);
  border-bottom: var(--border-hairline) solid var(--line);
}

.cpl__status-main {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2-5);
  min-width: 0;
}

.cpl__status-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--text-3);
}

.cpl__status-dot.is-verified {
  background: var(--success);
  box-shadow: var(--glow);
}

.cpl__status-texts {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  min-width: 0;
}

.cpl__status-label {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.cpl__status-value {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

/* ---- 定义行 ---- */
.cpl__rows {
  display: flex;
  flex-direction: column;
}

.cpl__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: calc(var(--space-7) + var(--space-2)); // 40px 行高，触摸不吃亏
  padding: var(--space-1) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.cpl__row:last-child {
  border-bottom: none;
}

.cpl__label {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.cpl__value {
  flex: none;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-align: right;
}

/* ---- 说明段落：阅读型正文 1.8 行距 ---- */
.cpl__note {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

.cpl__note--body {
  font-size: var(--fx-base);
}

.cpl__divider {
  height: var(--border-hairline);
  background: var(--line);
}

/* ---- 合规要点（有序列表） ---- */
.cpl__rules {
  display: flex;
  flex-direction: column;
  padding: var(--space-1) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.cpl__rule {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: var(--space-2-5);
  padding: var(--space-3) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.cpl__rule:last-child {
  border-bottom: none;
}

.cpl__rule-index {
  flex: none;
  min-width: calc(var(--space-6) + var(--space-1));
  font-family: var(--font-mono);
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  line-height: var(--lh-loose);
  color: var(--accent);
}

.cpl__rule-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  flex: 1;
  min-width: 0;
}

.cpl__rule-title {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.cpl__rule-desc {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

/* ---- 次级出口 ---- */
.cpl__links {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

@include bp.up(sm) {
  .cpl__links {
    /* 两个 block 按钮并排：用 grid 而不是 flex，block 的 width:100% 才不会互相挤爆 */
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
}
</style>
