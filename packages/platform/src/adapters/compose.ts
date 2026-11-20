/**
 * 组装 Platform：把各适配器按"端类型"拼起来。
 * 三个 `index.<platform>.ts` 只是用不同的参数调用这里的工厂。
 */
import { createAnimation } from './animation.js'
import { createDialog, createToast } from './dialog.js'
import { createHaptics } from './haptics.js'
import { createHttpClient } from './request.js'
import { createLayout } from './layout.js'
import { createLogin } from './login.js'
import { createPay, bindPayAdapter } from './pay.js'
import { createRouter } from './router.js'
import { createShare } from './share.js'
import { createStorage, STORAGE_KEYS } from './storage.js'
import { createTheme } from './theme.js'
import { createTracker } from './tracker.js'
import type { OsName, Platform, PlatformName } from '../types.js'
import { API_BASE, IS_DEV, USE_MOCK } from '../env.js'

export interface ComposeOptions {
  name: PlatformName
  os: OsName
  /** web：浏览器原生能力；uni：小程序/App 的 uni API */
  kind: 'web' | 'uni'
  hasNativeNavBar: boolean
  hasNativeTabBar: boolean
}

export function composePlatform(options: ComposeOptions): Platform {
  const storage = createStorage(options.kind === 'uni' ? 'uni' : 'local')
  const toast = createToast()
  const pay = createPay(options.name, options.os)
  bindPayAdapter(pay)

  const http = createHttpClient({
    baseUrl: API_BASE,
    platform: options.name,
    os: options.os,
    useMock: USE_MOCK,
    auth: {
      getAccessToken: () => storage.get<string>(STORAGE_KEYS.ACCESS_TOKEN) ?? null,
      getRefreshToken: () => storage.get<string>(STORAGE_KEYS.REFRESH_TOKEN) ?? null,
      setAccessToken: (token) => storage.set(STORAGE_KEYS.ACCESS_TOKEN, token),
      clear: () => {
        storage.remove(STORAGE_KEYS.ACCESS_TOKEN)
        storage.remove(STORAGE_KEYS.REFRESH_TOKEN)
      },
    },
  })

  return {
    capabilities: {
      name: options.name,
      os: options.os,
      hasNativeNavBar: options.hasNativeNavBar,
      hasNativeTabBar: options.hasNativeTabBar,
      canShare: true,
      canVibrate: true,
    },
    storage,
    http,
    router: createRouter(options.kind === 'uni' ? 'uni' : 'web'),
    dialog: createDialog(options.kind === 'uni' ? 'uni' : 'web', toast),
    toast,
    layout: createLayout(options.name === 'app'),
    haptics: createHaptics(),
    share: createShare(options.kind === 'uni' ? 'uni' : 'web'),
    login: createLogin(options.kind === 'uni' ? 'uni' : 'web'),
    pay,
    theme: createTheme(storage, options.kind === 'uni' ? 'uni' : 'web'),
    animation: createAnimation(),
    tracker: createTracker(options.kind === 'uni' ? 'uni' : 'web', IS_DEV),
  }
}
