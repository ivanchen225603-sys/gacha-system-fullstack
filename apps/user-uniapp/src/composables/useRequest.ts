/**
 * 统一请求态封装（loading / error / retry）。
 *
 * 页面只写：
 *   const { state, data, error, run } = useRequest(fetchPools)
 *   onMounted(run)
 *
 * 这样"只有成功态"的页面写法在结构上就不成立（02 §3.3 DoD 第 2 条）。
 */
import { ref, type Ref } from 'vue'

export type RequestState = 'idle' | 'loading' | 'error' | 'ready'

export interface UseRequestReturn<T> {
  state: Ref<RequestState>
  data: Ref<T | null>
  error: Ref<string>
  run: () => Promise<T | null>
  reset: () => void
}

export function useRequest<T>(loader: () => Promise<T>, options: { immediate?: boolean } = {}): UseRequestReturn<T> {
  const state = ref<RequestState>('idle') as Ref<RequestState>
  const data = ref<T | null>(null) as Ref<T | null>
  const error = ref<string>('')

  async function run(): Promise<T | null> {
    state.value = 'loading'
    error.value = ''
    try {
      const result = await loader()
      data.value = result
      state.value = 'ready'
      return result
    } catch (err) {
      error.value = err instanceof Error && err.message ? err.message : '加载失败，请稍后重试'
      state.value = 'error'
      return null
    }
  }

  function reset(): void {
    state.value = 'idle'
    data.value = null
    error.value = ''
  }

  if (options.immediate) {
    // 调用方通常在 onMounted 里再调一次；这里给 immediate 只用于"组件内一次性加载"
    void run()
  }

  return { state, data, error, run, reset }
}
