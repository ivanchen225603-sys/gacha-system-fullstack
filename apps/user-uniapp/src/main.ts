import { createSSRApp, watch } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import '@aichar/design-tokens/tokens.css'
import '@aichar/design-tokens/card-styles.css'
import './styles/global.scss'
import { USE_MOCK, createPlatform } from '@aichar/platform'
import { bootstrapMock } from '@aichar/api-mock'
import { exposeOfficialUni } from './expose-uni'
import { bindSessionRecovery } from './composables/sessionRecovery'
import { useUserStore } from './stores/user'
import { useCollectionStore } from './stores/collection'
import { useDrawStore } from './stores/draw'
import { useHistoryStore } from './stores/history'

/**
 * uni-app 三端统一入口。
 *
 * 启动顺序（固定，不要调换）：
 *  1. exposeOfficialUni() —— 把官方路由等 API 打进 H5 包并挂到 globalThis.uni
 *  2. createPlatform() —— 探测端、建 HttpClient、挂 mock 拦截器（USE_MOCK=1 时）
 *  3. bootstrapMock()  —— 装载内存数据（刷新页面即重置）；只有 mock 模式才需要
 *  4. mount
 */
function readSearch(): string {
  const globalObject = globalThis as unknown as { location?: { search?: string } }
  return globalObject.location?.search ?? ''
}

export function createApp() {
  exposeOfficialUni()

  const app = createSSRApp(App)
  const pinia = createPinia()
  app.use(pinia)

  createPlatform()
  const user = useUserStore(pinia)
  bindSessionRecovery(user)
  watch(() => user.accessToken, (next, previous) => {
    if (previous && !next) {
      useCollectionStore(pinia).reset()
      useDrawStore(pinia).reset()
      useHistoryStore(pinia).reset()
    }
  }, { flush: 'sync' })

  if (USE_MOCK) {
    // `?force=xxx` 场景参数在这里被解析（H5）；小程序用 storage 里的场景值
    bootstrapMock({ search: readSearch() })
  }

  return { app }
}
