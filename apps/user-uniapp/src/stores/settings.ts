/**
 * 本地设置 store（主题 / 减少动效 / 音量开关）。
 *
 * 职责边界（重要）：
 *  - 这里只做**本地偏好**，不调服务端。登录后的同步走 U31（updateSettings），S4 才接。
 *  - 主题的落地动作只有两个：
 *      1. `applyTheme()` —— H5 额外同步 `<html data-theme>`，小程序什么都不做
 *      2. 页面根 view 的 `:class` —— 由 `themeClassName` 提供
 *    组件内部**不允许**出现 `.theme-xxx .some-class {}` 这类覆盖规则。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getPlatform, STORAGE_KEYS } from '@aichar/platform'
import {
  DEFAULT_THEME,
  THEME_IDS,
  THEME_LABEL,
  normalizeThemeId,
  themeClass,
  type ThemeId,
} from '@aichar/shared/constants'
import { syncNativeChrome } from '@/composables/nativeChrome'

/** 持久化的形状（storage 里只有一个 key，避免多 key 写一半） */
interface PersistedSettings {
  themeId: ThemeId
  reduceMotion: boolean
  drawSound: boolean
}

export const useSettingsStore = defineStore('settings', () => {
  const platform = getPlatform()

  const stored = platform.storage.get<Partial<PersistedSettings>>(STORAGE_KEYS.SETTINGS) ?? {}

  /** 当前主题（启动时从 storage 恢复，非法值回落 goldcloth） */
  const themeId = ref<ThemeId>(normalizeThemeId(stored.themeId ?? platform.theme.getCurrentThemeId()))

  /** 减少动效（无障碍；开启后全局 animation/transition 短路） */
  const reduceMotion = ref<boolean>(stored.reduceMotion === true)
  const drawSound = ref(stored.drawSound !== false)

  /** 挂在页面根 view 上的类名 —— 页面写法：`:class="[themeClassName]"` */
  const themeClassName = computed<string>(() => themeClass(themeId.value))

  /** 预览页/设置页用的主题列表（顺序固定，默认主题在第一位） */
  const themeOptions = computed<Array<{ id: ThemeId; label: string }>>(() =>
    THEME_IDS.map((id) => ({ id, label: THEME_LABEL[id] })),
  )

  function persist(): void {
    const payload: PersistedSettings = {
      themeId: themeId.value,
      reduceMotion: reduceMotion.value,
      drawSound: drawSound.value,
    }
    platform.storage.set(STORAGE_KEYS.SETTINGS, payload)
    // 主题单独存一份：theme 适配器自己读 STORAGE_KEYS.THEME_ID，
    // 这样即使 SETTINGS 被清掉，主题也不会意外回到默认值
    platform.theme.applyTheme(themeId.value)
    // 小程序/App 的 tabBar 与导航栏是原生的，不吃 CSS 变量，必须单独把颜色同步过去
    syncNativeChrome(themeId.value)
  }

  /** 切换主题：非法 id 一律回落默认值，绝不抛错（避免脏 storage 把页面搞黑） */
  function setTheme(next: string): void {
    const normalized = normalizeThemeId(next)
    if (normalized === themeId.value && platform.theme.getCurrentThemeId() === normalized) return
    themeId.value = normalized
    persist()
  }

  function setReduceMotion(next: boolean): void {
    if (next === reduceMotion.value) return
    reduceMotion.value = next
    persist()
  }

  /** 切换（设置页的开关只需要这个） */
  function toggleReduceMotion(): void {
    setReduceMotion(!reduceMotion.value)
  }

  function setDrawSound(enabled: boolean): void {
    if (drawSound.value === enabled) return
    drawSound.value = enabled
    persist()
  }

  /** 回到默认主题（"恢复默认"按钮用） */
  function resetTheme(): void {
    setTheme(DEFAULT_THEME)
  }

  /** 首次进入时把已恢复的主题真正应用一次（H5 需要写 data-theme） */
  function init(): void {
    platform.theme.applyTheme(themeId.value)
    syncNativeChrome(themeId.value)
  }

  return {
    themeId,
    reduceMotion,
    drawSound,
    setDrawSound,
    themeClassName,
    themeOptions,
    setTheme,
    setReduceMotion,
    toggleReduceMotion,
    resetTheme,
    init,
  }
})
