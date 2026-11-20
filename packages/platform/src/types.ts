/**
 * 平台能力类型（三端差异的"契约面"）。
 * 业务代码只认这些接口，**不认 `uni.xxx` / `window.xxx`**。
 */
import type { HttpClient } from '@aichar/shared/api'
import type { PayCapabilities } from '@aichar/shared/domain'
import type { Breakpoint } from '@aichar/shared/domain'

export type PlatformName = 'h5' | 'mp-weixin' | 'app'
export type OsName = 'ios' | 'android' | 'other'

export type { PayCapabilities }

/** 主题能力：小程序只能写根 view class，不能动 `:root`（01 §1.6.2） */
export interface ThemeCapability {
  /** 返回应挂在页面根 view 上的类名 */
  getThemeClass(themeId: string): string
  /** H5/App 可选增强：把当前主题同步到 <html data-theme>（不影响小程序） */
  applyTheme(themeId: string): void
  /** 当前生效的主题 id（启动时从 storage 恢复） */
  getCurrentThemeId(): string
}

export interface ToastPayload {
  message: string
  tone: 'info' | 'success' | 'error'
  durationMs: number
}

export interface ToastAdapter {
  show(message: string, options?: { tone?: ToastPayload['tone']; durationMs?: number }): void
  /** UI 的 Toast 组件订阅它；返回取消订阅函数 */
  subscribe(listener: (payload: ToastPayload | null) => void): () => void
}

export interface ConfirmOptions {
  title: string
  desc?: string
  confirmText?: string
  cancelText?: string
}

export interface DialogAdapter {
  toast: ToastAdapter
  confirm(options: ConfirmOptions): Promise<boolean>
}

export interface RouterAdapter {
  /** 打开新页（小程序栈上限 10，超过自动降级为 replace） */
  to(path: string): void
  /** 替换当前页（结果页必须用它，避免返回栈爆栈） */
  replace(path: string): void
  back(delta?: number): void
  switchTab(path: string): void
  currentRoute(): string
}

export interface StorageAdapter {
  get<T>(key: string): T | null
  set<T>(key: string, value: T): void
  remove(key: string): void
}

export interface LayoutInfo {
  width: number
  height: number
  breakpoint: Breakpoint
  contentWidth: number
  isDesktop: boolean
  /** 安全区（px）：小程序/iOS 需要，H5 读 env() 时为 0 */
  safeTop: number
  safeBottom: number
  /**
   * 微信胶囊左侧到窗口右缘的预留（含间距，px）。
   * 非 mp-weixin 或读不到胶囊时为 0。
   */
  capsulePadRight: number
  /**
   * 自定义导航栏总高度（含状态栏，px），与胶囊垂直对齐。
   * 读不到胶囊时为 0，调用方回退到 CSS `--layout-nav-h`。
   */
  navBarHeight: number
}

export interface LayoutAdapter {
  get(): LayoutInfo
  subscribe(listener: (info: LayoutInfo) => void): () => void
}

export interface HapticsAdapter {
  vibrateShort(): void
}

export interface SharePayload {
  title: string
  path: string
  imageUrl?: string
}

export interface ShareAdapter {
  share(payload: SharePayload): Promise<'shared' | 'copied' | 'unsupported'>
}

export type LoginType = 'sms' | 'wechat' | 'password'

export interface LoginAdapter {
  login(type: LoginType, params?: Record<string, string>): Promise<{ code: string; type: LoginType }>
}

export interface PayAdapter {
  /** ★ iOS 小程序返回 {free:true,ticket:true,diamond:false}（01 §6.5.1） */
  getPayCapabilities(): PayCapabilities
  readonly platform: PlatformName
  readonly os: OsName
}

export interface AnimationAdapter {
  /** 翻牌/入场动画：三端各自实现，时长来自 tokens */
  playReveal(element: unknown, options?: { durationMs?: number; respectReduceMotion?: boolean }): Promise<void>
}

export interface TrackerAdapter {
  track(event: string, payload?: Record<string, unknown>): void
  flush(): Promise<void>
}

export interface PlatformCapabilities {
  name: PlatformName
  os: OsName
  /** 是否有原生导航栏（小程序自定义导航需要避让胶囊） */
  hasNativeNavBar: boolean
  /** 是否支持原生 tabBar 配置（小程序用 pages.json 而非组件） */
  hasNativeTabBar: boolean
  /** 是否支持 Web Share API / 小程序分享 */
  canShare: boolean
  /** 是否支持震动反馈 */
  canVibrate: boolean
}

export interface Platform {
  capabilities: PlatformCapabilities
  storage: StorageAdapter
  http: HttpClient
  router: RouterAdapter
  dialog: DialogAdapter
  toast: ToastAdapter
  layout: LayoutAdapter
  haptics: HapticsAdapter
  share: ShareAdapter
  login: LoginAdapter
  pay: PayAdapter
  theme: ThemeCapability
  animation: AnimationAdapter
  tracker: TrackerAdapter
}
