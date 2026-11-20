/**
 * 主题 composable —— 页面只写一行，不用认识 pinia：
 *
 *   const { rootClass, themes, themeId, setTheme } = useTheme()
 *
 * 把 `rootClass` 绑到页面根 view 上（`<view class="page-root" :class="rootClass">`），
 * 这是三端唯一可靠的主题载体（小程序没有 document / `:root`）。
 */
import { computed, onMounted, type ComputedRef, type Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useSettingsStore } from '@/stores/settings'
import { THEME_LABEL, type ThemeId } from '@aichar/shared/constants'

export interface ThemeOption {
  id: ThemeId
  label: string
}

export interface UseThemeReturn {
  /** 当前主题 id */
  themeId: Ref<ThemeId>
  /** 当前主题中文名 */
  themeLabel: ComputedRef<string>
  /** 挂到根 view 的 class 数组（主题 + 减少动效） */
  rootClass: ComputedRef<string[]>
  /** 7 套主题选项（id + 中文名） */
  themes: ComputedRef<ThemeOption[]>
  reduceMotion: Ref<boolean>
  setTheme: (id: string) => void
  setReduceMotion: (value: boolean) => void
}

export function useTheme(): UseThemeReturn {
  const settings = useSettingsStore()
  const { themeId, reduceMotion, themeClassName, themeOptions } = storeToRefs(settings)

  onMounted(() => {
    // H5 需要把 data-theme 同步到 <html>；小程序是 no-op。
    // 放在 mounted 而不是 setup：uni-app H5 会先跑一遍 setup 做预渲染，此时不该碰 DOM。
    settings.init()
  })

  const themeLabel = computed<string>(() => THEME_LABEL[themeId.value] ?? themeId.value)

  const rootClass = computed<string[]>(() => {
    const classes = [themeClassName.value]
    if (reduceMotion.value) classes.push('is-reduce-motion')
    return classes
  })

  return {
    themeId,
    themeLabel,
    rootClass,
    themes: themeOptions,
    reduceMotion,
    setTheme: (id: string) => settings.setTheme(id),
    setReduceMotion: (value: boolean) => settings.setReduceMotion(value),
  }
}
