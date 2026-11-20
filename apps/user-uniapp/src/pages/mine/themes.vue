<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="主题" :back="true" @back="back" />
    <aichar-pc-nav current="mine" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content">
        <view class="themes__head surface">
          <view class="themes__head-main">
            <text class="themes__head-label">当前主题</text>
            <text class="themes__head-value">{{ themeLabel }}</text>
            <text class="themes__head-count num">{{ themes.length }} 套可选</text>
          </view>
          <text class="themes__head-note">切换只改根节点 class，不重载页面、不重新请求数据</text>
        </view>

        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="暂时没有可选主题"
          empty-action-text="刷新"
          @retry="load"
        >
          <view class="themes__grid">
            <view
              v-for="theme in themes"
              :key="theme.id"
              class="themes__card surface"
              :class="{ 'is-active': theme.id === themeId }"
              hover-class="is-pressed"
              role="radio"
              :aria-checked="theme.id === themeId ? 'true' : 'false'"
              @tap.stop="select(theme.id)"
              @click.stop="select(theme.id)"
            >
              <!-- 预览：用 U01 下发的 3 个 swatch 拼一个"迷你页面"，不在页面里写任何主题色值 -->
              <view class="themes__preview" :style="{ background: theme.swatches[0] ?? 'var(--bg-2)' }">
                <view class="themes__preview-bars">
                  <view
                    class="themes__preview-bar"
                    :style="{ background: theme.swatches[1] ?? 'var(--accent)' }"
                  />
                  <view
                    class="themes__preview-bar is-short"
                    :style="{ background: theme.swatches[2] ?? 'var(--text-2)' }"
                  />
                </view>
                <view class="themes__swatches">
                  <view
                    v-for="(swatch, index) in theme.swatches"
                    :key="`${theme.id}-${index}`"
                    class="themes__swatch"
                    :style="{ background: swatch }"
                  />
                </view>

                <text v-if="theme.id === themeId" class="themes__check" aria-hidden="true">✓</text>
              </view>

              <view class="themes__meta">
                <text class="themes__name">{{ theme.name }}</text>
                <text class="themes__status" :class="{ 'is-current': theme.id === themeId }">
                  {{ statusText(theme.id) }}
                </text>
              </view>
              <text v-if="syncingId === theme.id" class="themes__syncing">同步中…</text>
            </view>
          </view>

          <view class="themes__actions">
            <aichar-button type="ghost" :block="true" :disabled="themeId === defaultThemeId" @click="resetTheme">
              恢复默认主题
            </aichar-button>
          </view>
        </aichar-async-state>
      </view>
    </view>
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 28 · 主题选择（02 §1.7 mine/themes；02 §5.2 矩阵：U01 + U31）
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { DEFAULT_THEME } from '@aichar/shared/constants'
import { fetchBootstrap, updateSettings } from '@/api'
import { useTheme } from '@/composables/useTheme'

interface ThemeOptionView {
  id: string
  name: string
  swatches: string[]
}

const platform = getPlatform()
const { rootClass, themeId, themeLabel, setTheme } = useTheme()

const themes = ref<ThemeOptionView[]>([])
const defaultThemeId = ref<string>(DEFAULT_THEME)
const errorText = ref<string>('')
const loaded = ref<boolean>(false)
const syncingId = ref<string>('')

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!loaded.value) return 'loading'
  return themes.value.length > 0 ? 'ready' : 'empty'
})

/** 卡片右下角的状态文案：把"当前 / 默认 / 可切换"说清楚，不把内部 id 直接露给用户 */
function statusText(id: string): string {
  if (id === themeId.value) return '当前使用'
  if (id === defaultThemeId.value) return '默认主题'
  return '点击切换'
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    const bootstrap = await fetchBootstrap()
    themes.value = bootstrap.themes.map((theme) => ({
      id: theme.id,
      name: theme.name,
      swatches: theme.swatches,
    }))
    defaultThemeId.value = bootstrap.defaultTheme || DEFAULT_THEME
    loaded.value = true
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载主题列表失败'
  }
}

let lastSelectAt = 0

async function select(id: string): Promise<void> {
  const at = Date.now()
  if (at - lastSelectAt < 200) return
  lastSelectAt = at
  if (id !== themeId.value) setTheme(id)
  syncingId.value = id
  try {
    await updateSettings({ theme: id })
  } catch (err) {
    platform.toast.show(err instanceof Error && err.message ? err.message : '主题已生效，但同步到账号失败', {
      tone: 'error',
    })
  } finally {
    if (syncingId.value === id) syncingId.value = ''
  }
}

function resetTheme(): void {
  void select(defaultThemeId.value)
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

.themes__head {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-4);
}

.themes__head-main {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
}

.themes__head-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.themes__head-value {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--accent);
}

.themes__head-count {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.themes__head-note {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.themes__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.themes__card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2-5);
  cursor: pointer;
  user-select: none;
  transition: border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

@media (hover: hover) {
  .themes__card:hover {
    transform: translateY(-2px);
    border-color: var(--line-2);
  }
}

/* 选中态：主色描边 + 一层主色光晕（整页只有当前主题这一处发光） */
.themes__card.is-active {
  border-color: var(--accent);
  box-shadow: var(--glow);
}

.themes__card.is-pressed,
.themes__card:active {
  transform: scale(0.985);
}

.themes__card:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

/* 预览：底色 = swatch[0]（页面底），两条 bar = swatch[1]/[2]（主色/辅色），下方是 3 色点 */
.themes__preview {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-2);
  height: 64px;
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  border: var(--border-hairline) solid var(--line);
  overflow: hidden;
}

.themes__preview-bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.themes__preview-bar {
  height: 8px;
  width: 70%;
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-sm);
}

.themes__preview-bar.is-short {
  width: 44%;
  opacity: 0.85;
}

.themes__swatches {
  display: flex;
  flex-direction: row;
  gap: var(--space-1);
}

.themes__swatch {
  width: 12px;
  height: 12px;
  border-radius: var(--radius-pill);
  border: var(--border-hairline) solid var(--line-2);
}

.themes__meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-0);
  min-width: 0;
}

.themes__name {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.themes__status {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.themes__status.is-current {
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.themes__check {
  position: absolute;
  top: var(--space-1-5);
  right: var(--space-1-5);
  width: 22px;
  height: 22px;
  line-height: 22px;
  text-align: center;
  border-radius: var(--radius-pill);
  background: var(--accent);
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
  box-shadow: var(--shadow-sm);
}

.themes__syncing {
  position: absolute;
  top: var(--space-2);
  right: var(--space-2);
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.themes__actions {
  margin-top: var(--space-4);
}

@include bp.up(sm) {
  .themes__grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@include bp.up(md) {
  .themes__grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .themes__head {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}
/* 触控端：页面内所有按钮（恢复默认主题）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
