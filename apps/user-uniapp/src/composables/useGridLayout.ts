/**
 * 网格布局 composable：把 `shared/domain/gridLayout` 的纯函数包一层响应式。
 *
 * 页面只写 `:style="gridStyle"`，不写任何 `repeat(5, 1fr)` 之类魔法数字
 * （十连桌面 5×2 / 平板 4 列 / 移动 3×4，口径唯一）。
 */
import { computed, onBeforeUnmount, ref, type ComputedRef } from 'vue'
import { getPlatform } from '@aichar/platform'
import { galleryGrid, gridStyle as toStyle, resultGrid, type GridLayout } from '@aichar/shared/domain'

export interface UseGridLayoutReturn {
  /** 当前视口宽度 */
  width: ReturnType<typeof ref<number>>
  /** 十连结果网格 */
  result: ComputedRef<GridLayout>
  /** 图鉴网格 */
  gallery: ComputedRef<GridLayout>
  /** 十连网格的内联样式 */
  resultStyle: ComputedRef<Record<string, string>>
  /** 图鉴网格的内联样式 */
  galleryStyle: ComputedRef<Record<string, string>>
}

export function useGridLayout(): UseGridLayoutReturn {
  const platform = getPlatform()
  const width = ref<number>(platform.layout.get().width)

  const unsubscribe = platform.layout.subscribe((info) => {
    width.value = info.width
  })

  onBeforeUnmount(() => {
    unsubscribe()
  })

  const result = computed<GridLayout>(() => resultGrid(width.value, 10))
  const gallery = computed<GridLayout>(() => galleryGrid(width.value))

  return {
    width,
    result,
    gallery,
    resultStyle: computed<Record<string, string>>(() => toStyle(result.value)),
    galleryStyle: computed<Record<string, string>>(() => toStyle(gallery.value)),
  }
}
