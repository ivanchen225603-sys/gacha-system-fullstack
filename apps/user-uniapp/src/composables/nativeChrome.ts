/**
 * 原生 chrome 主题同步（小程序 / App 专有）。
 *
 * 为什么需要它：H5 的 tabBar / 导航栏是我们自己画的（吃 CSS 变量），
 * 但**小程序的 tabBar 和导航栏是原生的**，颜色只能来自 `pages.json` 的字面量，
 * 用户切到 cyber/sakura 之后底部仍是一条深金色 tabBar，与页面撞色。
 *
 * 取值不手抄：直接读 design-tokens 的构建产物 `uni-theme.json`
 * （它本来就是"运行时注入用"的产物），这样改主题只需改 JSON。
 */
import themeVars from '@aichar/design-tokens/uni-theme.json'

type ThemeVarMap = Record<string, string>

const THEMES = themeVars as unknown as Record<string, ThemeVarMap>

/** 与全局导航栏前景色一致的白字（原生导航栏只接受 #RRGGBB） */
const NAV_FRONT_COLOR = '#ffffff'

/**
 * 把当前主题色同步到原生 chrome。
 * 非小程序端调用会失败，这里统一吞掉（H5 自绘、没有原生 tabBar）。
 */
export function syncNativeChrome(themeId: string): void {
  const vars = THEMES[themeId]
  if (!vars) return
  if (typeof uni === 'undefined') return

  const api = uni as unknown as Record<string, ((options: Record<string, unknown>) => unknown) | undefined>

  const call = (name: string, options: Record<string, unknown>): void => {
    const fn = api[name]
    if (typeof fn !== 'function') return
    try {
      const result = fn({ ...options, fail: () => {} }) as unknown as Promise<unknown> | undefined
      if (result && typeof result.catch === 'function') result.catch(() => {})
    } catch {
      // 某些端没有该 API（或页面不是 tabBar 页），静默即可
    }
  }

  const background = vars['--bg-0'] ?? ''
  const accent = vars['--accent'] ?? ''
  const muted = vars['--text-3'] ?? ''

  call('setTabBarStyle', {
    color: muted,
    selectedColor: accent,
    backgroundColor: background,
    borderStyle: 'black',
  })
  call('setNavigationBarColor', {
    frontColor: NAV_FRONT_COLOR,
    backgroundColor: background,
  })
  call('setBackgroundColor', {
    backgroundColor: background,
    backgroundColorTop: background,
    backgroundColorBottom: background,
  })
}
