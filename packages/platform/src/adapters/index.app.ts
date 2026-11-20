/**
 * App 适配（Android / iOS 原生壳）。
 * App iOS 的钻石走 IAP：能力上 `diamond: true`（真正的 StoreKit 调用在 M2 接入）。
 */
import { composePlatform } from './compose.js'
import { detectOs } from './detect.js'
import type { Platform } from '../types.js'

export function createAppPlatform(): Platform {
  return composePlatform({
    name: 'app',
    os: detectOs(),
    kind: 'uni',
    hasNativeNavBar: false,
    hasNativeTabBar: false,
  })
}
