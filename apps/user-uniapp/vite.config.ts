import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import uniPlugin from '@dcloudio/vite-plugin-uni'

/**
 * uni-app 构建配置（三端同一份：H5 / 微信小程序 / App）。
 *
 * 注意三点：
 *  1. `@dcloudio/vite-plugin-uni` 只有 CJS 产物（`main: dist/index.js`，导出 `{ default }`）。
 *     本包是 `"type": "module"`，ESM 加载时 default 可能被包成命名空间，
 *     所以这里做一次兼容取值，避免 `uni is not a function`。
 *  2. 别名 `@` 指向 `src`（pages.json / manifest.json 的相对路径仍以 src 为根）；
 *     `__dirname` 在 ESM 配置里不存在，只能走 `import.meta.url`。
 *  3. 工作区内的包以源码形式消费（`main` 指向 `src/index.ts`），因此从预打包里排除，
 *     否则 Vite 会把 TS 源码当依赖预构建，热更新与 `.vue` 单文件组件都会出问题。
 *
 * 卡面默认读取包内 static 资源。微信轻量测试包通过 VITE_MEDIA_ORIGIN
 * 读取同一套图片和音效，原生导航图标随包分发。
 */
const uni = (uniPlugin as unknown as { default?: typeof uniPlugin }).default ?? uniPlugin

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_')
  const nativeDebug =
    mode === 'development' && ['app', 'app-plus'].includes(process.env.UNI_PLATFORM ?? '')
  // A standard HBuilderX base runs on the device, where localhost refers to the device itself.
  const localPlayground = nativeDebug && env.VITE_USE_MOCK === undefined && !env.VITE_API_BASE
  return {
    define: localPlayground ? { 'import.meta.env.VITE_USE_MOCK': JSON.stringify('1') } : {},
    plugins: [uni()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
      // 避免 workspace 包被打成多份，导致 mock store 单例失效（登录时 U16 freeDate 为空）
      dedupe: [
        '@aichar/api-mock',
        '@aichar/shared',
        '@aichar/platform',
        '@aichar/ui',
        '@aichar/game-config',
        'vue',
        'pinia',
      ],
    },
    optimizeDeps: {
      exclude: ['@aichar/shared', '@aichar/platform', '@aichar/ui', '@aichar/api-mock'],
    },
    server: {
      /**
       * 显式绑 IPv4 localhost。
       *
       * 默认情况下 Vite 只监听 `[::1]`（IPv6），本机若有 `http_proxy` 指向 127.0.0.1 的代理，
       * `curl http://127.0.0.1:5173` 会先走代理再回来，拿不到 IPv6 监听 → 502；
       * 内置预览面板同样按 IPv4 访问，会连不上。绑死 127.0.0.1 可让两者都稳定可用。
       */
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
    },
    build: {
      // 小程序主包 ≤1.8MB（02 §6.4），H5 首屏 JS < 200KB(gz)
      target: 'es2018',
      cssCodeSplit: true,
    },
  }
})
