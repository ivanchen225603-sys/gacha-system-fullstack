<template>
  <view class="page-root" :class="rootClass">
    <aichar-pc-nav current="pool" @change="onPCNav" />
    <aichar-async-state :state="asyncState" :error="errorText" empty-text="当前没有可展示的卡池" empty-action-text="刷新" @retry="load">
      <view v-if="selectedPool" class="season">
        <image class="season__sky" :src="mediaUrl('/static/observatory/wide.webp')" mode="aspectFill" />
        <view class="season__art"><image :src="mediaUrl(featuredArt)" mode="aspectFill" /></view>
        <view class="season__veil" />
        <view class="season__bar"><text class="season__brand">圣 域</text>
          <picker :range="poolNames" :value="selectedIndex" @change="pickPool"><view class="season__picker">全部卡池 ﹀</view></picker>
        </view>
        <view class="season__copy">
          <text class="season__eyebrow">{{ selectedPool.typeLabel }} · {{ stageTimeText(selectedPool) }}</text>
          <text class="season__title">{{ featured?.name || selectedPool.name }}</text>
          <text class="season__pool">{{ featured ? selectedPool.name : selectedPool.tagline }}</text>
          <view class="season__actions">
            <button class="season__primary" @click="openPool(selectedPool.code)">查看本期卡池 ›</button>
            <button class="season__secondary" @click="go(atlasPath)">圣衣收藏册 <text v-if="inventory">{{ goldCount }}/12</text> ›</button>
          </view>
        </view>
      </view>
    </aichar-async-state>
    <view class="page-body has-tabbar">
      <view class="page-content">
        <WalletChips v-if="user.wallet" :diamond="user.diamond" :ticket="user.ticket" :free="user.freeToday" />
        <view v-if="selectedPool?.upPreview.length" class="cast">
          <view class="cast-heading"><text class="section-label">本期圣斗士</text>
            <button v-if="selectedPool.displayStatus === 'on'" @click="enterDraw(selectedPool)">{{ primaryCtaText(selectedPool) }} ›</button></view>
          <view class="cast-list"><button v-for="up in selectedPool.upPreview" :key="up.cardId" class="cast-item" @click="go(poolCardPath(up.cardId))">
            <image :src="mediaUrl(up.thumbUrl)" mode="aspectFill" /><view><text>{{ up.name }}</text><text class="cast-rarity">{{ up.rarity }} 星</text></view>
          </button></view>
        </view>
        <view class="pool-links">
          <button v-if="!selectedPool" @click="go(atlasPath)">圣衣收藏册 ›</button>
          <button @click="go(doubleGoldPath)">双金十连体验 ›</button>
          <button @click="go('/pages/resource/tasks')">任务</button>
          <button @click="go('/pages/history/index')">召唤记录</button>
          <button @click="go('/pages/compliance/odds')">概率公示</button>
        </view>
      </view>
    </view>
    <aichar-tab-bar current="pool" @change="onTab" />
  </view>
</template>


<script setup lang="ts">
/**
 * 页 3 · 卡池主舞台（对标主流沉浸式大画幅抽卡界面）
 */
import { computed, onMounted, ref, watch } from 'vue'

import { useAlbumInventory } from '@/composables/useAlbumInventory'
import { atlasPath, poolCardPath } from '@/components/archiveLayers'
import { doubleGoldPath } from '@/components/draw/doubleGold'
import { prepareDrawSound } from '@/components/draw/gachaAudio'
import WalletChips from '@/components/WalletChips.vue'
import { getPlatform, mediaUrl } from '@aichar/platform'
import { formatDateTime } from '@aichar/shared/format'
import type { PoolSummary } from '@/api'
import { useTheme } from '@/composables/useTheme'
import { usePoolStore } from '@/stores/pool'
import { useUserStore } from '@/stores/user'

const { cards: inventory, goldCount } = useAlbumInventory()
const platform = getPlatform()
const pool = usePoolStore()
const user = useUserStore()
const { rootClass } = useTheme()

const errorText = ref<string>('')
const selectedId = ref<string>('')

const allPools = computed<PoolSummary[]>(() => [
  ...pool.activePools,
  ...pool.upcomingPools,
  ...pool.endedPools,
  ...(pool.list?.closed ?? []),
])

const selectedPool = computed<PoolSummary | null>(
  () => allPools.value.find((p) => p.id === selectedId.value) ?? allPools.value[0] ?? null,
)

watch(
  allPools,
  (list) => {
    if (!selectedId.value && list.length > 0) {
      selectedId.value = (list.find(item => item.type === 2 && item.displayStatus === 'on') ?? list[0]!).id
    }
  },
  { immediate: true },
)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!pool.list) return 'loading'
  return allPools.value.length > 0 ? 'ready' : 'empty'
})

const poolNames = computed(() => allPools.value.map(item => item.name + ' · ' + stageTimeText(item)))
const selectedIndex = computed(() => Math.max(0, allPools.value.findIndex(item => item.id === selectedPool.value?.id)))
const featured = computed(() => selectedPool.value?.upPreview[0])
const featuredArt = computed(() => featured.value?.thumbUrl || selectedPool.value?.coverUrl || '/static/observatory/home.webp')

function pickPool(event: { detail: { value: string | number } }): void {
  const item = allPools.value[Number(event.detail.value)]
  if (item) selectPool(item.id)
}

function selectPool(id: string): void {
  selectedId.value = id
}

function stageTimeText(item: PoolSummary): string {
  if (item.displayStatus === 'on') {
    if (item.remainSeconds <= 0) return '长期开放'
    const d = Math.floor(item.remainSeconds / 86400)
    const h = Math.floor((item.remainSeconds % 86400) / 3600)
    const m = Math.floor((item.remainSeconds % 3600) / 60)
    return d > 0 ? `剩余 ${d} 天 ${String(h).padStart(2, '0')} 时` : `剩余 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  }
  if (item.displayStatus === 'upcoming') {
    return item.startAt ? `${formatDateTime(item.startAt)} 开启` : '即将开放'
  }
  if (item.displayStatus === 'closed') return '已达上限'
  return '已结束'
}

function primaryCtaText(item: PoolSummary): string {
  if (item.displayStatus !== 'on') return '查看卡池'
  if (item.hasFreeDraw && user.freeToday > 0) return '✦ 今日免费 1 抽'
  return '立即祈愿'
}

function enterDraw(item: PoolSummary): void {
  if (item.displayStatus !== 'on') {
    openPool(item.code)
    return
  }
  platform.router.to(`/pages/draw/index?code=${encodeURIComponent(item.code)}`)
}

async function load(): Promise<void> {
  const origin = platform.router.currentRoute()
  errorText.value = ''
  try {
    await pool.loadPools()
    if (user.isLoggedIn && platform.router.currentRoute() === origin) await user.refreshWallet()
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载卡池失败'
  }
}

function openPool(code: string): void {
  platform.router.to(`/pages/pool/detail?code=${encodeURIComponent(code)}`)
}

function go(path: string): void {
  if (path === doubleGoldPath) prepareDrawSound()
  platform.router.to(path)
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

onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
.season {isolation:isolate;position:relative;overflow:hidden;background:#10121d;color:#fff7e9;min-height:470px;height:clamp(470px,67vh,790px)}
.season__sky,.season__veil {position:absolute;inset:0;width:100%;height:100%}
.season__sky {opacity:.29}
.season__art {mask-image:linear-gradient(90deg,transparent,#000 24%);position:absolute;inset:0 0 0 37%;overflow:hidden}
.season__art image {width:100%;height:100%;object-position:center 25%}
/* #ifdef H5 */
.season__art :deep(div) {background-position:50% 27%!important}
/* #endif */
.season__veil {background:linear-gradient(90deg,#0d101cf7 3%,#10131ce8 29%,#11131c99 44%,transparent 70%),linear-gradient(0deg,#10132066,transparent 35%)}
.season__bar {position:absolute;top:6%;left:6%;right:6%;display:flex;align-items:center;justify-content:space-between}
.season__brand {font:700 24px "Songti SC",SimSun,serif;letter-spacing:.18em}
.season__picker,.season__secondary {padding:9px 16px;border:1px solid #dad2be69;border-radius:24px;background:#151923d9;color:#fff8eb;font-size:14px}
.season__copy {position:absolute;left:6%;right:5%;bottom:14%;display:flex;flex-direction:column;align-items:start}
.season__eyebrow {font-size:14px;color:#f2dca6;letter-spacing:.08em}
.season__title {font:700 clamp(42px,6.8vw,96px)/1.19 "Songti SC",SimSun,serif;letter-spacing:.045em;margin:12px 0}
.season__pool {font-size:clamp(16px,2vw,24px)}
.season__actions,.pool-links {display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.season__actions {margin-top:24px}
.season__actions button {cursor:pointer;margin:0;line-height:1.45;min-height:44px;padding:12px 18px}
.season__actions button::after {border:0}
.season__primary {background:#eedcb0;color:#25201b;font-size:15px;border-radius:24px;font-weight:600}
.pool-links {margin-block:var(--space-3)}
@media (orientation:portrait) and (max-width:900px) {
.season {min-height:520px;height:73vh;max-height:750px}
.season__art {inset:0;mask-image:none}
.season__veil {background:linear-gradient(0deg,#0c101cf7 3%,#101320e8 22%,#13152214 62%,#0c102052)}
.season__copy {bottom:6%}
.season__actions {margin-top:18px}
.season__bar {top:max(20px,env(safe-area-inset-top))}
}
@media (orientation:landscape) and (max-height:520px) {.season {min-height:290px;height:83vh}.season__copy {bottom:7%}.season__title {font-size:42px;margin:4px 0}.season__actions {margin-top:12px}}
.cast {margin:16px 0 24px}.cast-heading,.cast-list {display:flex;align-items:center;gap:12px}.cast-heading {justify-content:space-between;margin-bottom:14px}
.section-label {font:700 22px "Songti SC",SimSun,serif}
.cast-heading button,.pool-links button {margin:0;padding:6px 8px;background:transparent;color:var(--text-2);font-size:14px;line-height:1.8}
.cast-list {display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
.cast-item {width:100%;display:flex;align-items:center;gap:12px;text-align:left;border-radius:6px;margin:0;padding:0;color:var(--text-1);background:var(--bg-2);font-size:15px;line-height:1.4}
.cast-item image {width:62px;height:72px;flex:none}.cast-rarity {display:block;color:var(--text-2);font-size:12px}
.cast button::after,.pool-links button::after {border:0}.pool-links {padding-top:8px;border-top:1px solid var(--line)}
@media(max-width:600px){.cast-list {gap:6px}.cast-item {display:block}.cast-item image {width:100%;height:88px}.cast-item view {padding:5px 8px}.cast-rarity {display:none}}
</style>
