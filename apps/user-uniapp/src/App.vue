<script setup lang="ts">
/**
 * App.vue（uni-app 应用外壳）
 *
 * 重要：uni-app 的 App.vue **不承载页面 DOM**（模板不参与页面渲染），所以主题 class
 * 不能挂在这里，必须挂在"每个页面根 view"上（01 §1.6.2 的固定写法）：
 *
 *   <view class="page-root" :class="'theme-' + themeId">
 *
 * 这里只放全局副作用（无 DOM）。全局样式全部在 `src/styles/global.scss`，
 * 不要再在这里写 `page{}` / `.app-root` —— 那两份是历史遗留的重复声明。
 */
import { getPlatform } from '@aichar/platform'

// 启动即恢复上次主题（未登录用本地值；登录后用 U31 的服务端值覆盖，见 S4 登录流程）。
// 不用 uni-app 的 onLaunch：这里只是一个纯副作用，保持 App.vue 对 uni 运行时零依赖，
// 这样组件预览页在纯 Vite 环境下也能跑。
const platform = getPlatform()
platform.theme.applyTheme(platform.theme.getCurrentThemeId())
</script>
