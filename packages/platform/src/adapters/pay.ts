/**
 * 支付能力适配器（01 §6.5.1）。**唯一一处平台差异判定**。
 *
 * 契约：`getPayCapabilities(): { free, ticket, diamond }`
 *   - H5 / App：全部 true（App iOS 的钻石走 IAP，能力上仍可用）
 *   - 微信小程序 Android：全部 true
 *   - 微信小程序 **iOS**：`{free:true, ticket:true, diamond:false}`
 *
 * 矩阵本身在 `shared/domain/payPriority.resolvePayCapabilities`（mock 与服务端复用同一份）。
 */
import { resolvePayCapabilities, type PayCapabilities } from '@aichar/shared/domain'
import type { OsName, PayAdapter, PlatformName } from '../types.js'

export function createPay(platform: PlatformName, os: OsName): PayAdapter {
  return {
    platform,
    os,
    getPayCapabilities(): PayCapabilities {
      return resolvePayCapabilities(platform, os)
    },
  }
}

/** 便捷函数：UI 里 `getPayCapabilities()` 可直接用（内部走当前 platform 单例） */
let current: PayAdapter | null = null

export function bindPayAdapter(adapter: PayAdapter): void {
  current = adapter
}

export function getPayCapabilities(): PayCapabilities {
  if (!current) {
    // 未初始化时按"全可用"兜底：宁可多渲染一个按钮，也不要因为初始化顺序导致按钮消失
    return { free: true, ticket: true, diamond: true }
  }
  return current.getPayCapabilities()
}
