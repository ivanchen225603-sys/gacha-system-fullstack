/**
 * 微信小程序适配。
 *
 * 小程序的三处硬差异（都收敛在这一层，业务代码零感）：
 *  1. 滚动容器必须 `scroll-view`（在 ui/base/ScrollContainer.vue 里按 capabilities 处理）；
 *  2. 导航栏自定义（`navigationStyle: custom`）+ 胶囊避让（layout.safeTop / capsulePadRight / navBarHeight）；
 *  3. **iOS 端禁止虚拟支付** → pay 的 diamond=false（01 §6.5.1）。
 */
import { composePlatform } from './compose.js'
import { detectOs } from './detect.js'
import type { Platform } from '../types.js'

export function createMpWeixinPlatform(): Platform {
  return composePlatform({
    name: 'mp-weixin',
    os: detectOs(),
    kind: 'uni',
    hasNativeNavBar: true,
    hasNativeTabBar: true,
  })
}
