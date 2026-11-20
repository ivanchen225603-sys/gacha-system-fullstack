/**
 * `@aichar/platform` 出口：`createPlatform()` / `getPlatform()`。
 *
 * 唯一允许出现"平台判断"的地方。业务代码只拿 `platform.xxx`，不写任何 if (isMP/isIOS)。
 */
import { createAppPlatform } from './adapters/index.app.js'
import { createH5Platform } from './adapters/index.h5.js'
import { createMpWeixinPlatform } from './adapters/index.mp-weixin.js'
import { detectCapabilities, detectOs, detectPlatformName } from './adapters/detect.js'
import { getPayCapabilities } from './adapters/pay.js'
import { STORAGE_KEYS } from './adapters/storage.js'
import type { Platform } from './types.js'

export * from './types.js'
export { USE_MOCK, API_BASE, IS_DEV, ENV_PLATFORM, getEnv, mediaUrl } from './env.js'
export { STORAGE_KEYS } from './adapters/storage.js'
export { getPayCapabilities } from './adapters/pay.js'
export { detectCapabilities, detectOs, detectPlatformName } from './adapters/detect.js'

let instance: Platform | null = null

/** 创建（或复用）平台单例 */
export function createPlatform(): Platform {
  if (instance) return instance
  const name = detectPlatformName()
  if (name === 'mp-weixin') instance = createMpWeixinPlatform()
  else if (name === 'app') instance = createAppPlatform()
  else instance = createH5Platform()
  return instance
}

/** 取平台单例（没初始化过就懒创建） */
export function getPlatform(): Platform {
  if (!instance) return createPlatform()
  return instance
}

/** 测试用：替换单例 */
export function setPlatform(platform: Platform | null): void {
  instance = platform
}

export { getPayCapabilities as payCapabilities }
