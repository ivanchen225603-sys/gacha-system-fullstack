<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="抽取结果" :back="true" right-slot="记录" @back="back" @right="goHistory" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body" :class="{ 'result--settled': gridSettled }">
      <view class="page-content">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="没有找到这次抽取结果"
          empty-action-text="返回卡池"
          @retry="load"
        >
          <!-- 演出保持服务端抽取顺序，结果总览按稀有度整理。 -->
          <RevealStage
            v-if="view && showStage"
            :key="revealKey"
            :cards="view.cards"
            :audible="pageVisible"
            :pool-name="view.poolName"
            :reduce-motion="reduceMotion"
            :showcase="isShowcase"
            :start-index="startIndex"
            @done="onRevealDone"
            @inspect="openCard"
          />

          <view v-else-if="view" class="result">
            <!-- ② 摘要：稀有度计数 + 保底触发 + 实际支付（全部由服务端结果聚合） -->
            <view class="result__banner surface">
              <view class="result__head">
                <view class="result__head-main">
                  <text class="result__pool">{{ view.poolName }}</text>
                  <text class="result__sub">{{ view.times === 10 ? '十连' : '单抽' }} · {{ payText }}</text>
                </view>
                <text v-if="timeText" class="result__time num">{{ timeText }}</text>
              </view>

              <view v-if="!isShowcase && (firstSaint || allRepeated)" class="result__collection">
                <view><text class="result__collection-title">{{ firstSaint ? '首次收录 · ' + firstSaint.name : trialStep ? '再次获得 · 艾奥罗斯' : '本次均为已收录角色' }}</text>
                <text v-if="firstSaint" class="result__collection-sub">{{ firstSaint.title }} · 已收入收藏册</text></view>
                <button v-if="firstSaint || trialStep" @click="seeAlbum">{{ trialStep || firstSaint?.cardId === 'c5_01' ? '查看射手宫' : '查看收藏册' }} ›</button>
                <button v-else @click="platform.router.to('/pages/collection/convert')">查看可转化余卡 ›</button>
              </view>
              <view class="result__summary">
                <aichar-tag v-for="item in summaryTags" :key="item.text" :text="item.text" :tone="item.tone" size="sm" />
              </view>
              <aichar-button v-if="isShowcase && resumeIndex != null && !reduceMotion" type="primary" size="sm" :label="'继续揭晓第 ' + (resumeIndex + 1) + ' 张'" @click="continueShowcase" />
            </view>

            <!-- ③ 结果网格：移动端采用 2+2+3+3 无空位十连排布，桌面端保持 5×2 整齐网格 -->
            <view v-if="view.times === 10" class="result__grid result__grid--ten" :style="resultStyle">
              <view
                v-for="(card, idx) in sortedCards"
                :key="card.seq"
                :id="'result-slot-' + card.seq"
                class="result__cell"
                :class="[`result__cell--r${card.rarity}`, { 'result__cell--animated': !gridSettled }]"
                :style="{ '--enter-delay': `${idx * 55}ms` }"
              >
                <aichar-card-face
                  :card="faceOf(card)"
                  :new-flag="card.isNew"
                  size="sm"
                  @click="openFromSlot(card)"
                />
              </view>
            </view>

            <view v-else class="result__single">
              <view
                v-for="card in sortedCards"
                :key="card.seq"
                :id="'result-slot-' + card.seq"
                class="result__single-card"
                :class="`result__cell--r${card.rarity}`"
              >
                <aichar-card-face
                  :card="faceOf(card)"
                  :new-flag="card.isNew"
                  size="lg"
                  @click="openFromSlot(card)"
                />
              </view>
            </view>

            <!-- ④ 保底变化：抽完立刻看到"离下次 5 星还差几抽"，比只给一张卡更有价值 -->
            <aichar-pity-bar v-if="view.pity" :pity="view.pity" :pool-name="view.poolName" />

            <!-- ⑤ 出口：保底距离决策提示 + 分层双行操作区 -->
            <view v-if="pityHintText" class="result__pity-hint">
              <text class="result__pity-hint-text">{{ pityHintText }}</text>
            </view>
            <view class="result__acts">
              <view class="result__primary-row">
                <view class="result__replay-btn" hover-class="is-pressed" role="button" @click="replayReveal">
                  <text class="result__replay">再看一次演出</text>
                </view>
                <view v-if="canDrawAgain" class="result__again-wrap">
                  <aichar-button
                    type="primary"
                    size="lg"
                    :block="true"
                    label="再抽一次"
                    @click="drawAgain"
                  />
                </view>
              </view>
              <view class="result__side">
                <view class="result__side-btn" hover-class="is-pressed" role="button" @click="goPool">
                  <text class="result__side-label">返回卡池</text>
                </view>
                <view v-if="canShare" class="result__side-btn" hover-class="is-pressed" role="button" @click="share">
                  <text class="result__side-label">分享</text>
                </view>
                <view class="result__side-btn" hover-class="is-pressed" role="button" @click="goHistory">
                  <text class="result__side-label">记录</text>
                </view>
              </view>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <!-- ⑥ 理性消费提示：文案与出口全部来自 U06 的 consumeWarn -->
    <DrawWarnModal :visible="warnVisible" :warn="view?.warn ?? null" @action="onWarnAction" />
    <CardFlight v-if="flight" v-bind="flight" />
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 6 · 结果总览（02 §6.1.3 draw/result，分包 draw）
 */
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import {
  type CardFaceData,
} from '@aichar/ui'
import { getPlatform } from '@aichar/platform'
import { formatDateTime } from '@aichar/shared/format'
import { PAY_TYPE_LABEL, RARITY, type PayType } from '@aichar/shared/types'
import type { ConsumeWarn, DrawPity, DrawnCard } from '@aichar/shared/schema'
import { fetchDrawBatch } from '@/api'
import DrawWarnModal from '@/components/draw/DrawWarnModal.vue'
import CardFlight from '@/components/CardFlight.vue'
import { cardBox, rememberCard, useCardFlight, type CardBox, type CardOrigin } from '@/composables/useCardFlight'
import { atlasPath, isAtlasCard, poolCardPath } from '@/components/archiveLayers'
import { doubleGoldBatch, doubleGoldCards, doubleGoldTitle, showcaseCardKey } from '@/components/draw/doubleGold'
import RevealStage from '@/components/draw/RevealStage.vue'
import { prepareDrawSound } from '@/components/draw/gachaAudio'
import { pityTriggerLabel } from '@/components/draw/pityLabels'
import { bindRouteQueryReload, readRoutePath, readRouteQuery } from '@/composables/useRouteQuery'
import { useGridLayout } from '@/composables/useGridLayout'
import { useTheme } from '@/composables/useTheme'
import { useDrawStore } from '@/stores/draw'
import { usePoolStore } from '@/stores/pool'

interface ResultView {
  batchId: string
  poolId: string
  poolName: string
  times: 1 | 10
  payType: PayType | null
  costAmount: number
  cards: DrawnCard[]
  pity: DrawPity | null
  createdAt: number | null
  warn: ConsumeWarn | null
}

interface SummaryTag {
  text: string
  tone: 'new' | 'up' | 'limited' | 'info'
}

const platform = getPlatform()
const draw = useDrawStore()
const pool = usePoolStore()
const { rootClass, reduceMotion } = useTheme()
const { resultStyle } = useGridLayout()

const canShare = computed<boolean>(() => platform.capabilities.canShare)

const view = ref<ResultView | null>(null)
const isShowcase = computed(() => view.value?.batchId === doubleGoldBatch)
const trialStep = computed(() => view.value?.batchId === 'album-archer-first' ? 1 : view.value?.batchId === 'album-archer-repeat' ? 2 : 0)
const firstSaint = computed(() => sortedCards.value.find(card => card.isNew && isAtlasCard(card.cardId)))
const allRepeated = computed(() => !!view.value?.cards.length && view.value.cards.every(card => !card.isNew))
function seeAlbum() {
  const id = firstSaint.value?.cardId ?? 'c5_01'
  const url = atlasPath + '?focus=' + encodeURIComponent(id)
  if (trialStep.value) uni.redirectTo({url:url + '&trial=' + trialStep.value})
  else platform.router.to(url)
}
const startIndex = ref(0)
const resumeIndex = ref<number>()
let closeStageOnHide = false
const errorText = ref<string>('')
const showStage = ref<boolean>(false)
const pageVisible = ref(true)
const revealKey = ref<number>(0)
const warnVisible = ref<boolean>(false)
const queryCode = ref<string>('')

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!view.value) return 'loading'
  return view.value.cards.length > 0 ? 'ready' : 'empty'
})

/** 总览将高稀有度角色集中，方便打开详情。 */
const sortedCards = computed<DrawnCard[]>(() => {
  const list = [...(view.value?.cards ?? [])]
  if (list.length <= 1) return list
  return list.sort((a, b) => {
    if (b.rarity !== a.rarity) return b.rarity - a.rarity
    const upDiff = (b.isUp ? 1 : 0) - (a.isUp ? 1 : 0)
    if (upDiff !== 0) return upDiff
    return a.seq - b.seq
  })
})

const timeText = computed<string>(() => (view.value?.createdAt ? formatDateTime(view.value.createdAt) : ''))

const payText = computed<string>(() => {
  const current = view.value
  if (!current) return ''
  if (trialStep.value) return '独立样册 · 免费体验'
  if (current.payType == null) return '演出预览 · 可重复播放'
  const label = PAY_TYPE_LABEL[current.payType] ?? ''
  return current.costAmount > 0 ? `${label} ×${current.costAmount}` : label
})

const canDrawAgain = computed<boolean>(() => !isShowcase.value && queryCode.value.length > 0)

const pityHintText = computed<string>(() => {
  const pity = view.value?.pity
  if (!pity) return ''
  if (pity.closed) return '本卡池抽取次数已达上限'
  const leftHard = Math.max(0, pity.hardAt - pity.sinceLastSsr)
  const upTip = pity.upReady ? ' · 下次 5★ 必出当期 UP' : ''
  if (pity.softActive) {
    return `✦ 已进入软保底概率爬升区间 · 距硬保底还差 ${leftHard} 抽${upTip}`
  }
  return `距 5★ 硬保底还差 ${leftHard} 抽${upTip}`
})

const summaryTags = computed<SummaryTag[]>(() => {
  const current = view.value
  if (!current) return []
  const tags: SummaryTag[] = []
  const five = current.cards.filter((card) => card.rarity === RARITY.SSR).length
  const four = current.cards.filter((card) => card.rarity === RARITY.SR).length
  const three = current.cards.filter((card) => card.rarity === RARITY.R).length
  const two = current.cards.filter((card) => card.rarity === RARITY.N).length
  const upCount = current.cards.filter((card) => card.isUp).length
  const newCount = current.cards.filter((card) => card.isNew).length

  if (five > 0) tags.push({ text: `5 星 ×${five}`, tone: 'up' })
  if (four > 0) tags.push({ text: `4 星 ×${four}`, tone: 'info' })
  if (three > 0) tags.push({ text: `3 星 ×${three}`, tone: 'info' })
  if (two > 0) tags.push({ text: `2 星 ×${two}`, tone: 'info' })
  if (upCount > 0) tags.push({ text: `UP ×${upCount}`, tone: 'up' })
  if (newCount > 0) tags.push({ text: `新获得 ×${newCount}`, tone: 'new' })

  const triggered = new Set<string>()
  for (const card of current.cards) {
    if (!card.isPityTriggered) continue
    const label = pityTriggerLabel(card.pityType)
    if (label) triggered.add(label)
  }
  for (const label of triggered) tags.push({ text: `触发${label}`, tone: 'limited' })

  if (tags.length === 0) tags.push({ text: '普通抽取结果', tone: 'info' })
  return tags
})

function faceOf(card: DrawnCard): CardFaceData {
  return {
    cardId: card.cardId,
    name: card.name,
    title: card.title,
    rarity: card.rarity,
    style: card.style,
    color: card.color,
    image: card.imageUrl || card.thumbUrl || '',
    isUp: card.isUp,
  }
}

async function resolvePoolName(code: string): Promise<string> {
  if (!code) return ''
  if (pool.detail?.pool.code === code) return pool.detail.pool.name
  try {
    const next = await pool.loadDetail(code)
    return next.pool.name
  } catch (err) {
    return ''
  }
}

function matchesLive(batchId: string, requestId: string): boolean {
  const live = draw.result
  if (!live) return false
  if (requestId) return draw.requestId === requestId
  if (batchId) return live.batchId === batchId
  return false
}

const gridSettled = ref(false)
let loadedKey = ''

function routeKey(): string {
  const query = readRouteQuery()
  return `${query.batchId ?? ''}|${query.requestId ?? ''}|${query.code ?? ''}`
}

async function load(): Promise<void> {
  const path = readRoutePath()
  if (path && path !== '/pages/draw/result') return
  errorText.value = ''
  const query = readRouteQuery()
  queryCode.value = query.code ?? ''
  const queryBatchId = query.batchId ?? ''
  const queryRequestId = query.requestId ?? ''
  const key = `${queryBatchId}|${queryRequestId}|${queryCode.value}`
  if (key && key === loadedKey && view.value) return
  gridSettled.value = false
  loadedKey = key
  startIndex.value = 0
  resumeIndex.value = undefined
  closeStageOnHide = false
  if (queryBatchId === 'album-archer-first' || queryBatchId === 'album-archer-repeat') {
    const archer = doubleGoldCards()[0]!
    view.value = {batchId:queryBatchId,poolId:'',poolName:'射手宫 · 收录体验',times:1,payType:null,
      costAmount:0,cards:[{...archer,isNew:queryBatchId === 'album-archer-first'}],pity:null,createdAt:null,warn:null}
    showStage.value = !reduceMotion.value
    warnVisible.value = false
    return
  }
  if (queryBatchId === doubleGoldBatch) {
    view.value = {
      batchId: doubleGoldBatch, poolId: '', poolName: doubleGoldTitle, times: 10,
      payType: null, costAmount: 0, cards: doubleGoldCards(), pity: null, createdAt: null, warn: null,
    }
    warnVisible.value = false
    showStage.value = query.overview !== '1' && !reduceMotion.value
    return
  }

  if (draw.result && matchesLive(queryBatchId, queryRequestId)) {
    const live = draw.result
    const poolName = await resolvePoolName(queryCode.value)
    if (loadedKey !== key) return
    view.value = {
      batchId: live.batchId,
      poolId: live.poolId,
      poolName,
      times: live.times,
      payType: live.payType,
      costAmount: live.costAmount,
      cards: live.cards,
      pity: live.pity,
      createdAt: live.createdAt,
      warn: live.consumeWarn,
    }
    showStage.value = draw.phase === 'revealing' && !reduceMotion.value
    warnVisible.value = !showStage.value && live.consumeWarn != null
    if (!showStage.value) draw.markRevealed()
    return
  }

  if (!queryBatchId) {
    errorText.value = '缺少批次参数，无法还原这次抽取'
    return
  }
  try {
    const batch = await fetchDrawBatch(queryBatchId)
    if (loadedKey !== key) return
    view.value = {
      batchId: batch.batchId,
      poolId: batch.poolId,
      poolName: batch.poolName,
      times: batch.times,
      payType: batch.payType,
      costAmount: batch.costAmount,
      cards: batch.cards,
      pity: batch.pity,
      createdAt: batch.createdAt,
      warn: null,
    }
    showStage.value = false
  } catch (err) {
    if (loadedKey === key) errorText.value = err instanceof Error && err.message ? err.message : '加载抽取结果失败'
  }
}

function onRevealDone(): void {
  gridSettled.value = false
  showStage.value = false
  resumeIndex.value = undefined
  if (!isShowcase.value) draw.markRevealed()
  if (view.value?.warn) {
    warnVisible.value = true
  }
}

function onWarnAction(key: string): void {
  warnVisible.value = false
  if (key === 'stats') {
    platform.router.to('/pages/history/stats')
    return
  }
  if (key === 'rest') {
    goPool()
    return
  }
  if (key === 'continue') drawAgain()
}

function replayReveal(): void {
  if (!view.value || reduceMotion.value) {
    platform.toast.show('已开启减弱动画，不再播放演出', { tone: 'info' })
    return
  }
  prepareDrawSound()
  startIndex.value = 0
  resumeIndex.value = undefined
  revealKey.value += 1
  showStage.value = true
}

function continueShowcase() {
  if (resumeIndex.value == null || reduceMotion.value) return
  prepareDrawSound()
  startIndex.value = resumeIndex.value
  resumeIndex.value = undefined
  revealKey.value += 1
  showStage.value = true
}

function onResultKey(event: KeyboardEvent): void {
  if (readRoutePath() !== '/pages/draw/result') return
  if (event.key === 'r' || event.key === 'R') {
    if (!showStage.value) replayReveal()
  }
}

function drawAgain(): void {
  const current = view.value
  if (!current || !queryCode.value) return
  platform.router.replace(
    `/pages/draw/index?code=${encodeURIComponent(queryCode.value)}&times=${current.times}&payType=${current.payType}`,
  )
}

async function share(): Promise<void> {
  const current = view.value
  if (!current) return
  const title = `${current.poolName} · ${current.times === 10 ? '十连' : '单抽'}结果`
  const outcome = await platform.share.share({
    title,
    path: `/pages/draw/result?batchId=${encodeURIComponent(current.batchId)}`,
  })
  if (outcome === 'shared') platform.toast.show('已发起分享', { tone: 'success' })
  else if (outcome === 'copied') platform.toast.show('链接已复制', { tone: 'success' })
  else platform.toast.show('当前端不支持分享', { tone: 'info' })
}

const resultPage = getCurrentInstance()!.proxy!
const { flight, play, clear: clearFlight } = useCardFlight()
let returnSlot: { origin: CardOrigin; selector: string; batch: string } | undefined
let openingSlot = false

async function openFromSlot(card: DrawnCard, revealSource?: CardBox) {
  if (openingSlot) return
  openingSlot = true
  clearFlight()
  returnSlot = undefined
  try {
    const selector = '#result-slot-' + card.seq
    const image = card.imageUrl || card.thumbUrl || ''
    const box = !reduceMotion.value && image ? revealSource ?? await slotBox(selector) : undefined
    const id = isShowcase.value ? showcaseCardKey(card.cardId) : card.cardId
    let path = trialStep.value ? poolCardPath(id) + '&trial=preview' : '/pages/collection/detail?cardId=' + encodeURIComponent(id)
    if (box && view.value) {
      const origin = rememberCard(card.cardId, image, box)
      returnSlot = { origin, selector, batch: view.value.batchId }
      path += '&entry=' + encodeURIComponent(origin.key)
    } else if (!trialStep.value) {
      path += '&from=result'
    }
    gridSettled.value = true
    // Use uni's page-stack navigation for the shared card flight on H5 too.
    // A raw Vue Router push can change the URL while retaining a previous uni page.
    // #ifdef H5
    uni.navigateTo({ url: path })
    // #endif
    // #ifndef H5
    platform.router.to(path)
    // #endif
  } finally {
    openingSlot = false
  }
}

async function slotBox(selector: string) {
  // Native component isolation can restrict measurement to the cell itself.
  return (await cardBox(resultPage, selector + ' .aichar-art__stage')) ?? (await cardBox(resultPage, selector))
}

async function returnToSlot() {
  const slot = returnSlot
  if (!slot?.origin.hero || slot.batch !== view.value?.batchId) return
  gridSettled.value = true
  returnSlot = undefined
  if (reduceMotion.value) return
  await nextTick()
  // H5 restores the previous page scroll after Vue's first render on history back.
  // Measure in viewport coordinates once that restored position has been painted.
  // #ifdef H5
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  // #endif
  const box = await slotBox(slot.selector)
  if (box) play(slot.origin.image, slot.origin.hero, box, true)
}
function openCard(card: DrawnCard, source?: CardBox): void {
  if (trialStep.value) { platform.router.to(poolCardPath(card.cardId) + '&trial=preview'); return }
  if (isShowcase.value) {
    resumeIndex.value = card.seq < view.value!.times ? card.seq : undefined
    closeStageOnHide = true
    void openFromSlot(card, source)
    return
  }
  platform.router.to(`/pages/collection/detail?cardId=${encodeURIComponent(card.cardId)}&from=reveal`)
}

function goHistory(): void {
  platform.router.to('/pages/history/index')
}

function goPool(): void {
  platform.router.switchTab('/pages/pool/index')
}

function pageStackDepth(): number {
  try {
    const globalFn = (globalThis as { getCurrentPages?: () => Array<unknown> }).getCurrentPages
    if (typeof globalFn !== 'function') return 0
    const pages = globalFn()
    return Array.isArray(pages) ? pages.length : 0
  } catch {
    return 0
  }
}

function back(): void {
  if (pageStackDepth() > 1) {
    platform.router.back()
    return
  }
  goPool()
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

bindRouteQueryReload(() => { void load() })
onHide(() => {
  pageVisible.value = false
  if (!closeStageOnHide) return
  closeStageOnHide = false
  showStage.value = false
})
onShow(() => {
  pageVisible.value = true
  void load().then(returnToSlot)
})

watch(routeKey, () => {
  void load()
})

onMounted(() => {
  void load()
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onResultKey)
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onResultKey)
  }
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.result {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.result__collection {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 0;border-block:1px solid var(--line)}
.result__collection-title {display:block;font:700 clamp(19px,3vw,30px) "Songti SC",SimSun,serif}
.result__collection-sub {display:block;color:var(--text-2);margin-top:4px;font-size:13px}
.result__collection button {background:var(--bg-2);color:var(--accent);margin:0;font-size:14px;padding:4px 14px}
.result__cell :deep(.aichar-face) {padding:0;overflow:hidden;gap:0}
.result__cell :deep(.aichar-face__art-wrap),.result__cell :deep(.aichar-art),.result__cell :deep(.aichar-art__stage) {width:100%;max-width:100%}
.result__cell :deep(.aichar-art__stage) {height:auto;aspect-ratio:3/4}
.result__cell :deep(.aichar-face__meta) {padding:8px 3px}
.result__banner {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
}

.result__head {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.result__head-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.result__pool {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.result__sub {
  font-size: var(--fx-xs);
  color: var(--text-2);
}

.result__time {
  font-size: var(--fx-xs);
  color: var(--text-3);
  white-space: nowrap;
}

.result__summary {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.result__grid {
  width: 100%;
}

/* 移动端十连采用 6 栏网格：前 4 张高星卡每行 2 张（span 3），后 6 张每行 3 张（span 2），2+2+3+3=10 严丝合缝无空位 */
@include bp.down(sm) {
  .result__grid--ten {
    grid-template-columns: repeat(6, minmax(0, 1fr)) !important;
  }

  .result__grid--ten > .result__cell:nth-child(-n + 4) {
    grid-column: span 3;
  }

  .result__grid--ten > .result__cell:nth-child(n + 5) {
    grid-column: span 2;
  }
}

.result__cell {
  border-radius: var(--radius-md);
  transition: transform var(--dur-fast) var(--ease-out);
  min-width: 0;
}

.result__cell--r5 {
  border-radius: var(--radius-md);
  box-shadow: var(--glow-5);
}

.result__cell--r4 {
  border-radius: var(--radius-md);
  box-shadow: var(--glow-4);
}

.result__single {
  display: flex;
  flex-direction: row;
  justify-content: center;
  padding: var(--space-2) 0;
}

.result__single-card {
  width: min(240px, 75%);
}

/* 双层主次操作栏：第一行主操作（再看一次演出 + 再抽一次），第二行辅操作（返回卡池 / 分享 / 记录），绝不折行 */
.result__acts {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
  margin-top: var(--space-2);
}

.result__primary-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2-5);
  align-items: stretch;
}

.result__replay-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--accent-soft);
  border: 1px solid var(--line-2);
  cursor: pointer;
  user-select: none;
  transition:
    transform var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.result__replay-btn:only-child {
  grid-column: span 2;
}

.result__again-wrap {
  min-width: 0;
}

.result__replay {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
  white-space: nowrap;
}

.result__side {
  display: flex;
  flex-direction: row;
  gap: var(--space-2);
}

.result__side-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: var(--space-1-5);
  height: 42px;
  padding: 0 var(--space-2);
  box-sizing: border-box;
  border: 1px solid var(--line-2);
  border-radius: var(--radius-md);
  background: var(--bg-input);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .result__side-btn:hover,
  .result__replay-btn:hover {
    background: var(--bg-hover);
    border-color: var(--accent);
  }
}

.result__side-btn.is-pressed,
.result__side-btn:active,
.result__replay-btn.is-pressed,
.result__replay-btn:active {
  transform: scale(0.98);
}

.result__side-label {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  white-space: nowrap;
}

.page-body.result--settled {
  animation: none;
}

.result__cell--animated {
  animation: result-card-in 0.36s var(--ease-out) var(--enter-delay, 0ms) both;
}

.result__pity-hint {
  display: flex;
  justify-content: center;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--bg-2);
  border: 1px solid var(--line-1);
}

.result__pity-hint-text {
  font-size: var(--fx-xs);
  color: var(--text-2);
  text-align: center;
}

@keyframes result-card-in {
  from { opacity: 0; transform: translateY(12px) scale(0.9); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
</style>
