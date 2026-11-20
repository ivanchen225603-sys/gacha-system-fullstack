<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar :title="navTitle" :back="true" right-slot="公示" @back="back" @right="openOdds" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="这个卡池暂时不能抽取"
          empty-action-text="刷新"
          @retry="load"
        >
          <view v-if="detail" class="draw">
            <view class="draw__main">
            <!-- ① 卡池信息：名称 / 类型 / 剩余时间，全部来自 U03 -->
            <view class="draw__hero">
              <view class="draw__hero-head">
                <view class="draw__hero-title">
                  <text class="draw__name">{{ detail.pool.name }}</text>
                  <text class="draw__tagline">{{ detail.pool.tagline }}</text>
                </view>
                <aichar-tag :text="detail.pool.typeLabel" tone="limited" size="sm" />
              </view>

              <view class="draw__row">
                <text class="draw__label">剩余时间</text>
                <text class="draw__value num">{{ remainText }}</text>
                <text class="draw__label">{{ detail.schedule.timezone }}</text>
              </view>

              <view v-if="noticeText" class="draw__notice">
                <text class="draw__notice-text">{{ noticeText }}</text>
              </view>
            </view>

            <!-- ② 当期 UP：U03 给概率口径，U04 给视觉口径，UpStage 做 join -->
            <UpStage :up5="detail.up5" :up4="detail.up4" :cards="pool.cards" @select="openCard" />

            <!-- ③ 保底进度：硬保底主线 + 间隔保底副线，数字全由服务端算 -->
            <aichar-pity-bar :pity="detail.pityProgress" :pool-name="detail.pool.name" />

            <!-- ④ 余额：抽卡页必须让用户先看到"我有什么"，否则确认按钮等于盲盒 -->
            <WalletChips :diamond="user.diamond" :ticket="user.ticket" :free="user.freeToday" />

            <!-- ⑤ iOS 小程序：钻石入口不渲染（capability 驱动，不是 CSS 隐藏） -->
            <view v-if="!capabilities.diamond" class="draw__warn">
              <text class="draw__warn-text">
                当前端不支持钻石抽取（iOS 微信规则），仅可使用免费次数或抽卡券。
              </text>
            </view>

            </view>

            <!-- ⑥⑦⑧ 次数、支付与确认：移动端吸底操作舱，桌面端右侧粘性操作台 -->
            <view class="draw__confirm">
              <view class="draw__chooser-head">
                <text class="draw__chooser-title">抽取方式</text>
                <text v-if="paySubtitle" class="draw__chooser-sub">{{ paySubtitle }}</text>
              </view>

              <view class="draw__segment" role="tablist">
                <view
                  v-for="option in timeOptions"
                  :key="option.times"
                  class="draw__segment-item"
                  :class="{ 'is-active': times === option.times }"
                  role="button"
                  :aria-pressed="times === option.times ? 'true' : 'false'"
                  @click="selectTimes(option.times)"
                >
                  <text class="draw__segment-text">{{ option.label }}</text>
                </view>
              </view>

              <view class="draw__pays">
                <view v-for="option in payOptions" :key="option.payType" class="draw__pay">
                  <aichar-chip
                    :label="payChipLabel(option)"
                    :active="option.payType === selectedPay?.payType"
                    :disabled="!option.available"
                    @click="selectPay(option.payType)"
                  />
                  <text v-if="!option.available && option.reason" class="draw__pay-reason">{{ option.reason }}</text>
                </view>
              </view>

              <view class="draw__cost">
                <text class="draw__cost-label">本次消耗</text>
                <text class="draw__cost-value num">{{ costText }}</text>
              </view>

              <aichar-button
                type="primary"
                size="lg"
                :block="true"
                :label="confirmLabel"
                :disabled="!canDraw"
                :loading="requesting"
                @click="startDraw"
              />

              <text v-if="reasonText" class="draw__reason">{{ reasonText }}</text>
              <text v-if="freeHint" class="draw__free">{{ freeHint }}</text>
              <text v-if="errorBanner" class="draw__error">{{ errorBanner }}</text>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <!-- 请求中：结果返回前不给任何"看起来已完成"的界面（原型同款遮罩） -->
    <view v-if="requesting" class="draw__overlay">
      <view class="draw__summon-ring">
        <view class="draw__spin" />
        <text class="draw__summon-glyph">✦</text>
      </view>
      <text class="draw__overlay-text">星域召唤阵共鸣中…</text>
      <text class="draw__overlay-sub">正在校验保底与结算结果</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 5 · 抽卡（02 §6.1.3 draw/index，分包 draw）
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'

import { getPlatform } from '@aichar/platform'
import { availablePayOptions, defaultPayOption, type PayCapabilities, type PayOption } from '@aichar/shared/domain'
import { HttpError } from '@aichar/shared'
import { ERROR_CODE } from '@aichar/shared/schema'
import { PAY_TYPE, type PayType } from '@aichar/shared/types'
import { playDrawSound, prepareDrawSound } from '@/components/draw/gachaAudio'
import UpStage from '@/components/UpStage.vue'
import WalletChips from '@/components/WalletChips.vue'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { currentPage } from '@/composables/sessionRecovery'
import { useTheme } from '@/composables/useTheme'
import { useDrawStore } from '@/stores/draw'
import { usePoolStore } from '@/stores/pool'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const pool = usePoolStore()
const user = useUserStore()
const draw = useDrawStore()
const { rootClass } = useTheme()

const detail = computed(() => pool.detail)
const capabilities = computed<PayCapabilities>(() => platform.pay.getPayCapabilities())

const code = ref<string>('')
const times = ref<1 | 10>(1)
const selectedPayType = ref<PayType | null>(null)
const errorText = ref<string>('')
const errorBanner = ref<string>('')
const remain = ref<number>(0)
let timer: ReturnType<typeof setInterval> | null = null

const navTitle = computed<string>(() => detail.value?.pool.name ?? '抽卡')
const requesting = computed<boolean>(() => draw.phase === 'requesting')

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!detail.value) return 'loading'
  return pool.cards.length > 0 ? 'ready' : 'empty'
})

const remainText = computed<string>(() => {
  if (detail.value?.pool.endAt == null) return '长期开放'
  if (remain.value <= 0) return '已结束'
  const day = Math.floor(remain.value / 86400)
  const hour = Math.floor((remain.value % 86400) / 3600)
  const minute = Math.floor((remain.value % 3600) / 60)
  const second = remain.value % 60
  if (day > 0) return `${day} 天 ${hour} 小时 ${minute} 分`
  return `${hour} 时 ${minute} 分 ${second} 秒`
})

const noticeText = computed<string>(() => {
  const current = detail.value
  if (!current) return ''
  if (current.pityProgress.closed) return '本卡池抽取次数已达上限，无法继续抽取。'
  if (current.pool.displayStatus === 'closed') return '本卡池已关闭。'
  if (current.pool.displayStatus === 'upcoming') return '卡池尚未开启，开放后可抽取。'
  if (current.pool.displayStatus === 'ended') return '卡池已结束，可查看内容与历史记录。'
  return ''
})

const timeOptions: Array<{ times: 1 | 10; label: string }> = [
  { times: 1, label: '单抽' },
  { times: 10, label: '十连' },
]

const payOptions = computed<PayOption[]>(() => {
  const current = detail.value
  if (!current) return []
  return availablePayOptions({
    balances: {
      /**
       * ★ 免费次数必须用**接口返回的** `current.freeToday`，不要用 pinia 里的
       * `user.wallet.freeToday`。
       *
       * 同一页面上「今日还有 N 次免费单抽」的提示（`freeHint`）读的是
       * `current.freeToday`；如果这里读 store，两个数据源一旦不同步，
       * 界面就会同时出现「今日免费次数已用完」和「今日还有 1 次免费单抽」——
       * 这正是实测到的一个真实缺陷。免费次数的单一真源 = 这份报价。
       */
      freeToday: current.freeToday,
      ticket: user.wallet?.ticket ?? 0,
      diamond: user.wallet?.diamond ?? 0,
    },
    times: times.value,
    costSingle: current.costSingle,
    capabilities: capabilities.value,
  })
})

const selectedPay = computed<PayOption | null>(() => {
  const list = payOptions.value
  const picked = list.find((option) => option.payType === selectedPayType.value)
  return picked ?? defaultPayOption(list)
})

const costText = computed<string>(() => {
  const option = selectedPay.value
  if (!option) return '—'
  return option.costAmount > 0 ? option.label : '免费（0 消耗）'
})

const paySubtitle = computed<string>(() => {
  const current = detail.value
  if (!current) return ''
  return `消耗由服务端计算 · 规则 ${current.ruleVersion}`
})

const reasonText = computed<string>(() => {
  if (noticeText.value) return noticeText.value
  const option = selectedPay.value
  if (!option) return ''
  return option.available ? '' : option.reason ?? ''
})

const freeHint = computed<string>(() => {
  const current = detail.value
  if (!current || !current.hasFree || current.freeToday <= 0) return ''
  return `今日还有 ${current.freeToday} 次免费单抽，确认时将优先使用`
})

function payChipLabel(option: PayOption): string {
  if (option.payType === PAY_TYPE.FREE) return '免费'
  if (option.payType === PAY_TYPE.TICKET) return `抽卡券×${option.costAmount}`
  return `钻石×${option.costAmount}`
}

const confirmLabel = computed<string>(() => {
  const action = times.value === 10 ? '确认十连' : '确认单抽'
  const option = selectedPay.value
  return option ? `${action} · ${option.label}` : action
})

const canDraw = computed<boolean>(() => {
  if (requesting.value) return false
  if (noticeText.value) return false
  const option = selectedPay.value
  return option != null && option.available
})

function startTicker(seconds: number): void {
  remain.value = seconds
  if (timer) clearInterval(timer)
  if (seconds <= 0) return
  timer = setInterval(() => {
    remain.value -= 1
    if (remain.value <= 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }, 1000)
}

function selectTimes(next: 1 | 10): void {
  times.value = next
  selectedPayType.value = null
  prepareDrawSound()
  playDrawSound('turn', 0.45)
  if (platform.capabilities.canVibrate) platform.haptics.vibrateShort()
}

function selectPay(next: PayType): void {
  selectedPayType.value = next
  prepareDrawSound()
  playDrawSound('reverse', 0.45)
}

async function load(): Promise<void> {
  const origin = currentPage()
  if (origin && origin.split('?')[0] !== '/pages/draw/index') return
  errorText.value = ''
  errorBanner.value = ''
  const query = readRouteQuery()
  code.value = query.code ?? ''
  if (!code.value) {
    errorText.value = '缺少卡池参数'
    return
  }
  const queryTimes = Number(query.times ?? '1')
  times.value = queryTimes === 10 ? 10 : 1
  const queryPay = Number(query.payType ?? '0')
  selectedPayType.value = queryPay === 1 || queryPay === 2 || queryPay === 3 ? (queryPay as PayType) : null

  try {
    const next = await pool.loadDetail(code.value)
    await pool.loadCards(code.value, true)
    if (currentPage() !== origin) return
    startTicker(next.pool.remainSeconds)
    if (user.isLoggedIn) await user.refreshWallet()
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载卡池失败'
  }
}

async function startDraw(): Promise<void> {
  const current = detail.value
  const option = selectedPay.value
  if (!current || !option || !canDraw.value) return
  prepareDrawSound()
  errorBanner.value = ''
  try {
    draw.reset()
    const outcome = await draw.draw({
      poolId: current.pool.id,
      times: times.value,
      expectPayType: option.payType,
      expectedPoolVersion: current.poolVersion,
    })
    if (outcome.kind === 'pending') {
      platform.router.replace(
        `/pages/draw/retry?requestId=${encodeURIComponent(outcome.requestId)}&code=${encodeURIComponent(current.pool.code)}&times=${times.value}`,
      )
      return
    }
    const batchId = draw.result?.batchId ?? ''
    platform.router.replace(
      `/pages/draw/result?batchId=${encodeURIComponent(batchId)}&requestId=${encodeURIComponent(draw.requestId)}&code=${encodeURIComponent(current.pool.code)}`,
    )
  } catch (err) {
    if (err instanceof HttpError && err.code === ERROR_CODE.CONFIG_INVALID) await load()
    errorBanner.value = err instanceof Error && err.message ? err.message : '抽取失败，请稍后重试'
  }
}

function openCard(cardId: string): void {
  platform.router.to(`/pages/collection/detail?cardId=${encodeURIComponent(cardId)}`)
}

function openOdds(): void {
  platform.router.to(`/pages/compliance/odds?code=${encodeURIComponent(detail.value?.pool.code ?? code.value)}`)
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

function onHashChange(): void {
  void load()
}

bindRouteQueryReload(() => { void load() })
onShow(() => {
  void load()
})

onMounted(() => {
  if (typeof window !== 'undefined') window.addEventListener('hashchange', onHashChange)
  void load()
})

watch(
  () => readRouteQuery().code,
  (code, prev) => {
    if (code && code !== prev) void load()
  },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('hashchange', onHashChange)
  if (timer) clearInterval(timer)
})

defineExpose({ startDraw, selectTimes, selectPay, load })
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.draw {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding-bottom: calc(280px + env(safe-area-inset-bottom, 0px));
}

.draw__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-3-5);
  min-width: 0;
}

@include bp.up(md) {
  .draw {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(320px, 0.85fr);
    gap: var(--space-5);
    align-items: start;
    padding-bottom: var(--space-6);
  }
}

.draw__hero {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: var(--border-hairline) solid var(--line);
  background: var(--grad-banner);
  box-shadow: var(--shadow-sm);
}

.draw__hero-head {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.draw__hero-title {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.draw__name {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.draw__tagline {
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.draw__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.draw__label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.draw__value {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.draw__notice {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
}

.draw__notice-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--warning);
}

.draw__warn {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--info-soft);
}

.draw__warn-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--info);
}

.draw__chooser-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-2);
  min-width: 0;
  width: 100%;
}

.draw__chooser-title {
  flex: none;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  white-space: nowrap;
}

.draw__chooser-sub {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.draw__segment {
  display: flex;
  flex-direction: row;
  width: 100%;
  box-sizing: border-box;
  padding: var(--space-0-5);
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-2);
}

.draw__segment-item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  border-radius: var(--radius-pill);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out);
}

.draw__segment-item.is-active {
  background: var(--accent-soft);
}

.draw__segment-text {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-2);
}

.draw__segment-item.is-active .draw__segment-text {
  color: var(--accent);
}

.draw__pays {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.draw__pay {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.draw__pay-reason {
  max-width: 100%;
  font-size: var(--fx-xs);
  line-height: 1.3;
  color: var(--text-3);
}

.draw__confirm {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 100%;
  max-width: 100%;
  padding: var(--space-4);
  padding-bottom: calc(var(--space-4) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  border: 1px solid var(--line-2);
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  background: var(--bg-card-solid);
  box-shadow: var(--shadow);
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-nav);
}

/* 桌面端：右侧粘性操作台，不遮挡左侧主舞台与保底进度 */
@include bp.up(md) {
  .draw__confirm {
    position: sticky;
    top: calc(var(--layout-pcnav-h) + var(--space-4));
    left: auto;
    right: auto;
    bottom: auto;
    transform: none;
    border-radius: var(--radius-xl);
    padding: var(--space-5);
    gap: var(--space-3);
  }
}

.draw__cost {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
}

.draw__cost-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.draw__cost-value {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.draw__reason {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.draw__free {
  font-size: var(--fx-xs);
  color: var(--accent);
}

.draw__error {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--danger);
}

.draw__overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-mask);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-6);
  background: var(--bg-glass);
  backdrop-filter: blur(10px);
}

.draw__spin {
  width: 48px;
  height: 48px;
  border: 3px solid var(--bg-3);
  border-top-color: var(--accent);
  border-radius: var(--radius-pill);
  animation: draw-spin 1s linear infinite;
}

.draw__overlay-text {
  font-size: var(--fx-md);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.draw__overlay-sub {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

@keyframes draw-spin {
  to {
    transform: rotate(360deg);
  }
}

/**
 * 移动端把底栏压扁（必须放在样式表末尾）。
 *
 * 实测原本 305px，占 844 高屏的 36%，把 UP 舞台整个盖住（抽卡页最常见的小屏问题）。
 * 压缩手段：收紧间距、隐藏"规则版本"副标题与"本次消耗"行——
 * 这两项信息与支付方式 chips 重复（chips 已写明「抽卡券×1 / 钻石×160」），
 * 按钮文案也带支付方式，所以小屏上删掉不损失决策信息。
 *
 * ★ 位置很关键：`.draw__cost` / `.draw__chooser-sub` 的基线规则定义在上面，
 *   同权重下后定义者胜；本块若写在它们前面会被覆盖（这里踩过一次）。
 */
@include bp.down(sm) {
  .draw__confirm {
    gap: var(--space-1-5);
    padding: var(--space-3) var(--space-4);
    padding-bottom: calc(var(--space-3) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  }

  .draw__chooser-sub,
  .draw__cost {
    display: none;
  }

  .draw__pays {
    gap: var(--space-1-5);
  }
}

.draw__summon-ring {
  position: relative;
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  box-shadow: var(--glow);
}

.draw__summon-glyph {
  position: absolute;
  font-size: var(--fx-xl);
  color: var(--accent);
}
</style>
