<template>
  <view
    class="page-root album"
    :class="[rootClass, { 'album--tabbed': customTabBar }]"
    :style="{ height: viewportHeight + 'px' }"
  >
    <slot />
    <view class="album__body">
      <view class="album__header">
        <view>
          <text class="album__title">角色图鉴</text>
          <text class="album__progress">{{ progressText }}</text>
          <view v-if="inventory" class="album__progress-track" aria-hidden="true">
            <view class="album__progress-fill" :style="{ width: collectedPercent + '%' }" />
          </view>
        </view>
        <view class="album__tools">
          <button v-if="manageable" class="album__control" role="button" @click="emit('manage')">
            收藏管理
          </button>
          <button
            class="album__control album__control--index"
            role="button"
            @click="indexOpen = true"
          >
            全部角色
          </button>
        </view>
      </view>

      <view v-if="trial !== null" class="album__trial">
        <text>射手宫收录体验 · 独立样册</text>
        <button v-if="trial < 2" class="album__link" @click="tryArcher">
          {{ trial === 0 ? '体验首次收录' : '体验重复获得' }}
        </button>
        <button v-if="trial > 0" class="album__link" @click="resetTrial">重置样册</button>
      </view>
      <button v-if="failure" class="album__link" @click="emit('refresh')">
        收藏进度加载失败 · 重试
      </button>

      <view class="album__gallery">
        <view class="album__floor" aria-hidden="true" />
        <view class="album__stage">
          <swiper
            class="album__carousel"
            circular
            :current="selectedIndex"
            :previous-margin="carouselSide"
            :next-margin="carouselSide"
            :duration="reduceMotion ? 0 : 300"
            @change="onSlideChange"
          >
            <swiper-item v-for="entry in cards" :key="entry.id">
              <button
                :id="'slot-' + entry.id"
                class="album__portrait"
                role="button"
                :class="{ current: selected.id === entry.id, lit: !!inventory?.[entry.id] }"
                :aria-label="entry.name + ' ' + stateText(entry.id)"
                :aria-hidden="!visibleCards.has(entry.id) ? 'true' : undefined"
                :tabindex="selected.id === entry.id ? 0 : -1"
                @click="selected.id === entry.id ? inspect() : (focus = entry.id)"
              >
                <image
                  v-if="visibleCards.has(entry.id)"
                  class="album__art"
                  :src="mediaUrl(entry.imageUrl)"
                  mode="aspectFill"
                />
                <view class="album__label">
                  <text class="album__name">{{ entry.name }}</text>
                  <text class="album__sign">{{ entry.title }}</text>
                </view>
                <text v-if="stateText(entry.id)" class="album__state">{{
                  stateText(entry.id)
                }}</text>
              </button>
            </swiper-item>
          </swiper>
          <view class="album__arrows">
            <button class="album__arrow" role="button" aria-label="上一个角色" @click="step(-1)">
              <view class="album__chevron album__chevron--previous" aria-hidden="true" />
            </button>
            <button class="album__arrow" role="button" aria-label="下一个角色" @click="step(1)">
              <view class="album__chevron" aria-hidden="true" />
            </button>
          </view>
        </view>

        <view class="album__footer">
          <text class="album__position"
            >第 {{ selectedIndex + 1 }} 位 / 共 {{ cards.length }} 位</text
          >
          <view class="album__position-track" aria-hidden="true">
            <view class="album__position-thumb" :style="positionStyle" />
          </view>
          <button class="album__cta" :class="{ lit: !!owned }" role="button" @click="inspect">
            {{ owned ? '查看角色详情' : '查看立绘与获取途径' }}
          </button>
        </view>
      </view>
    </view>
    <aichar-modal v-model:visible="indexOpen" position="bottom">
      <view class="album__directory" role="dialog" aria-modal="true" aria-label="全部角色">
        <view class="album__directory-head">
          <text class="album__directory-title"
            >全部角色 <text>{{ cards.length }}</text></text
          >
          <button class="album__control" aria-label="关闭角色索引" @click="indexOpen = false">
            关闭
          </button>
        </view>
        <input
          v-model="search"
          class="album__search"
          placeholder="搜索角色、星座或系列"
          aria-label="搜索角色、星座或系列"
          confirm-type="search"
        />
        <scroll-view class="album__directory-scroll" scroll-y>
          <text v-if="!directoryGroups.length" class="album__directory-empty"
            >没有找到匹配的角色</text
          >
          <view
            v-for="section in directoryGroups"
            :key="section.name"
            class="album__directory-group"
          >
            <text class="album__directory-series">{{ section.name }}</text>
            <view class="album__directory-grid">
              <button
                v-for="entry in section.cards"
                :key="entry.id"
                class="album__directory-card"
                role="button"
                :class="{ chosen: entry.id === selected.id, lit: !!inventory?.[entry.id] }"
                :aria-label="entry.name + ' ' + stateText(entry.id)"
                @click="locate(entry.id)"
              >
                <image
                  :src="mediaUrl(entry.thumbUrl || entry.imageUrl)"
                  mode="aspectFill"
                  lazy-load
                />
                <text v-if="stateText(entry.id)" class="album__state">{{
                  stateText(entry.id)
                }}</text>
                <text class="album__directory-name">{{ entry.name }}</text>
              </button>
            </view>
          </view>
        </scroll-view>
      </view>
    </aichar-modal>
  </view>
</template>
<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted, watch } from 'vue'
import { requireCard } from '@aichar/game-config'
import { getPlatform, mediaUrl } from '@aichar/platform'
import { atlasGroups, poolCardPath } from '@/components/archiveLayers'
import { useTheme } from '@/composables/useTheme'
const props = defineProps<{
  inventory?: Record<string, { count: number }>
  failure?: boolean
  signedIn?: boolean
  initialFocus?: string
  sampleCount?: number | null
  tabbed?: boolean
  manageable?: boolean
}>()
const emit = defineEmits<{ manage: []; refresh: [] }>()
const { rootClass, reduceMotion } = useTheme()
const platform = getPlatform()
const layout = ref(platform.layout.get())
const nativeViewportHeight = ref<number>()
const nativeTabBar = !!props.tabbed && platform.capabilities.hasNativeTabBar
const viewportHeight = computed(() =>
  nativeTabBar
    ? (nativeViewportHeight.value ?? layout.value.height - layout.value.safeBottom - 52)
    : layout.value.height,
)
function measureViewport() {
  if (!nativeTabBar) return
  // DevTools can report the full screen in getWindowInfo on native tab pages.
  uni
    .createSelectorQuery()
    .selectViewport()
    .boundingClientRect((result) => {
      const viewport = Array.isArray(result) ? result[0] : result
      if (viewport?.height) nativeViewportHeight.value = viewport.height
    })
    .exec()
}
onMounted(measureViewport)
const stop = platform.layout.subscribe((info) => {
  layout.value = info
  measureViewport()
})
onBeforeUnmount(stop)
const trial = computed(() => props.sampleCount ?? null)
const inventory = computed<Record<string, { count: number }> | undefined>(() =>
  trial.value === null ? props.inventory : trial.value > 0 ? { c5_01: { count: trial.value } } : {},
)
const customTabBar = computed(
  () => props.tabbed && !platform.capabilities.hasNativeTabBar && !layout.value.isDesktop,
)
const groups = atlasGroups.map((g, i) => ({
  name: g.name,
  short: i === 1 ? '青铜五人' : g.name,
  cards: g.ids.map((id) => {
    const card = requireCard(id)
    return { ...card, sign: card.title.split(' ')[0] }
  }),
}))
const allCards = groups.flatMap((section) => section.cards)
const cards = computed(() => (trial.value === null ? allCards : groups[0]!.cards))
const focus = ref(props.initialFocus || 'c5_01')
watch(
  () => props.initialFocus,
  (id) => {
    if (id) focus.value = id
  },
)
const indexOpen = ref(false)
const search = ref('')
const selectedIndex = computed(() =>
  Math.max(
    0,
    cards.value.findIndex((card) => card.id === focus.value),
  ),
)
const selected = computed(() => cards.value[selectedIndex.value]!)
function wrappedIndex(index: number) {
  return (index + cards.value.length) % cards.value.length
}
const visibleCards = computed(
  () =>
    new Set(
      [-1, 0, 1].map((offset) => cards.value[wrappedIndex(selectedIndex.value + offset)]!.id),
    ),
)
const carouselSide = computed(() => {
  const stageWidth = Math.min(layout.value.width, 880)
  const cardWidth = Math.min(stageWidth * 0.67, 394, Math.max(170, layout.value.height * 0.47))
  return Math.round((stageWidth - cardWidth) / 2) + 'px'
})
const positionStyle = computed(() => ({
  left: (selectedIndex.value / cards.value.length) * 100 + '%',
  width: 100 / cards.value.length + '%',
}))
const visibleGroups = computed(() => (trial.value === null ? groups : groups.slice(0, 1)))
const directoryGroups = computed(() => {
  const term = search.value.trim().toLowerCase()
  if (!term) return visibleGroups.value
  return visibleGroups.value
    .map((section) => ({
      ...section,
      cards: section.cards.filter((entry) =>
        [entry.name, entry.title, entry.series, section.short].some((value) =>
          value.toLowerCase().includes(term),
        ),
      ),
    }))
    .filter((section) => section.cards.length)
})
const owned = computed(() => inventory.value?.[selected.value.id])
const collected = computed(() => cards.value.filter((card) => inventory.value?.[card.id]).length)
const collectedPercent = computed(() => (collected.value / cards.value.length) * 100)
const progressText = computed(() =>
  inventory.value
    ? '已收录 ' + collected.value + ' / ' + cards.value.length
    : props.signedIn
      ? '同步收藏进度'
      : '公开图鉴 · ' + cards.value.length + ' 位角色',
)
function stateText(id: string) {
  return inventory.value
    ? inventory.value[id]
      ? inventory.value[id]!.count > 1
        ? '持有 ×' + inventory.value[id]!.count
        : '已收录'
      : '未收录'
    : ''
}
function step(delta: number) {
  focus.value = cards.value[wrappedIndex(selectedIndex.value + delta)]!.id
}
function onSlideChange(event: { detail: { current: number; source?: string } }) {
  if (event.detail.source !== 'touch') return
  const entry = cards.value[event.detail.current]
  if (entry) focus.value = entry.id
}
function locate(id: string) {
  focus.value = id
  indexOpen.value = false
  search.value = ''
}
function tryArcher() {
  uni.redirectTo({
    url: '/pages/draw/result?batchId=album-archer-' + (trial.value === 0 ? 'first' : 'repeat'),
  })
}
function resetTrial() {
  uni.redirectTo({ url: '/pages/pool/atlas?trial=0&focus=c5_01' })
}
function inspect() {
  platform.router.to(
    poolCardPath(selected.value.id) + (trial.value === null ? '' : '&trial=preview'),
  )
}
</script>
<style scoped>
.album {
  --atlas-gold: #f6d98b;
  --atlas-cream: #fff2d1;
  --atlas-dim: #bcb6d4;
  --atlas-border: #575271;
  box-sizing: border-box;
  min-height: 330px;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(circle at 18% 20%, #e4daff 0, #e4daff 1px, transparent 1.5px),
    radial-gradient(circle at 74% 17%, #f8deaa 0, #f8deaa 1px, transparent 1.5px),
    radial-gradient(circle at 83% 47%, #c4b9ed 0, #c4b9ed 1px, transparent 1.5px),
    radial-gradient(ellipse at 50% 6%, #41317b 0, #16153d 40%, #0a0b22 77%);
}
.album__body {
  width: 100%;
  max-width: 880px;
  box-sizing: border-box;
  margin: 0 auto;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.album__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  padding: 14px clamp(16px, 4vw, 40px) 12px;
}
.album__title,
.album__name,
.album__cta {
  font-family: 'Songti SC', SimSun, serif;
  font-weight: 700;
}
.album__title {
  display: block;
  color: var(--atlas-gold);
  font-size: clamp(30px, 5.8vw, 46px);
  line-height: 1.15;
  letter-spacing: 0.06em;
}
.album__progress {
  display: block;
  margin-top: 8px;
  color: var(--atlas-cream);
  font-size: 14px;
}
.album__progress-track,
.album__position-track {
  overflow: hidden;
  border-radius: 8px;
  background: #c4b4f23b;
  height: 4px;
}
.album__progress-track {
  margin-top: 8px;
  width: 110px;
}
.album__progress-fill,
.album__position-thumb {
  height: 100%;
  border-radius: 8px;
  background: var(--atlas-gold);
}
.album__control,
.album__arrow,
.album__cta,
.album__link {
  margin: 0;
  box-sizing: border-box;
  min-height: 44px;
  color: var(--atlas-cream);
  font-size: 14px;
  line-height: 1.4;
  cursor: pointer;
}
.album__control {
  flex-shrink: 0;
  padding: 10px 15px;
  border-radius: 24px;
  border: 1px solid var(--atlas-border);
  background: #0b0c26b8;
}
.album__control--index {
  border-color: #ba9a53;
}
.album button::after {
  border: 0;
}
.album__trial {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 16px 10px;
  color: var(--atlas-dim);
  font-size: 13px;
  flex: none;
}
.album__link {
  padding: 8px 14px;
  background: #1a1939;
}
.album__gallery,
.album__stage {
  position: relative;
}
.album__gallery {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  padding: 8px 0 calc(10px + var(--layout-safe-bottom, 0px));
}
.album__stage {
  flex: 1;
  min-height: 100px;
  max-height: 537px;
}
.album__carousel {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.album__floor {
  position: absolute;
  bottom: -90px;
  left: 50%;
  width: 136%;
  max-width: 1040px;
  height: 310px;
  transform: translateX(-50%);
  pointer-events: none;
  background:
    radial-gradient(ellipse at center, transparent 42%, #d1b07569 43%, transparent 44%),
    radial-gradient(ellipse at center, transparent 59%, #e1bd6f75 60%, transparent 61%),
    radial-gradient(ellipse at center, transparent 72%, #b393536e 73%, transparent 74%),
    radial-gradient(ellipse at center, #453379bc 0%, #20194696 61%, transparent 75%);
}
.album--tabbed {
  box-sizing: border-box;
  padding-bottom: calc(
    var(--layout-tabbar-h) + var(--layout-safe-bottom, 0px) + env(safe-area-inset-bottom, 0px)
  );
}
.album__tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}
.album__portrait,
.album__directory-card {
  position: relative;
  display: block;
  box-sizing: border-box;
  overflow: hidden;
  padding: 0;
  margin: 0;
  width: 100%;
  background: #15152e;
  text-align: left;
  color: var(--atlas-cream);
}
.album__portrait {
  width: calc(100% - 16px);
  height: calc(100% - 14px);
  margin: 7px 8px;
  isolation: isolate;
  border: 1px solid var(--atlas-border);
  border-radius: 48% 48% 18px 18px / 17% 17% 18px 18px;
  opacity: 0.58;
  transform: scale(0.87);
}
.album__portrait.current {
  opacity: 1;
  transform: none;
}
.album__portrait.lit.current {
  border: 2px solid var(--atlas-gold);
  box-shadow: 0 0 20px #e7bd5f51;
}
.album__art,
.album__directory-card image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  filter: grayscale(1) brightness(0.53);
}
.lit .album__art,
.album__directory-card.lit image {
  filter: none;
}
.album__label {
  position: absolute;
  inset: auto 0 0;
  display: grid;
  padding: 46px 12px 16px;
  text-align: center;
  background: linear-gradient(transparent, #070818f5 78%);
}
.album__name {
  font-size: clamp(19px, 4.9vw, 27px);
  line-height: 1.3;
}
.album__sign {
  margin-top: 4px;
  color: var(--atlas-dim);
  font-size: 12px;
  line-height: 1.45;
}
.lit .album__sign {
  color: var(--atlas-gold);
}
.album__state {
  position: absolute;
  z-index: 1;
  top: 32px;
  right: 12%;
  padding: 3px 7px;
  border: 1px solid var(--atlas-border);
  border-radius: 12px;
  color: #e6e3ee;
  background: #101022df;
  font-size: 11px;
  line-height: 1.45;
}
.lit .album__state {
  color: var(--atlas-gold);
  border-color: #ae8d40;
}
.album__arrows {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: clamp(8px, 3vw, 32px);
  right: clamp(8px, 3vw, 32px);
  transform: translateY(-50%);
  display: flex;
  justify-content: space-between;
  pointer-events: none;
}
.album__arrow {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid #9683af;
  border-radius: 50%;
  background: #111029db;
}
.album__chevron {
  width: 8px;
  height: 8px;
  border-top: 2px solid var(--atlas-cream);
  border-right: 2px solid var(--atlas-cream);
  transform: rotate(45deg);
}
.album__chevron--previous {
  transform: rotate(225deg);
}
.album__footer {
  position: relative;
  box-sizing: border-box;
  width: min(100%, 430px);
  margin: 10px auto 0;
  padding: 0 20px;
  text-align: center;
  flex: none;
}
.album__position {
  color: var(--atlas-dim);
  font-size: 13px;
}
.album__position-track {
  position: relative;
  width: 67%;
  margin: 8px auto 16px;
}
.album__position-thumb {
  position: absolute;
  min-width: 5px;
}
.album__cta {
  width: 100%;
  padding: 13px 14px;
  border: 1px solid #817997;
  border-radius: 30px;
  background: #171633;
  font-size: 16px;
}
.album__cta.lit {
  border-color: var(--atlas-gold);
  color: #251902;
  background: linear-gradient(#fbe7b4, #d3a54c);
}
.album__directory {
  width: 100%;
}
.album__directory-head {
  justify-content: space-between;
  margin-bottom: 10px;
}
.album__directory-title {
  font-size: 21px;
  font-weight: 700;
}
.album__directory-title text {
  margin-left: 6px;
  font-size: 13px;
  color: var(--text-2);
}
.album__search {
  height: 44px;
  box-sizing: border-box;
  padding: 0 12px;
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  border-radius: 10px;
  color: var(--text-1);
  font-size: 15px;
}
.album__directory-scroll {
  height: min(52vh, 470px);
  margin-top: 8px;
}
.album__directory-group {
  padding: 8px 2px 12px;
}
.album__directory-series,
.album__directory-empty {
  display: block;
  margin: 4px 0 8px;
  font-size: 13px;
  color: var(--text-2);
}
.album__directory-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.album__directory-card {
  aspect-ratio: 4/5;
  border: 1px solid #45485c;
}
.album__directory-card.lit {
  border-color: var(--atlas-gold);
}
.album__directory-card.chosen {
  outline: 2px solid var(--text-2);
  outline-offset: -2px;
}
.album__directory-card .album__state {
  top: 4px;
  right: 4px;
  padding: 2px 4px;
}
.album__directory-name {
  position: absolute;
  inset: auto 0 0;
  padding: 11px 3px 5px;
  background: linear-gradient(transparent, #080c18ed 55%);
  color: #fff;
  text-align: center;
  font-size: 12px;
  line-height: 1.25;
}
</style>
