<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar :title="detail?.pool.name ?? '卡池详情'" :back="true" right-slot="公示" @back="back" @right="openOdds" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body has-tabbar detail__body" :class="{ 'is-mp': isMiniProgram }">
      <view class="page-content">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="这个卡池暂时没有内容"
          empty-action-text="返回列表"
          @retry="load"
        >
          <view v-if="detail" class="detail">
            <!-- 桌面：左主视觉+UP 横排 / 右抽取入口+保底，右侧粘性；移动：单列 + 吸底 CTA -->
            <view class="detail__hero">
              <!-- ① 主视觉 -->
              <view class="detail__stage">
                <UpStage :up5="detail.up5" :up4="detail.up4" :cards="pool.cards" @select="openCard" />
                <view v-if="detail.desc" class="detail__desc surface">
                  <text class="t-xs detail__desc-text">{{ detail.desc }}</text>
                </view>
              </view>

              <!-- ② 抽取入口 + 保底 -->
              <view class="detail__ops">
                <!-- 抽取入口置顶：用户来详情页只用得着一个动作 -->
                <view class="detail__draw surface">
                  <view class="detail__draw-head">
                    <text class="detail__draw-label">剩余时间</text>
                    <text class="num detail__draw-time">{{ remainText }}</text>
                  </view>
                  <text class="detail__cost">单抽 1 券 · 十连 10 券<text v-if="capabilities.diamond"> ｜ 钻石 {{ detail.costSingle }} / {{ detail.costTen }}</text></text>
                  <aichar-button type="primary" size="lg" :block="true" label="前往抽卡" @click="goDraw" />
                  <view class="detail__draw-foot">
                    <text v-if="detail.hasFree && detail.freeToday > 0" class="detail__draw-free">
                      ✧ 今日还有 {{ detail.freeToday }} 次免费单抽
                    </text>
                    <text class="detail__draw-tz">{{ detail.schedule.timezone }}</text>
                  </view>
                </view>

                <!-- 保底进度：5 星硬保底 + 间隔保底 + 「下次 5 星必为 UP」 -->
                <!-- 不传 poolName：页面标题已经是池名，进度条再带一遍只会把关键数字挤到换行 -->
                <aichar-pity-bar :pity="detail.pityProgress" />

                <!-- 规则信息：时区 / 规则版本 / 抽取上限；iOS 钻石提示仍由 capability 决定是否渲染 -->
                <view class="detail__meta surface">
                  <view class="detail__meta-row">
                    <text class="detail__meta-label">时间窗</text>
                    <text class="detail__meta-value num">{{ detail.schedule.timezone }}</text>
                  </view>
                  <view class="detail__meta-row">
                    <text class="detail__meta-label">规则版本</text>
                    <text class="detail__meta-value num">{{ detail.ruleVersion }}</text>
                  </view>
                  <view class="detail__meta-row">
                    <text class="detail__meta-label">抽取上限</text>
                    <text class="detail__meta-value num">
                      {{ detail.totalLimit > 0 ? `已抽 ${detail.usedCount}/${detail.totalLimit}` : '不限次数' }}
                    </text>
                  </view>
                  <view v-if="!capabilities.diamond" class="detail__warn">
                    <text class="detail__warn-text">
                      当前端不支持钻石购买虚拟道具（iOS 微信规则），可使用免费次数或抽卡券。
                    </text>
                  </view>
                </view>
              </view>
            </view>

            <aichar-button type="ghost" size="sm" label="查看卡池图鉴" @click="openAtlas" />
            <aichar-section-title
              title="卡池内容"
              :sub="`${ownedCount}/${pool.cards.length} 已获得 · 规则 ${detail.ruleVersion}`"
              more="概率公示"
              @more="openOdds"
            />
            <view class="detail__grid">
              <aichar-card-face
                v-for="item in pool.cards"
                :key="item.cardId"
                :card="{
                  cardId: item.cardId,
                  name: item.name,
                  title: item.title,
                  rarity: item.rarity,
                  style: item.style,
                  color: item.color,
                  image: item.thumbUrl,
                  isUp: item.isUp,
                }"
                :owned="item.isOwned"
                :previewable="isAtlasCard(item.cardId)"
                size="sm"
                @click="openCard"
              />
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <!-- ④ 移动端吸底抽取条：滚动到卡池内容底部时仍能一键抽卡 -->
    <view v-if="detail" class="detail__sticky" :class="{ 'is-mp': isMiniProgram }">
      <view class="detail__sticky-info">
        <text class="detail__sticky-label">{{ detail.hasFree && detail.freeToday > 0 ? '今日免费可用' : remainText }}</text>
        <text class="num detail__sticky-value">单抽 1 券 · 十连 10 券</text>
      </view>
      <aichar-button type="primary" size="lg" label="前往抽卡" @click="goDraw" />
    </view>

    <aichar-tab-bar current="pool" @change="onTab" />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 4 · 卡池详情（02 §1.7 pool/detail）
 */
import { computed, onBeforeUnmount, onMounted, watch, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'

import { getPlatform } from '@aichar/platform'
import { type PayCapabilities } from '@aichar/shared/domain'
import UpStage from '@/components/UpStage.vue'
import { atlasPath, isAtlasCard, poolCardPath } from '@/components/archiveLayers'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { currentPage } from '@/composables/sessionRecovery'
import { useTheme } from '@/composables/useTheme'
import { usePoolStore } from '@/stores/pool'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const pool = usePoolStore()
const user = useUserStore()
const { rootClass } = useTheme()

const detail = computed(() => pool.detail)
const capabilities = computed<PayCapabilities>(() => platform.pay.getPayCapabilities())
/** 小程序走原生 tabBar：fixed 元素的视口已扣掉 tabBar，吸底条不能再叠一层 tabBar 高度 */
const isMiniProgram = computed<boolean>(() => platform.capabilities.name === 'mp-weixin')

const errorText = ref<string>('')
const remain = ref<number>(0)
let timer: ReturnType<typeof setInterval> | null = null

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!detail.value) return 'loading'
  return pool.cards.length > 0 ? 'ready' : 'empty'
})

const ownedCount = computed<number>(() => pool.cards.filter((item) => item.isOwned).length)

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

let loadingOrigin = ''
async function load(): Promise<void> {
  const origin = currentPage()
  if (origin && origin.split('?')[0] !== '/pages/pool/detail') return
  if (origin && origin === loadingOrigin) return
  errorText.value = ''
  const { code } = readRouteQuery()
  if (!code) {
    errorText.value = '缺少卡池参数'
    return
  }
  loadingOrigin = origin
  try {
    const next = await pool.loadDetail(code)
    if (currentPage() !== origin) return
    await pool.loadCards(code, true)
    if (currentPage() !== origin) return
    startTicker(next.pool.remainSeconds)
    if (user.isLoggedIn) await user.refreshWallet()
  } catch (err) {
    if (currentPage() === origin) errorText.value = err instanceof Error && err.message ? err.message : '加载卡池详情失败'
  } finally { if (loadingOrigin === origin) loadingOrigin = '' }
}

function goDraw(): void {
  const current = detail.value
  if (!current) return
  platform.router.to(`/pages/draw/index?code=${encodeURIComponent(current.pool.code)}`)
}

function openOdds(): void {
  const current = detail.value
  platform.router.to(`/pages/compliance/odds?code=${encodeURIComponent(current?.pool.code ?? '')}`)
}

function openCard(cardId: string): void {
  const owned = pool.cards.some(item => item.cardId === cardId && item.isOwned)
  platform.router.to(owned ? `/pages/collection/detail?cardId=${encodeURIComponent(cardId)}` : poolCardPath(cardId))
}

function openAtlas() { platform.router.to(atlasPath) }

function back(): void {
  platform.router.back()
}

function onTab(id: string): void {
  if (id === 'pool') return
  if (id === 'collection') platform.router.switchTab('/pages/collection/index')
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

function reload(): void {
  void load()
}

function onHashChange(): void {
  reload()
}

onMounted(() => {
  if (typeof window !== 'undefined') window.addEventListener('hashchange', onHashChange)
  reload()
})
bindRouteQueryReload(reload)
onShow(reload)
watch(
  () => readRouteQuery().code,
  (code, prev) => {
    if (code && code !== prev) reload()
  },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('hashchange', onHashChange)
  if (timer) clearInterval(timer)
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.detail {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.detail__hero {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.detail__stage {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.detail__desc {
  padding: var(--space-3) var(--space-4);
}

.detail__desc-text {
  display: block;
  line-height: var(--lh-loose);
}

.detail__ops {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.detail__draw {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-color: var(--line-2);
}

.detail__draw-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
}

.detail__draw-label {
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.detail__draw-time {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.detail__draw-foot {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
}

.detail__draw-free {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.detail__draw-tz {
  margin-left: auto;
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.detail__meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
}

.detail__meta-row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.detail__meta-label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.detail__meta-value {
  font-size: var(--fx-xs);
  color: var(--text-2);
  text-align: right;
}

.detail__warn {
  margin-top: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
}

.detail__warn-text {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--warning);
}

/* 卡池内容网格 */
.detail__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
}

/**
 * 与图鉴页同一套"未获得"处理：保持剪影，但不让「未收录」三个字压住卡面圣徽；
 * UP 角标与图鉴页的 NEW 角标共用同一套描边几何，跨页看是同一个组件。
 */
.detail__grid :deep(.aichar-face__lock-pill) {
  display: none;
}
.detail__grid :deep(.is-previewable .aichar-face__lock-pill) {
  display: block; top: 4px; left: 4px; transform: none;
}

.detail__grid :deep(.aichar-face__up) {
  /* 与图鉴页 NEW 角标同基线：补上 CardFace 的内边距 */
  top: calc(var(--space-2) + var(--space-1));
  left: calc(var(--space-1) + var(--space-1));
  z-index: 4;
  padding: 1px var(--space-1-5);
  border-radius: var(--radius-xs);
  border: var(--border-hairline) solid var(--rarity-5);
  background: var(--rarity-5-soft);
  box-shadow: none;
  letter-spacing: 0.06em;
}

.detail__grid :deep(.aichar-face__up-text) {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--rarity-5);
}

/* 分区标题的发光条让位给 CTA 的主光晕（每屏 ≤2 个强调发光） */
.detail :deep(.aichar-section-title__bar) {
  box-shadow: none;
}

/**
 * 吸底抽取条：移动端专属。
 * bottom 需要叠在自绘 TabBar 之上，并带 env() 安全区；小程序走原生 tabBar，
 * fixed 元素的可视区已扣掉它，所以 MP 分支把 bottom 归零。
 */
.detail__sticky {
  position: fixed;
  left: 0;
  right: 0;
  bottom: calc(var(--layout-tabbar-h) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-sticky);
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2-5) var(--space-4);
  background: var(--bg-tab);
  border-top: var(--border-hairline) solid var(--line);
  box-shadow: var(--shadow);
}

/* 小程序：原生 tabBar 已占掉底部，吸底条直接贴底，不再叠 --layout-tabbar-h */
.detail__sticky.is-mp {
  bottom: 0;
}

.detail__sticky-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.detail__sticky-label {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.detail__sticky-value {
  overflow: hidden;
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 吸底条只在移动/平板出现（< md 都没有鼠标） */
@include bp.down(md) {
  .detail__body {
    padding-bottom: calc(var(--layout-tabbar-h) + env(safe-area-inset-bottom, 0px) + 76px);
  }

  .detail__body.is-mp {
    padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 84px);
  }

  /* 吸底条已经承担了 CTA 与倒计时，详情里的抽取卡在移动端收起，避免重复入口 */
  .detail__draw {
    display: none;
  }
}

@include bp.up(md) {
  .detail__sticky {
    display: none;
  }
}

@include bp.up(sm) {
  .detail__grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-3);
  }
}

@include bp.up(md) {
  .detail__hero {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(300px, 0.85fr);
    gap: var(--space-5);
    align-items: start;
  }

  .detail__ops {
    position: sticky;
    top: calc(var(--layout-pcnav-h) + var(--space-4));
  }

  .detail__grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: var(--space-3);
  }
}
.detail__cost {display:block;margin:8px 0 12px;color:var(--text-2);font-size:13px}
</style>
