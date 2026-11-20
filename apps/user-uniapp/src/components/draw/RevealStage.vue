<template>
  <view v-if="card" class="cinema" :class="{ 'cinema--gold': card.rarity === 5 }" :style="insets" @touchstart="swipeStart" @touchend="swipeEnd">
    <image class="cinema__sky" :src="mediaUrl('/static/summon/sky.jpg')" mode="scaleToFill" />
    <view v-if="card.rarity === 5" class="cinema__afterglow" />
    <view
      :key="card.seq"
      class="cinema__portrait"
      :class="{
        'cinema__portrait--enter': !filmedCard,
        'cinema__portrait--waiting': scene && !filmReady,
        'cinema__portrait--layered': layered,
        'cinema__portrait--ready': layered && loadedLayers.length === layers.length,
        'cinema__portrait--silhouette': scene && card.rarity === 5 && !inColor,
      }"
      :style="tiltStyle"
      @mousemove="hover"
      @mouseleave="resetTilt"
      @touchstart.stop="dragStart"
      @touchmove.stop.prevent="drag"
      @touchend.stop="resetTilt"
      @touchcancel="resetTilt"
    >
      <image
        v-if="art && !missingArt"
        :src="mediaUrl(art)"
        mode="aspectFill"
        class="cinema__image"
        :class="{ 'cinema__backdrop': layered }"
        @error="missingArt = true"
      />
      <aichar-card-art
        v-else
        :card-style="card.style"
        :color="card.color"
        :rarity="card.rarity"
        :alt="card.name"
        size="lg"
        :show-stars="false"
      />
      <template v-if="layered">
        <image
          v-for="layer in layers"
          :key="layer"
          :src="mediaUrl('/static/summon/' + card.cardId + '-' + layer + '.webp')"
          mode="aspectFill"
          class="cinema__image"
          :class="'cinema__layer--' + layer"
          :style="{ zIndex: armorLayerOrder(card.cardId, layer) }"
          @load="layerLoaded(layer)"
          @error="layerFailed = true"
        />
      </template>
      <view v-if="!filmedCard" class="cinema__foil" :style="{ color: 'var(--rarity-' + card.rarity + ')' }" />
    </view>
    <view class="cinema__caption" :class="{ 'cinema__caption--visible': caption, 'cinema__caption--gold': card.rarity === 5 }">
      <text class="cinema__rank" :style="{ color: 'var(--rarity-' + card.rarity + ')' }">{{
        '★'.repeat(card.rarity)
      }}</text>
      <text class="cinema__name">{{ card.name }}</text>
      <text class="cinema__title">{{ card.title }}</text>
    </view>
    <SummonFilm
      v-if="scene"
      :key="card.seq + scene"
      :scene="scene"
      :lion="card.cardId === 'c5_02'"
      @cue="onCue"
      @complete="finishShot"
    />
    <view class="cinema__header">
      <text class="cinema__pool">{{ poolName || '圣域召唤' }}</text>
      <button class="cinema__pill" :aria-pressed="settings.drawSound && !needsSoundGesture" @click="toggleSound">
        {{ !settings.drawSound ? '音效关' : needsSoundGesture ? '开启声音' : '音效开' }}
      </button>
      <button class="cinema__pill" @click="leave">跳过演出</button>
    </view>
    <view class="cinema__footer">
      <view class="cinema__progress">
        <text>{{ String(index + 1).padStart(2, '0') }} / {{ ordered.length }}</text>
        <view class="cinema__slots"
          ><view
            v-for="(item, i) in ordered"
            :key="item.seq"
            class="cinema__slot"
            :class="{ lit: i <= index }"
        /></view>
      </view>
      <view class="cinema__controls">
        <button v-if="!scene && card.rarity === 5" class="cinema__pill" @click="inspectGold">
          检视圣衣
        </button>
        <button v-else class="cinema__pill" @click="toggleAuto">
          {{ auto ? '暂停连播' : '自动连播' }}
        </button>
        <button class="cinema__next" @click="advance">
          {{ scene ? '直接揭晓' : index + 1 === ordered.length ? '查看结果' : '下一张' }}
        </button>
      </view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getPlatform, mediaUrl } from '@aichar/platform'
import type { DrawnCard } from '@aichar/shared/schema'
import { armorLayerOrder, armorLayers as layers, hasArmorLayers } from '../archiveLayers'
import SummonFilm from './SummonFilm.vue'
import { maxFilmTime } from './summonPlayer.js'
import { cardBox, type CardBox } from '@/composables/useCardFlight'
import { readRoutePath } from '@/composables/useRouteQuery'
import { needsSoundGesture, playDrawSound, prepareDrawSound, stopDrawSound } from './gachaAudio'
import { useSettingsStore } from '@/stores/settings'

const props = defineProps<{ cards: DrawnCard[]; poolName?: string; reduceMotion?: boolean; showcase?: boolean; startIndex?: number; audible: boolean }>()
const emit = defineEmits<{ done: []; inspect: [card: DrawnCard, source?: CardBox] }>()
const stage = getCurrentInstance()!.proxy!
const platform = getPlatform()
const ordered = computed(() => [...props.cards].sort((a, b) => a.seq - b.seq))
const index = ref(props.startIndex ?? 0)
const card = computed(() => ordered.value[index.value])
const art = computed(() => card.value?.imageUrl || card.value?.thumbUrl || '')
const layerFailed = ref(false)
const loadedLayers = ref<string[]>([])
const layered = computed(() => !layerFailed.value && !!card.value && hasArmorLayers(card.value.cardId, art.value))
function layerLoaded(layer: string) {
  if (!loadedLayers.value.includes(layer)) loadedLayers.value.push(layer)
}
const missingArt = ref(false)
const scene = ref<'open' | 'openGold' | 'gold' | ''>('')
const filmedCard = ref(true)
const auto = ref(true)
const settings = useSettingsStore()
const caption = ref(false)
const filmReady = ref(false)
const inColor = ref(false)
const layout = ref(platform.layout.get())
const stopLayout = platform.layout.subscribe((info) => {
  layout.value = info
})
const insets = computed(() => ({
  '--stage-top': layout.value.safeTop + 'px',
  '--stage-right': layout.value.capsulePadRight + 'px',
}))
let timer: ReturnType<typeof setTimeout>
let filmTimer: ReturnType<typeof setTimeout>
let finished = false
let landed = false
const tiltX = ref(0),
  tiltY = ref(0)
let origin: { clientX: number; clientY: number } | undefined
let swipeX: number | undefined
type FingerEvent = {
  touches?: Array<{ clientX: number; clientY: number }>
  changedTouches?: Array<{ clientX: number; clientY: number }>
}
const tiltStyle = computed(() => ({
  '--tx': tiltX.value + 'deg',
  '--ty': tiltY.value + 'deg',
  '--dx': tiltY.value + 'px',
  '--dy': -tiltX.value + 'px',
}))
function tilt(x: number, y: number) {
  if (scene.value) return
  tiltY.value = Math.max(-10, Math.min(10, x))
  tiltX.value = Math.max(-10, Math.min(10, -y))
}
function resetTilt() {
  tiltX.value = 0
  tiltY.value = 0
  origin = undefined
}
function hover(e: MouseEvent) {
  const rect = (e.currentTarget as HTMLElement)?.getBoundingClientRect?.()
  if (rect)
    tilt(
      20 * ((e.clientX - rect.left) / rect.width - 0.5),
      20 * ((e.clientY - rect.top) / rect.height - 0.5),
    )
}
function dragStart(e: FingerEvent) {
  origin = e.touches?.[0]
}
function drag(e: FingerEvent) {
  const p = e.touches?.[0]
  if (origin && p) tilt((p.clientX - origin.clientX) / 7, (p.clientY - origin.clientY) / 7)
}
function swipeStart(e: FingerEvent) {
  swipeX = e.touches?.[0]?.clientX
}
function swipeEnd(e: FingerEvent) {
  const x = e.changedTouches?.[0]?.clientX
  if (x !== undefined && swipeX !== undefined && x < swipeX - 80) leave()
  swipeX = undefined
}

function schedule() {
  clearTimeout(timer)
  if (finished || !auto.value || scene.value || !card.value) return
  if (props.showcase && card.value.rarity === 5) return
  const delay =
    card.value.rarity === 5 ? 3100 : card.value.rarity === 4 ? 1100 : index.value === 0 ? 1260 : 720
  timer = setTimeout(advance, delay)
}
function reveal() {
  stopDrawSound()
  landed = false
  inColor.value = false
  const c = card.value
  if (!c || props.reduceMotion) {
    leave()
    return
  }
  resetTilt()
  missingArt.value = false
  layerFailed.value = false
  loadedLayers.value = []
  filmReady.value = false
  scene.value =
    index.value === 0 ? (c.rarity === 5 ? 'openGold' : 'open') : c.rarity === 5 ? 'gold' : ''
  filmedCard.value = !!scene.value
  caption.value = !scene.value
  if (scene.value) {
    filmTimer = setTimeout(finishShot, maxFilmTime(scene.value))
    return
  }
  revealSound()
  schedule()
}
function revealSound() {
  if (props.audible && card.value) playDrawSound('saint-arrival')
}
function toggleSound() {
  const enable = !settings.drawSound || needsSoundGesture.value
  settings.setDrawSound(enable)
  if (enable) prepareDrawSound()
  else stopDrawSound()
}
function onCue(value: string) {
  if (finished || !scene.value) return
  if (value === 'ready') {
    filmReady.value = true
    if (props.audible) playDrawSound(scene.value === 'gold' ? 'temple-charge' : 'temple-charge-opening')
    return
  }
  if (value === 'burst') {
    if (props.audible) playDrawSound('meteor-ascent-opening')
    return
  }
  if (value === 'caption') {
    caption.value = true
    return
  }
  if (value === 'portrait') {
    inColor.value = true
    return
  }
  if (value === 'impact') {
    landed = true
    revealSound()
    if (props.audible && card.value?.rarity === 5 && platform.capabilities.canVibrate) platform.haptics.vibrateShort()
  }
}
function finishShot() {
  if (!scene.value || finished) return
  clearTimeout(filmTimer)
  if (!filmReady.value) filmedCard.value = false
  if (!landed) revealSound()
  inColor.value = true
  scene.value = ''
  caption.value = true
  schedule()
}
function advance() {
  if (finished) return
  clearTimeout(timer)
  if (scene.value) {
    finishShot()
    return
  }
  if (index.value + 1 === ordered.value.length) {
    leave()
    return
  }
  index.value++
  reveal()
}
function toggleAuto() {
  auto.value = !auto.value
  schedule()
}
async function inspectGold() {
  if (!card.value || scene.value) return
  auto.value = false
  clearTimeout(timer)
  const selected = card.value
  const source = props.showcase ? await cardBox(stage, '.cinema__portrait') : undefined
  if (!finished && selected === card.value) emit('inspect', selected, source)
}
function leave() {
  if (finished) return
  finished = true
  stopDrawSound()
  clearTimeout(timer)
  clearTimeout(filmTimer)
  emit('done')
}
function keydown(e: KeyboardEvent) {
  if (readRoutePath() !== '/pages/draw/result') return
  if (e.key === 'Escape') {
    leave()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    advance()
  }
}
watch(
  () => props.reduceMotion,
  (on) => {
    if (on) leave()
  },
)
onMounted(() => {
  reveal()
  if (typeof window !== 'undefined') window.addEventListener('keydown', keydown)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
})
function onVisibility() {
  if (document.hidden) stopDrawSound()
}
watch(() => props.audible, visible => { if (!visible) stopDrawSound() })
onBeforeUnmount(() => {
  stopDrawSound()
  finished = true
  clearTimeout(timer)
  clearTimeout(filmTimer)
  stopLayout()
  if (typeof window !== 'undefined') window.removeEventListener('keydown', keydown)
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
})
</script>
<style scoped lang="scss">
.cinema {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal, 900);
  isolation: isolate;
  overflow: hidden;
  background: var(--bg-0);
  color: var(--text-on-art);
  font-family: 'Songti SC', SimSun, serif;
}
.cinema__sky,
.cinema__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.cinema__portrait {
  position: absolute;
  left: 50%;
  top: 46%;
  width: min(66vw, 36vh, 350px);
  height: min(88vw, 48vh, 466.667px);
  overflow: hidden;
  border-radius: 4px;
  transform: translate(-50%, -50%) perspective(680px) rotateX(var(--tx)) rotateY(var(--ty));
  box-shadow: 0 0 0 1px var(--line-2);
  touch-action: none;
}
.cinema__image {
  display: block;
}
.cinema__afterglow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(ellipse at 50% 43%, rgba(255, 208, 132, .58), rgba(195, 116, 43, .27) 24%, rgba(72, 48, 66, .15) 46%, transparent 70%);
}
.cinema__afterglow::before, .cinema__afterglow::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 46%;
  width: min(108vw, 83vh);
  height: min(90vw, 68vh);
  border: 1px solid rgba(245, 205, 140, .34);
  border-radius: 50%;
  mask-image: conic-gradient(transparent, #000 18%, transparent 30%, transparent 48%, #000 62%, transparent 82%);
  transform: translate(-50%, -50%) rotate(-25deg) scaleY(.72);
}
.cinema__afterglow::after {
  opacity: .55;
  transform: translate(-50%, -50%) rotate(18deg) scale(.95, .81);
}
.cinema--gold .cinema__portrait {
  width: min(82vw, 47vh, 490px);
  height: min(109.333vw, 62.667vh, 653.333px);
}
.cinema--gold .cinema__caption {
  top: calc(46% + min(54.667vw, 31.333vh, 326.667px) + 7px);
}
.cinema--gold .cinema__portrait--layered {
  box-shadow: none;
  overflow: visible;
}
.cinema__portrait--ready .cinema__backdrop {
  opacity: 0;
}
.cinema__portrait--layered:not(.cinema__portrait--ready) .cinema__layer--back,
.cinema__portrait--layered:not(.cinema__portrait--ready) .cinema__layer--wing,
.cinema__portrait--layered:not(.cinema__portrait--ready) .cinema__layer--front {
  opacity: 0;
}
.cinema--gold .cinema__backdrop, .cinema--gold .cinema__layer--back {
  mask-image: radial-gradient(ellipse at 50% 47%, #000 24%, rgba(0,0,0,.82) 50%, transparent 73%);
  transition: opacity 430ms ease-out;
}
.cinema--gold .cinema__layer--wing, .cinema--gold .cinema__layer--front {
  filter: brightness(1);
  transition: filter 210ms ease-out;
  mask-image: linear-gradient(to bottom, #000 86%, transparent 100%);
}
.cinema__portrait--silhouette .cinema__backdrop,
.cinema__portrait--silhouette .cinema__layer--back {
  opacity: 0;
}
.cinema__portrait--silhouette .cinema__layer--wing,
.cinema__portrait--silhouette .cinema__layer--front {
  filter: brightness(.065) sepia(.7) drop-shadow(0 0 2px #ffda94);
}
.cinema__portrait--silhouette:not(.cinema__portrait--layered) {
  filter: brightness(.18);
}
.cinema__portrait--waiting {
  opacity: 0;
}
.cinema__layer--back {
  transform: scale(1.06) translate(calc(var(--dx) * -0.35), calc(var(--dy) * -0.35));
}
.cinema__layer--wing {
  transform: translate(calc(var(--dx) * 0.35), calc(var(--dy) * 0.35));
}
.cinema__layer--front {
  transform: translate(calc(var(--dx) * 0.75), calc(var(--dy) * 0.75));
}
.cinema__portrait--enter {
  animation: card-arrive 360ms cubic-bezier(.16,.78,.24,1);
}
.cinema__foil {
  position: absolute;
  z-index: 4;
  inset: -25% -35%;
  pointer-events: none;
  background: linear-gradient(115deg, transparent 40%, currentColor 49%, #fff8e8 50%, transparent 61%);
  animation: card-foil 380ms ease-out both;
}
@keyframes card-foil {
  from { opacity: .64; transform: translateX(-75%); }
  to { opacity: 0; transform: translateX(75%); }
}
@keyframes card-arrive {
  from {
    opacity: .2;
    transform: translate(-43%, -47%) perspective(680px) rotateY(-53deg) rotateZ(3deg) scale(.92);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%) perspective(680px) rotateY(0);
  }
}
.cinema__caption {
  position: absolute;
  top: calc(46% + min(44vw, 24vh, 233.333px) + 9px);
  left: 4%;
  right: 4%;
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 3px;
  opacity: 0;
  transition: opacity 320ms;
}
.cinema__caption--visible {
  opacity: 1;
}
.cinema__caption--gold .cinema__name {
  color: #fff2d4;
  letter-spacing: .07em;
  text-shadow: 0 1px 10px #302136;
}
.cinema__caption--gold .cinema__rank {
  text-shadow: 0 0 9px rgba(255,191,84,.55);
}
.cinema__rank {
  font-size: 14px;
  letter-spacing: 0.16em;
}
.cinema__name {
  font-size: clamp(22px, 3vw, 42px);
  font-weight: 700;
  line-height: 1.1;
}
.cinema__title {
  font-size: 13px;
  color: var(--text-on-art-muted);
}
.cinema__header,
.cinema__footer,
.cinema__controls,
.cinema__slots {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cinema__header,
.cinema__footer {
  position: absolute;
  left: max(4%, env(safe-area-inset-left));
  right: max(4%, env(safe-area-inset-right));
  z-index: 2;
}
.cinema__header {
  top: calc(var(--stage-top) + 10px);
  right: max(4%, var(--stage-right));
  font-size: 14px;
}
.cinema__pool {
  margin-right: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cinema__footer {
  bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
  justify-content: space-between;
}
.cinema__progress {
  font:
    14px/1.4 Georgia,
    serif;
  color: var(--accent-3);
}
.cinema__slots {
  gap: 3px;
  margin-top: 6px;
}
.cinema__slot {
  width: clamp(4px, 1.3vw, 17px);
  height: 3px;
  background: var(--line-2);
}
.cinema__slot.lit {
  background: var(--accent);
}
.cinema__pill,
.cinema__next {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--line-2);
  border-radius: var(--radius-pill);
  background: var(--bg-glass);
  color: var(--text-on-art);
  font: inherit;
  font-size: 14px;
  line-height: 1.5;
}
.cinema__next {
  background: var(--grad-btn);
  color: var(--text-inv);
  font-weight: 700;
}
@media (orientation: landscape) and (max-height: 520px) {
  .cinema--gold .cinema__portrait {
    width: 36vh;
    height: 48vh;
  }
  .cinema__caption, .cinema--gold .cinema__caption {
    top: calc(46% + 24vh + 4px);
    gap: 1px;
  }
  .cinema__name {
    font-size: 21px;
  }
  .cinema__footer {
    bottom: 6px;
  }
}
</style>
