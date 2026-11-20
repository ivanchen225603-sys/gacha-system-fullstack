<template>
  <view v-if="visible" class="album-index theme-goldcloth" :style="overlayStyle">
    <view class="album-index__mask" @tap="close" @touchmove.stop.prevent="blockBehind" />
    <view
      ref="dialog"
      class="album-index__dialog"
      :class="{ 'album-index__dialog--wide': wide }"
      role="dialog"
      aria-modal="true"
      aria-label="全部角色"
    >
      <view class="album-index__head">
        <view class="album-index__heading">
          <text class="album-index__title">全部角色</text>
          <text v-if="inventory" class="album-index__tally"
            >已收录 {{ collected }} / {{ total }}</text
          >
          <text v-else class="album-index__tally">共 {{ total }} 位</text>
        </view>
        <button
          class="album-index__close"
          role="button"
          tabindex="0"
          aria-label="关闭角色索引"
          @click="close"
        >
          <image class="album-index__icon" src="/static/album-index/close.svg" aria-hidden="true" />
        </button>
      </view>

      <view class="album-index__search">
        <image class="album-index__icon" src="/static/album-index/search.svg" aria-hidden="true" />
        <input
          v-model="search"
          class="album-index__input"
          placeholder="搜索角色、星座或系列"
          placeholder-class="album-index__placeholder"
          aria-label="搜索角色、星座或系列"
          confirm-type="search"
          :adjust-position="false"
          @keyboardheightchange="onKeyboardHeight"
          @blur="keyboardHeight = 0"
        />
        <button
          v-if="search"
          class="album-index__clear"
          role="button"
          tabindex="0"
          aria-label="清除搜索"
          @click="search = ''"
        >
          <image class="album-index__icon" src="/static/album-index/close.svg" aria-hidden="true" />
        </button>
      </view>

      <view class="album-index__body">
        <view class="album-index__series" aria-label="角色系列">
          <button
            v-if="pagedSeries"
            class="album-index__series-step"
            :disabled="seriesPage === 0"
            :aria-disabled="seriesPage === 0"
            :tabindex="seriesPage === 0 ? -1 : 0"
            role="button"
            aria-label="上一组系列"
            @click="seriesPage--"
          >
            <image
              class="album-index__icon album-index__icon--back"
              src="/static/album-index/next.svg"
              aria-hidden="true"
            />
          </button>
          <scroll-view class="album-index__series-scroll" :scroll-y="wide" :show-scrollbar="false">
            <view class="album-index__series-list">
              <button
                v-for="{ group, index } in displayedSeries"
                :id="'album-series-' + index"
                :key="group.name"
                class="album-index__series-button"
                :class="{ 'is-current': activeGroup === index && !term }"
                :aria-pressed="activeGroup === index && !term"
                role="button"
                tabindex="0"
                @click="selectGroup(index)"
              >
                <text>{{ group.short }}</text>
                <text v-if="wide" class="album-index__series-count">{{ group.cards.length }}</text>
              </button>
            </view>
          </scroll-view>
          <button
            v-if="pagedSeries"
            class="album-index__series-step"
            :disabled="seriesPage >= lastSeriesPage"
            :aria-disabled="seriesPage >= lastSeriesPage"
            :tabindex="seriesPage >= lastSeriesPage ? -1 : 0"
            role="button"
            aria-label="下一组系列"
            @click="seriesPage++"
          >
            <image
              class="album-index__icon"
              src="/static/album-index/next.svg"
              aria-hidden="true"
            />
          </button>
        </view>

        <view class="album-index__results">
          <view class="album-index__results-head">
            <text class="album-index__section">{{
              term ? '搜索结果' : groups[activeGroup]?.short
            }}</text>
            <text class="album-index__tally">{{ entries.length }} 位</text>
            <view v-if="wide && inventory" class="album-index__filters" aria-label="收录状态">
              <button
                v-for="item in filters"
                :key="item.value"
                class="album-index__filter"
                :class="{ 'is-current': status === item.value }"
                :aria-pressed="status === item.value"
                role="button"
                tabindex="0"
                @click="status = item.value"
              >
                {{ item.label }}
              </button>
            </view>
          </view>
          <scroll-view
            :key="`${activeGroup}-${term}-${appliedStatus}`"
            class="album-index__results-scroll"
            scroll-y
            :show-scrollbar="false"
            :scroll-into-view="!wide && !term ? initialRow : ''"
          >
            <view v-if="!entries.length" class="album-index__empty">
              {{ term ? '没有找到匹配的角色' : '该系列没有符合条件的角色' }}
            </view>
            <view v-else class="album-index__cards">
              <button
                v-for="entry in entries"
                :id="'album-entry-' + entry.id"
                :key="entry.id"
                class="album-index__card"
                :class="{
                  'is-owned': !!inventory?.[entry.id],
                  'is-selected': entry.id === selectedId,
                }"
                role="button"
                tabindex="0"
                :aria-label="[entry.name, entryState(entry.id)].filter(Boolean).join(' ')"
                @click="emit('select', entry.id)"
              >
                <view class="album-index__art" aria-hidden="true">
                  <view class="album-index__portrait">
                    <aichar-card-art
                      :image="entry.thumbUrl || entry.imageUrl"
                      :show-stars="false"
                      fit="aspectFill"
                    />
                  </view>
                </view>
                <view class="album-index__identity">
                  <text class="album-index__name">{{ entry.name }}</text>
                  <text v-if="!wide" class="album-index__sign">{{ entry.sign }}</text>
                </view>
                <text v-if="!wide && inventory" class="album-index__status">{{
                  entryState(entry.id)
                }}</text>
              </button>
            </view>
          </scroll-view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch, type ComponentPublicInstance } from 'vue'
import type { LayoutInfo } from '@aichar/platform'

interface DirectoryCard {
  id: string
  name: string
  title: string
  sign: string
  series: string
  thumbUrl?: string
  imageUrl: string
}
interface DirectoryGroup {
  name: string
  short: string
  cards: DirectoryCard[]
}
type Ownership = 'all' | 'owned' | 'unowned'
const filters: { value: Ownership; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'owned', label: '已收录' },
  { value: 'unowned', label: '未收录' },
]
const props = defineProps<{
  visible: boolean
  groups: DirectoryGroup[]
  inventory?: Record<string, { count: number }>
  selectedId: string
  collected: number
  total: number
  layout: LayoutInfo
  viewportHeight: number
  customTabBar?: boolean
}>()
const emit = defineEmits<{ 'update:visible': [boolean]; select: [string] }>()
const dialog = ref<ComponentPublicInstance | HTMLElement>()
const search = ref('')
const activeGroup = ref(0)
const initialRow = ref('')
const status = ref<Ownership>('all')
const keyboardHeight = ref(0)
const wide = computed(() => props.layout.isDesktop)
const seriesPerPage = 3
const seriesPage = ref(0)
const lastSeriesPage = computed(() =>
  Math.max(0, Math.ceil(props.groups.length / seriesPerPage) - 1),
)
const pagedSeries = computed(() => !wide.value && lastSeriesPage.value > 0)
const displayedSeries = computed(() => {
  const series = props.groups.map((group, index) => ({ group, index }))
  if (!pagedSeries.value) return series
  const start = seriesPage.value * seriesPerPage
  return series.slice(start, start + seriesPerPage)
})
const term = computed(() => search.value.trim().toLowerCase())
const appliedStatus = computed(() => (wide.value && props.inventory ? status.value : 'all'))
const entries = computed(() => {
  const matching = term.value
    ? props.groups.flatMap((group) =>
        group.cards.filter((entry) =>
          [entry.name, entry.title, entry.series, group.name, group.short].some((value) =>
            value.toLowerCase().includes(term.value),
          ),
        ),
      )
    : (props.groups[activeGroup.value]?.cards ?? [])
  if (appliedStatus.value === 'all') return matching
  return matching.filter(
    (entry) => Boolean(props.inventory?.[entry.id]) === (appliedStatus.value === 'owned'),
  )
})
const overlayStyle = computed(() => {
  const top = wide.value ? 16 : Math.max(props.layout.navBarHeight, props.layout.safeTop + 44) + 12
  const safeBottom = wide.value ? 16 : 12 + props.layout.safeBottom + (props.customTabBar ? 52 : 0)
  const bottom = Math.max(safeBottom, keyboardHeight.value)
  return {
    paddingTop: `${top}px`,
    paddingBottom: `${bottom}px`,
    '--album-index-height': `${Math.min(wide.value ? 594 : 466, Math.max(1, props.viewportHeight - top - bottom))}px`,
  }
})

function selectGroup(index: number) {
  activeGroup.value = index
  seriesPage.value = Math.floor(index / seriesPerPage)
  initialRow.value = ''
  search.value = ''
}
function entryState(id: string) {
  if (!props.inventory) return ''
  return props.inventory[id] ? '已收录' : '未收录'
}
function onKeyboardHeight(event: { detail: { height: number } }) {
  keyboardHeight.value = event.detail.height
}
function blockBehind() {
  // The mask blocks page gestures while the list keeps its own native scroll.
}
function close() {
  emit('update:visible', false)
}

watch(
  () => props.visible,
  (visible, _old, onCleanup) => {
    if (!visible) return
    search.value = ''
    status.value = 'all'
    keyboardHeight.value = 0
    activeGroup.value = Math.max(
      0,
      props.groups.findIndex((group) => group.cards.some((entry) => entry.id === props.selectedId)),
    )
    seriesPage.value = Math.floor(activeGroup.value / seriesPerPage)
    const group = props.groups[activeGroup.value]?.cards ?? []
    const currentRow = group.findIndex((entry) => entry.id === props.selectedId)
    const firstRow = Math.max(0, Math.min(currentRow - 2, group.length - 5))
    initialRow.value = ''
    void nextTick(() => {
      if (props.visible && group[firstRow]) initialRow.value = 'album-entry-' + group[firstRow].id
    })

    // #ifdef H5
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const getPanel = () =>
      dialog.value instanceof HTMLElement
        ? dialog.value
        : (dialog.value?.$el as HTMLElement | undefined)
    const focusable = () =>
      Array.from(getPanel()?.querySelectorAll<HTMLElement>('input, [tabindex="0"]') ?? []).filter(
        (item) => item.offsetWidth > 0 && !item.hasAttribute('disabled'),
      )
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      const target = event.shiftKey ? items[0] : items.at(-1)
      if (document.activeElement === target || !getPanel()?.contains(document.activeElement)) {
        event
          .preventDefault()(event.shiftKey ? items.at(-1) : items[0])
          ?.focus()
      }
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', handleKey)
    void nextTick(() => getPanel()?.querySelector<HTMLElement>('.album-index__close')?.focus())
    onCleanup(() => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
      void nextTick(() => trigger?.focus({ preventScroll: true }))
    })
    // #endif
  },
)
</script>

<style scoped>
.album-index {
  --index-gold: var(--accent);
  --index-text: var(--text-1);
  --index-muted: var(--text-2);
  --index-line: var(--line);
  position: fixed;
  z-index: var(--z-modal, 900);
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding-right: 16px;
  padding-left: 16px;
}
.album-index__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: var(--bg-0);
  opacity: 0.56;
}
.album-index__dialog {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  max-width: 376px;
  height: var(--album-index-height);
  max-height: 100%;
  padding: 12px 16px 8px;
  overflow: hidden;
  border: 1px solid var(--accent-2);
  border-radius: 18px;
  background: var(--bg-1);
  box-shadow: var(--shadow);
  color: var(--index-text);
}
.album-index__dialog--wide {
  max-width: 900px;
  padding: 16px 20px 18px;
  background: var(--bg-1);
}
.album-index__dialog button {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  line-height: 1.35;
  cursor: pointer;
}
.album-index__dialog button::after {
  border: 0;
}
.album-index__dialog button:focus-visible {
  outline: 2px solid var(--index-gold);
  outline-offset: -2px;
}
.album-index__head,
.album-index__heading,
.album-index__search,
.album-index__results-head {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: none;
}
.album-index__head {
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 8px;
}
.album-index__heading {
  gap: 8px;
  flex: 1;
}
.album-index__title {
  flex: none;
  font-size: 21px;
  font-weight: 700;
  line-height: 1.2;
}
.album-index__dialog--wide .album-index__title {
  font-size: 25px;
}
.album-index__tally {
  color: var(--index-muted);
  font-size: 12px;
  white-space: nowrap;
}
.album-index__dialog .album-index__close,
.album-index__dialog .album-index__clear {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 44px;
  height: 44px;
}
.album-index__dialog .album-index__close {
  border: 1px solid var(--index-line);
  border-radius: 10px;
  background: var(--bg-0);
}
.album-index__icon {
  flex: none;
  width: 18px;
  height: 18px;
}
.album-index__search {
  height: 42px;
  padding-left: 12px;
  gap: 8px;
  border: 1px solid var(--bg-3);
  border-radius: 24px;
  background: var(--bg-0);
}
.album-index__search:focus-within {
  border-color: var(--index-gold);
}
.album-index__search .album-index__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding-right: 8px;
  color: var(--index-text);
  font-size: 14px;
  background: transparent;
}
.album-index__placeholder {
  color: var(--text-3);
}
.album-index__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
.album-index__series {
  display: flex;
  align-items: stretch;
  flex: none;
  width: 100%;
  border-bottom: 1px solid var(--index-line);
}
.album-index__series-scroll {
  flex: 1;
  min-width: 0;
  width: 0;
}
.album-index__series-list {
  display: flex;
}
.album-index__dialog .album-index__series-step {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  min-height: 44px;
}
.album-index__dialog .album-index__series-step[disabled] {
  opacity: var(--opacity-disabled);
}
.album-index__icon--back {
  transform: rotate(180deg);
}
.album-index__dialog .album-index__series-button {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  min-height: 42px;
  padding: 0 14px;
  color: var(--index-muted);
  font-size: 13px;
  white-space: nowrap;
  border-bottom: 2px solid transparent;
}
.album-index__dialog:not(.album-index__dialog--wide) .album-index__series-button {
  flex: 1;
  min-width: 0;
  justify-content: center;
  padding: 0 2px;
  font-size: 12px;
}
.album-index__dialog .album-index__series-button:first-child {
  padding-left: 2px;
}
.album-index__dialog .album-index__series-button.is-current {
  border-bottom-color: var(--index-gold);
  color: var(--index-gold);
  font-weight: 600;
}
.album-index__series-count {
  color: var(--index-muted);
  font-size: 12px;
}
.album-index__results {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.album-index__results-head {
  gap: 8px;
  min-height: 34px;
  padding-top: 2px;
}
.album-index__section {
  font-weight: 600;
  font-size: 15px;
  color: var(--index-gold);
}
.album-index__results-scroll {
  flex: 1;
  width: 100%;
  height: 0;
  min-height: 0;
}
.album-index__series :deep(.uni-scroll-view),
.album-index__results-scroll :deep(.uni-scroll-view) {
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.album-index__series :deep(.uni-scroll-view::-webkit-scrollbar),
.album-index__results-scroll :deep(.uni-scroll-view::-webkit-scrollbar) {
  display: none;
}
.album-index__dialog .album-index__card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 53px;
  padding: 5px 2px;
  border-bottom: 1px solid var(--index-line);
  text-align: left;
}
.album-index__dialog .album-index__card:last-child {
  border-bottom-color: transparent;
}
.album-index__art {
  position: relative;
  box-sizing: border-box;
  flex: none;
  width: 43px;
  height: 43px;
  overflow: hidden;
  border: 1px solid var(--bg-3);
  border-radius: 7px;
  filter: grayscale(1) brightness(0.58);
}
.album-index__portrait {
  width: 100%;
  height: 155%;
}
.is-owned .album-index__art {
  border-color: var(--index-gold);
  filter: none;
}
.album-index__identity {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.album-index__name {
  color: var(--index-text);
  font-size: 15px;
  font-weight: 600;
}
.album-index__sign,
.album-index__status {
  color: var(--index-muted);
  font-size: 12px;
}
.album-index__status {
  flex: none;
}
.is-owned .album-index__status {
  color: var(--index-gold);
}
.album-index__empty {
  padding: 26px 0;
  color: var(--index-muted);
  font-size: 14px;
  text-align: center;
}
.album-index__dialog--wide .album-index__body {
  flex-direction: row;
  gap: 18px;
  margin-top: 14px;
  padding-top: 8px;
  border-top: 1px solid var(--index-line);
}
.album-index__dialog--wide .album-index__series {
  width: 176px;
  height: 100%;
  padding-right: 12px;
  box-sizing: border-box;
  border: 0;
  border-right: 1px solid var(--index-line);
}
.album-index__dialog--wide .album-index__series-list {
  flex-direction: column;
}
.album-index__dialog--wide .album-index__series-scroll {
  width: 100%;
  height: 100%;
}
.album-index__dialog--wide .album-index__series-button,
.album-index__dialog--wide .album-index__series-button:first-child {
  min-height: 44px;
  width: 100%;
  padding: 0 12px;
  border: 0;
  border-bottom: 1px solid var(--index-line);
  border-left: 3px solid transparent;
  text-align: left;
  font-size: 14px;
}
.album-index__dialog--wide .album-index__series-button.is-current {
  border-left-color: var(--index-gold);
  border-radius: 6px;
  background: var(--bg-elev);
}
.album-index__dialog--wide .album-index__results-head {
  min-height: 38px;
  margin-bottom: 6px;
}
.album-index__dialog--wide .album-index__section {
  color: var(--index-text);
  font-size: 17px;
}
.album-index__filters {
  display: flex;
  margin-left: auto;
  border: 1px solid var(--index-line);
  border-radius: 20px;
}
.album-index__dialog .album-index__filter {
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 18px;
  color: var(--index-muted);
  font-size: 12px;
}
.album-index__dialog .album-index__filter.is-current {
  border-color: var(--accent-2);
  color: var(--index-gold);
  background: var(--accent-soft);
}
.album-index__dialog--wide .album-index__cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 9px;
  padding-bottom: 2px;
}
.album-index__dialog--wide .album-index__card,
.album-index__dialog--wide .album-index__card:last-child {
  height: 116px;
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--bg-3);
  border-radius: 8px;
  background: var(--bg-0);
  text-align: center;
}
.album-index__dialog--wide .album-index__art {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: 0;
  border-radius: 0;
}
.album-index__dialog--wide .album-index__identity {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  padding: 12px 2px 5px;
  background: var(--grad-art-veil);
}
.album-index__dialog--wide .album-index__name {
  font-size: 13px;
}
.album-index__dialog--wide .album-index__card.is-owned {
  border-color: var(--accent-2);
}
.album-index__dialog--wide .album-index__card.is-selected {
  box-shadow: inset 0 0 0 1px var(--text-3);
}
.album-index__dialog--wide .album-index__card.is-owned.is-selected {
  border-color: var(--index-gold);
}
</style>
