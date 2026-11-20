<template>
  <view
    class="page-root archive"
    :class="[
      ...rootClass,
      'r' + (detail?.card.rarity ?? 2),
      wide ? 'wide' : 'edge',
      { locked: detail && !canInspect, arriving: flight, quiet: reduceMotion },
    ]"
    :style="safeStyle"
  >
    <image class="archive-sky" :src="mediaUrl('/static/summon/sky.jpg')" mode="aspectFill" />
    <view class="archive-bar">
      <button class="glass" role="button" aria-label="返回" @click="back">
        ‹ {{ returnLabel }}
      </button>
      <text v-if="detail" class="serial"
        >档案 {{ detail.card.cardId.toUpperCase().replace('_', '-') }} ·
        {{ atlasPreview ? '卡池图鉴' : samplePosition ? '十连体验' : detail.owned ? '已收录' : '未获得' }}</text
      >
    </view>
    <aichar-async-state
      :state="asyncState"
      :error="errorText"
      :error-action-text="needsLogin ? '去登录' : '重试'"
      empty-text="找不到这张卡牌"
      @retry="needsLogin ? goToLogin(currentPage()) : load()"
    >
      <view v-if="detail" class="pc-stage-3col">
        <view class="archive-columns">
          <view class="projection">
            <view
              class="stage-effects"
              :class="{ 'theme-star': detail.card.rarity === 3 || detail.card.rarity === 4 }"
              aria-hidden="true"
            >
              <view class="pc-stage-aura" /><view
                v-if="detail.card.rarity >= 4"
                class="pc-stage-beam"
              />
              <view v-if="detail.card.rarity >= 3" class="pc-stage-orbit" /><view
                v-if="detail.card.rarity >= 4"
                class="pc-stage-orbit outer"
              /><view class="pc-stage-ring" />
            </view>
            <view class="portrait-mount">
              <view
                id="archive-art"
                class="pc-stage-portrait"
                :class="{ deep: layered }"
                :role="canInspect ? 'button' : 'img'"
                :tabindex="canInspect ? 0 : -1"
                :aria-label="detail.card.name + (canInspect ? '，赏析立绘' : '，未获得')"
                @click="openArt"
                @keydown.enter.prevent="openArt"
                @keydown.space.prevent="openArt"
                @mousedown.prevent="beginMouse"
                @mousemove="moveMouse"
                @mouseup="endDrag"
                @mouseleave="endDrag"
                @touchstart="beginTouch"
                @touchmove="moveTouch"
                @touchend="endDrag"
                @touchcancel="endDrag"
              >
                <view class="portrait-plane" :style="planeStyle">
                  <aichar-card-art
                    :image="imageUrl"
                    fit="aspectFill"
                    @load="measureFirstPortrait"
                    @load-error="artError = true"
                    :card-style="detail.card.style"
                    :color="detail.card.color"
                    :rarity="detail.card.rarity"
                    :alt="detail.card.name"
                    size="lg"
                    :show-stars="false"
                  />
                  <template v-if="layered">
                    <image
                      v-for="(layer, i) in armorLayers"
                      :key="detail.card.cardId + layer"
                      class="portrait-img depth-layer"
                      :style="layerStyle(i)"
                      :src="mediaUrl('/static/summon/' + detail.card.cardId + '-' + layer + '.webp')"
                      mode="aspectFill"
                      @load="layerLoaded(layer)"
                      @error="layerFailed = true"
                    />
                  </template>
                </view>
              </view>
            </view>
            <view v-if="!wide" class="mobile-name">
              <text class="grade">{{ grade }}</text><text class="archive-name">{{
                detail.card.name
              }}</text
              ><text>{{ detail.card.title }}</text>
            </view>
            <text class="art-hint">{{
              !canInspect
                ? '未获得 · 档案待解锁'
                : layered && !reduceMotion
                  ? '拖动检视圣衣 · 点击立绘赏析'
                  : '点击立绘赏析'
            }}</text>
          </view>
          <view v-if="!wide && !publicPreview" class="archive-tabs" role="tablist" aria-label="档案分段">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              role="tab"
              :aria-selected="activeTab === tab.id"
              :class="{ selected: activeTab === tab.id }"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </view>
          <view v-if="wide || activeTab === 'profile'" class="hud hud-left">
            <text v-if="wide" class="tele">◆ SYS // ARCHIVE-UNIT</text>
            <template v-if="wide"
              ><text class="grade">{{ grade }}</text
              ><text class="archive-name">{{ detail.card.name }}</text
              ><text class="subtitle">{{ detail.card.title }}</text></template
            >
            <text class="pane-title">角色档案</text>
            <text class="story">{{
              canInspect ? detail.card.description || '暂无描述' : '获得此角色后解锁完整档案。'
            }}</text>
            <view class="readout"
              ><text>系列</text><text>{{ detail.card.series || '—' }}</text></view
            >
            <view class="readout"
              ><text>属性</text><text>{{ detail.card.attr || '—' }}</text></view
            >
            <text v-if="canInspect && detail.card.tagline" class="tagline">{{
              detail.card.tagline
            }}</text>
            <view v-if="!publicPreview" class="archive-actions"
              ><aichar-button
                size="sm"
                type="ghost"
                label="生成分享卡"
                @click="goSharePage" /><aichar-button
                v-if="canShare"
                size="sm"
                type="ghost"
                label="分享"
                @click="onShare"
            /></view>
          </view>
          <view v-if="wide || atlasPreview || activeTab !== 'profile'" class="hud hud-right">
            <text v-if="wide" class="tele">◆ CORE // RESONANCE</text>
            <template v-if="atlasPreview">
              <text class="pane-title">圣衣赏析</text>
              <view v-if="detail.owned" class="readout"><text>已收录 ×{{ detail.count }}</text><text>{{ detail.firstObtainedAt ? formatDateTime(detail.firstObtainedAt).split(' ')[0] : '' }}</text></view>
              <aichar-button size="sm" type="ghost" label="查看完整卡面" @click="openArt" />
              <CardPoolSources :card-id="detail.card.cardId" :rarity="detail.card.rarity" />
            </template>
            <template v-else-if="samplePosition">
              <text class="pane-title">双金十连体验</text>
              <view class="readout"><text>揭晓顺序</text><text>第 {{ samplePosition }} / 10 张</text></view>
              <aichar-button size="sm" type="ghost" label="返回十连结果" @click="back" />
            </template>
            <template v-else-if="wide || activeTab === 'convert'">
              <text class="pane-title">持有与转化</text>
              <view class="readout"
                ><text>持有数量</text><text>{{ detail.count }} 张</text></view
              >
              <view class="readout"
                ><text>首次获得</text
                ><text>{{
                  detail.firstObtainedAt ? formatDateTime(detail.firstObtainedAt) : '—'
                }}</text></view
              >
              <view class="conversion"
                ><text>单张转化收益</text
                ><text
                  >+{{ formatNumber(detail.convertPreview.diamond) }} 钻 / +{{
                    formatNumber(detail.convertPreview.dust)
                  }}
                  星尘</text
                ></view
              >
              <text class="note">{{
                detail.convertPreview.disabledReason ||
                '可转化 ' + detail.convertPreview.convertibleCount + ' 张，保留首张'
              }}</text>
              <aichar-button
                type="primary"
                size="sm"
                :disabled="!canConvert"
                label="前往转化"
                @click="goConvert"
              />
            </template>
            <template v-if="!publicPreview && (wide || activeTab === 'sources')">
              <text class="pane-title">获取记录 · {{ detail.sources.length }}</text>
              <view
                v-for="(source, i) in detail.sources"
                :key="source.poolId + '-' + source.obtainedAt + '-' + i"
                class="readout"
                ><text>{{ source.poolName }}</text
                ><text>{{ formatDateTime(source.obtainedAt) }}</text></view
              >
              <text v-if="!detail.sources.length" class="note">暂无获取记录</text>
            </template>
          </view>
        </view>
      </view>
    </aichar-async-state>
    <view
      v-if="zoomOpen && detail && canInspect"
      class="archive-zoom"
      role="dialog"
      aria-label="完整卡面"
      @click="zoomOpen = false"
    >
      <view class="zoom-art"
        ><aichar-card-art
          :image="imageUrl"
          :rarity="detail.card.rarity"
          :alt="detail.card.name"
          :card-style="detail.card.style"
          :color="detail.card.color"
          :show-stars="false"
          fit="aspectFit" /></view
      ><button class="glass" role="button" aria-label="收起卡面" @click.stop="zoomOpen = false">
        收起卡面
      </button>
    </view>
    <CardFlight v-if="flight" v-bind="flight" />
    <aichar-toast />
  </view>
</template>
<script setup lang="ts">
import CardPoolSources from '@/components/CardPoolSources.vue'
import {
  computed,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
// #ifdef H5
import { useRoute } from 'vue-router'
// #endif
import { onBackPress, onPageScroll, onReady, onShow } from '@dcloudio/uni-app'
import { getPlatform, mediaUrl } from '@aichar/platform'
import { currentPage, goToLogin, isSessionError } from '@/composables/sessionRecovery'
import { formatDateTime, formatNumber } from '@aichar/shared/format'
import type { CardDetail } from '@/api'
import { fetchCardDetail, fetchShareCard } from '@/api'
import { bindRouteQueryReload, readRoutePath, readRouteQuery } from '@/composables/useRouteQuery'
import { useTheme } from '@/composables/useTheme'
import { useCollectionStore } from '@/stores/collection'
import { armorLayerOrder, armorLayers, atlasPath, hasArmorLayers, isAtlasCard } from '@/components/archiveLayers'
import { useUserStore } from '@/stores/user'
import { previewCard } from '@/components/previewCard'
import { doubleGoldPath, showcaseDetail } from '@/components/draw/doubleGold'
import { cardBox, findOrigin, useCardFlight, type CardOrigin } from '@/composables/useCardFlight'
import CardFlight from '@/components/CardFlight.vue'

const platform = getPlatform(),
  collection = useCollectionStore()
const { rootClass, reduceMotion } = useTheme()
const page = getCurrentInstance()!.proxy!
const layout = ref(platform.layout.get())
const wide = computed(() => layout.value.isDesktop || layout.value.width > layout.value.height)
const safeStyle = computed(() => ({
  '--safe-top': layout.value.safeTop + 'px',
  '--safe-right': layout.value.capsulePadRight + 'px',
}))
const detail = shallowRef<CardDetail | null>(null)
const samplePosition = ref(0)
const user = useUserStore()
const atlasVisit = ref(false)
const atlasPreview = computed(() => atlasVisit.value && !detail.value?.owned)
const publicPreview = computed(() => atlasPreview.value || samplePosition.value > 0)
const canInspect = computed(() => !!detail.value && (detail.value.owned || publicPreview.value))
const errorText = ref(''),
  sharing = ref(false),
  zoomOpen = ref(false)
const needsLogin = ref(false)
function handleLoadError(err: unknown, fallback: string) {
  errorText.value = err instanceof Error && err.message ? err.message : fallback
  needsLogin.value = isSessionError(err)
}
const tabs = [
  { id: 'profile', label: '角色档案' },
  { id: 'convert', label: '持有与转化' },
  { id: 'sources', label: '获取记录' },
] as const
const activeTab = ref<(typeof tabs)[number]['id']>('profile')
const canShare = computed(() => platform.capabilities.canShare)
const canConvert = computed(
  () =>
    !!detail.value &&
    !detail.value.convertPreview.disabledReason &&
    detail.value.convertPreview.convertibleCount > 0,
)
const grade = computed(() =>
  detail.value
    ? '★'.repeat(detail.value.card.rarity) +
      ' ' +
      (['', '', 'N', 'R', 'SR', 'SSR'][detail.value.card.rarity] ?? '')
    : '',
)
const asyncState = computed(() => (errorText.value ? 'error' : detail.value ? 'ready' : 'loading'))
const origin = shallowRef<CardOrigin>()
const returnLabel = ref('返回')
const { flight, play, clear } = useCardFlight()
let requested = '',
  version = 0,
  isGone = false
let heroTop = 0,
  scroll = 0
async function measureHero() {
  const item = origin.value
  if (!item || !detail.value) return
  await nextTick()
  const box = await cardBox(page, '#archive-art')
  if (!box || isGone || origin.value !== item) return
  const firstMeasurement = !item.hero
  item.hero = box
  heroTop = box.top + scroll
  if (firstMeasurement && !reduceMotion.value && canInspect.value && imageUrl.value === item.image)
    play(item.image, item.source, box)
}
// Native slots may finish layout after Vue's first tick. Measure again once the portrait exists.
function measureFirstPortrait() {
  if (origin.value && !origin.value.hero) void measureHero()
}
onReady(measureFirstPortrait)
const unsubscribe = platform.layout.subscribe((info) => {
  layout.value = info
  clear()
  void measureHero()
})
onPageScroll((event) => {
  scroll = event.scrollTop
  const item = origin.value
  if (item?.hero) item.hero = { ...item.hero, top: heroTop - scroll }
})
const imageUrl = computed(() => detail.value?.card.imageUrl || detail.value?.card.thumbUrl || '')
const artError = ref(false),
  layerFailed = ref(false),
  loadedLayers = ref<string[]>([])
const layered = computed(
  () =>
    !!detail.value && canInspect.value &&
    !layerFailed.value &&
    hasArmorLayers(detail.value.card.cardId, imageUrl.value),
)
function layerLoaded(name: string) {
  if (!loadedLayers.value.includes(name)) loadedLayers.value = [...loadedLayers.value, name]
  if (loadedLayers.value.length === armorLayers.length) measureFirstPortrait()
}
const dx = ref(0),
  dy = ref(0)
let pointer: { x: number; y: number } | undefined,
  blockTapUntil = 0
function start(x: number, y: number) {
  if (!layered.value || reduceMotion.value) return
  pointer = { x, y }
}
function move(x: number, y: number) {
  if (!pointer) return
  const vx = x - pointer.x,
    vy = y - pointer.y
  if (Math.abs(vx) + Math.abs(vy) > 5) blockTapUntil = Date.now() + 450
  dx.value = Math.max(-1, Math.min(1, vx / 64))
  dy.value = Math.max(-1, Math.min(1, vy / 70))
}
function endDrag() {
  if (pointer && (dx.value || dy.value)) blockTapUntil = Date.now() + 420
  pointer = undefined
  dx.value = dy.value = 0
}
function beginMouse(e: MouseEvent) {
  start(e.clientX, e.clientY)
}
function moveMouse(e: MouseEvent) {
  move(e.clientX, e.clientY)
}
type TouchPoint = { touches?: Array<{ clientX: number; clientY: number }> }
function beginTouch(e: TouchPoint) {
  const p = e.touches?.[0]
  if (p) start(p.clientX, p.clientY)
}
function moveTouch(e: TouchPoint) {
  const p = e.touches?.[0]
  if (p) move(p.clientX, p.clientY)
}
const planeStyle = computed(() => ({
  transform:
    'perspective(760px) rotateY(' + dx.value * 7 + 'deg) rotateX(' + -dy.value * 6 + 'deg)',
}))
function layerStyle(i: number) {
  const depth = [-9, 5, 14][i] ?? 0
  return {
    zIndex: armorLayerOrder(detail.value!.card.cardId, armorLayers[i]!),
    opacity: loadedLayers.value.length === 3 ? 1 : 0,
    transform:
      'translate(' +
      dx.value * depth +
      'px,' +
      dy.value * depth +
      'px) scale(' +
      (i === 0 ? 1.06 : 1.012) +
      ')',
  }
}
function openArt() {
  if (
    canInspect.value &&
    imageUrl.value &&
    !artError.value &&
    Date.now() > blockTapUntil &&
    !flight.value
  )
    zoomOpen.value = true
}
async function load() {
  const q = readRouteQuery(),
    id = q.cardId
  if (!id) {
    errorText.value = '缺少卡牌参数'
    return
  }
  const fromAtlas = q.from === 'atlas' && isAtlasCard(id)
  const visit = [id, q.entry, fromAtlas, q.trial].join('|')
  if (visit === requested && !errorText.value) return
  requested = visit
  const current = ++version
  clear()
  needsLogin.value = false
  errorText.value = ''
  zoomOpen.value = false
  detail.value = null
  activeTab.value = 'profile'
  artError.value = layerFailed.value = false
  loadedLayers.value = []
  endDrag()
  const sample = showcaseDetail(id)
  atlasVisit.value = fromAtlas
  samplePosition.value = sample?.position ?? 0
  origin.value = findOrigin(q.entry, sample?.detail.card.cardId ?? id)
  returnLabel.value =
    origin.value || q.from === 'result' ? '返回抽取结果' : q.from === 'reveal' ? '返回揭晓' : '返回'
  try {
    const localPreview = fromAtlas && (!user.isLoggedIn || q.trial === 'preview')
    const data = localPreview ? previewCard(id, '图鉴预览') : sample?.detail ?? await fetchCardDetail(id)
    if (isGone || current !== version) return
    detail.value = data
    if (!publicPreview.value && data.owned) void collection.markRead([id]).catch(() => {})
    void measureHero()
  } catch (err) {
    if (!isGone && current === version) handleLoadError(err, '加载卡牌详情失败')
  }
}
function back() {
  if (zoomOpen.value) {
    zoomOpen.value = false
    return
  }
  // #ifdef H5
  if (origin.value && getCurrentPages().length > 1) {
    uni.navigateBack()
    return
  }
  // #endif
  if (getCurrentPages().length > 1) platform.router.back()
  else if (atlasVisit.value)
    platform.router.replace(atlasPath + '?focus=' + encodeURIComponent(detail.value?.card.cardId ?? ''))
  else if (samplePosition.value) platform.router.replace(doubleGoldPath + '&overview=1')
  else platform.router.switchTab('/pages/collection/index')
}
function syncDetailLink() {
  if (readRoutePath() === '/pages/collection/detail') void load()
}
// #ifdef H5
// A cached H5 page can receive a new card through pushState without a hashchange or onLoad.
const route = useRoute()
watch(() => route.fullPath, syncDetailLink, { flush: 'post' })
// #endif
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape' && zoomOpen.value) zoomOpen.value = false
}
onBackPress(() => {
  if (!zoomOpen.value) return false
  zoomOpen.value = false
  return true
})
bindRouteQueryReload(() => {
  void load()
})
onMounted(() => {
  void load()
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', escape)
    window.addEventListener('hashchange', syncDetailLink)
  }
})
let revisitConversion = false
onShow(async () => {
  if (revisitConversion && detail.value) {
    revisitConversion = false
    const current = ++version
    try {
      const data = await fetchCardDetail(detail.value.card.cardId)
      if (!isGone && current === version) detail.value = data
    } catch (err) {
      if (!isGone && current === version) handleLoadError(err, '刷新持有数量失败')
    }
  }
  if (detail.value) void measureHero()
})
onBeforeUnmount(() => {
  isGone = true
  unsubscribe()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', escape)
    window.removeEventListener('hashchange', syncDetailLink)
  }
})

async function onShare(): Promise<void> {
  const current = detail.value
  if (!current || sharing.value) return
  sharing.value = true
  try {
    const share = await fetchShareCard(current.card.cardId)
    const result = await platform.share.share({
      title: share.title,
      path: share.sharePath,
      imageUrl: share.shareImageUrl || undefined,
    })
    if (result === 'unsupported') platform.toast.show('当前端不支持分享', { tone: 'info' })
    else
      platform.toast.show(result === 'copied' ? '分享链接已复制' : '已打开分享', {
        tone: 'success',
      })
  } catch (err) {
    platform.toast.show(err instanceof Error && err.message ? err.message : '分享失败', {
      tone: 'error',
    })
  } finally {
    sharing.value = false
  }
}

function goConvert(): void {
  const current = detail.value
  if (!current) return
  revisitConversion = true
  platform.router.to(`/pages/collection/convert?cardId=${encodeURIComponent(current.card.cardId)}`)
}

/**
 * 进入"生成分享卡"页（`pages/resource/share`，U29 的完整形态：预览 + 复制文案 + 保存/分享）。
 *
 * 为什么不用 `canShare` 门控：那是"能不能直接拉起原生分享"的能力位；
 * 分享卡页在 H5/桌面同样有用（看图、复制文案、二维码），所以能力位为 false 时也保留入口。
 */
function goSharePage(): void {
  const current = detail.value
  if (!current) return
  platform.router.to(`/pages/resource/share?cardId=${encodeURIComponent(current.card.cardId)}`)
}
</script>
<style scoped lang="scss" src="./archive.scss"></style>
