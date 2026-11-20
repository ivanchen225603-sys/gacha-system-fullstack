/**
 * 平台/系统探测（唯一判定入口）。
 * 业务代码不判断平台：需要差异时一律读 `getPlatform()` 暴露的 capabilities / capabilities 派生值。
 */
import type { OsName, PlatformCapabilities, PlatformName } from '../types.js'
import { hasUni } from './uni-env.js'

interface SystemInfoLike {
  platform?: string
  system?: string
  uniPlatform?: string
  safeAreaInsets?: { top?: number; bottom?: number }
}

function systemInfo(): SystemInfoLike {
  const g = globalThis as unknown as {
    uni?: { getSystemInfoSync?: () => SystemInfoLike }
  }
  if (g.uni?.getSystemInfoSync) {
    try {
      return g.uni.getSystemInfoSync() ?? {}
    } catch {
      return {}
    }
  }
  return {}
}

export function detectPlatformName(): PlatformName {
  const info = systemInfo()
  const declared = info.uniPlatform
  if (declared === 'mp-weixin') return 'mp-weixin'
  if (declared === 'app' || declared === 'app-plus') return 'app'
  if (hasUni() && typeof (globalThis as { plus?: unknown }).plus !== 'undefined') return 'app'
  return 'h5'
}

export function detectOs(): OsName {
  const info = systemInfo()
  const raw = `${info.platform ?? ''} ${info.system ?? ''}`.toLowerCase()
  if (raw.includes('ios') || raw.includes('iphone') || raw.includes('ipad')) return 'ios'
  if (raw.includes('android')) return 'android'
  const nav = globalThis as unknown as { navigator?: { userAgent?: string } }
  const ua = nav.navigator?.userAgent?.toLowerCase() ?? ''
  if (/iphone|ipad|ipod/.test(ua)) return 'ios'
  if (/android/.test(ua)) return 'android'
  return 'other'
}

export function detectCapabilities(): PlatformCapabilities {
  const name = detectPlatformName()
  const os = detectOs()
  const nav = globalThis as unknown as { navigator?: { share?: unknown; vibrate?: unknown } }
  return {
    name,
    os,
    // 小程序用自定义导航（navigationStyle: custom），需要按胶囊避让
    hasNativeNavBar: name === 'mp-weixin',
    // 小程序 tabBar 走 pages.json（原生），H5/App 用组件自绘
    hasNativeTabBar: name === 'mp-weixin',
    canShare: name !== 'h5' || typeof nav.navigator?.share === 'function',
    canVibrate: name !== 'h5' || typeof nav.navigator?.vibrate === 'function',
  }
}
