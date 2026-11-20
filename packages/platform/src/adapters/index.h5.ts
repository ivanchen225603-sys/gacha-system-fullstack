/**
 * H5 端适配（浏览器）。
 * 说明：M0 用**运行时探测**而不是 `#ifdef` 选择适配器（见 README 的"与 02 的差异"一节）：
 * 同一个构建产物在三端都能跑，条件编译只保留在 `pages.json` / `manifest.json` 这类配置里。
 */
import { composePlatform } from './compose.js'
import { detectOs } from './detect.js'
import type { Platform } from '../types.js'

export function createH5Platform(): Platform {
  return composePlatform({
    name: 'h5',
    os: detectOs(),
    kind: 'web',
    hasNativeNavBar: false,
    hasNativeTabBar: false,
  })
}
