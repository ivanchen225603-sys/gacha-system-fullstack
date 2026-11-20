/**
 * 网格布局纯函数（01 §1.7）：十连结果桌面 5×2 / 移动 3×4；图鉴 5 列 / 3 列。
 * 组件 `useGridLayout` 只是把这里的结果包一层响应式，布局口径只有这一份。
 */

export type Breakpoint = 'mobile' | 'tablet' | 'desktop'

export interface GridLayout {
  cols: number
  rows: number
  gap: number
  breakpoint: Breakpoint
}

/** 断点判定：<768 手机 / 768~1023 平板 / ≥1024 桌面（01 §1.7） */
export function resolveBreakpoint(viewportWidth: number): Breakpoint {
  if (viewportWidth >= 1024) return 'desktop'
  if (viewportWidth >= 768) return 'tablet'
  return 'mobile'
}

/** 十连结果网格 */
export function resultGrid(viewportWidth: number, count = 10): GridLayout {
  const breakpoint = resolveBreakpoint(viewportWidth)
  if (breakpoint === 'desktop') {
    return { cols: 5, rows: Math.ceil(count / 5), gap: 12, breakpoint }
  }
  if (breakpoint === 'tablet') {
    return { cols: 4, rows: Math.ceil(count / 4), gap: 12, breakpoint }
  }
  return { cols: 3, rows: Math.ceil(count / 3), gap: 10, breakpoint }
}

/** 图鉴网格 */
export function galleryGrid(viewportWidth: number): GridLayout {
  const breakpoint = resolveBreakpoint(viewportWidth)
  if (breakpoint === 'desktop') return { cols: 5, rows: 0, gap: 14, breakpoint }
  if (breakpoint === 'tablet') return { cols: 4, rows: 0, gap: 12, breakpoint }
  return { cols: 3, rows: 0, gap: 10, breakpoint }
}

/** 内容宽度（桌面居中 1120px，其余满宽） */
export function contentWidth(viewportWidth: number, maxWidth = 1120): number {
  return resolveBreakpoint(viewportWidth) === 'desktop' ? Math.min(maxWidth, viewportWidth) : viewportWidth
}

/** 是否桌面端（决定 NavBar/PCNav 与 TabBar 二选一） */
export function isDesktop(viewportWidth: number): boolean {
  return resolveBreakpoint(viewportWidth) === 'desktop'
}

/** 内联样式：grid 模板（组件里只做 `:style="gridStyle(...)"`，不写魔法数字） */
export function gridStyle(layout: GridLayout): Record<string, string> {
  return {
    display: 'grid',
    gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
    gap: `${layout.gap}px`,
  }
}
