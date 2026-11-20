/**
 * 布局适配器（01 §6.5 第 1、2 项 + §1.7 三档断点）。
 * 内容宽度、是否桌面、安全区全部从这里出，页面禁止手写断点数字。
 */
import { contentWidth as computeContentWidth, isDesktop as computeIsDesktop, resolveBreakpoint } from '@aichar/shared/domain'
import type { LayoutAdapter, LayoutInfo } from '../types.js'
import { getMenuButtonRect, getUni } from './uni-env.js'

interface WindowMetrics {
  width: number
  height: number
  safeTop: number
  safeBottom: number
  capsulePadRight: number
  navBarHeight: number
}

/** 8px gap between custom nav content and the WeChat capsule. */
const CAPSULE_GAP_PX = 8

function readCapsule(windowWidth: number, safeTop: number): { capsulePadRight: number; navBarHeight: number } {
  const rect = getMenuButtonRect()
  if (!rect) return { capsulePadRight: 0, navBarHeight: 0 }
  const left =
    rect.left ??
    (typeof rect.right === 'number' && typeof rect.width === 'number' ? rect.right - rect.width : 0)
  const capsulePadRight = left > 0 ? Math.max(0, windowWidth - left + CAPSULE_GAP_PX) : 0
  // Official pattern: gap above the capsule equals gap below (menu.top - statusBar).
  const gap = Math.max(0, rect.top - safeTop)
  const navBarHeight = safeTop + gap + rect.height + gap
  return { capsulePadRight, navBarHeight }
}

function readMetrics(): WindowMetrics {
  const uni = getUni()
  if (uni?.getWindowInfo) {
    try {
      const info = uni.getWindowInfo() as {
        windowWidth?: number
        windowHeight?: number
        safeArea?: { top?: number; bottom?: number }
        screenHeight?: number
        statusBarHeight?: number
      }
      const height = info.windowHeight ?? info.screenHeight ?? 667
      const width = info.windowWidth ?? 375
      const safeTop = info.statusBarHeight ?? info.safeArea?.top ?? 0
      return {
        width,
        height,
        safeTop,
        safeBottom: Math.max(0, height - (info.safeArea?.bottom ?? height)),
        ...readCapsule(width, safeTop),
      }
    } catch {
      /* fallthrough */
    }
  }
  const win = globalThis as unknown as { innerWidth?: number; innerHeight?: number }
  const width = win.innerWidth ?? 375
  return {
    width,
    height: win.innerHeight ?? 667,
    safeTop: 0,
    safeBottom: 0,
    ...readCapsule(width, 0),
  }
}

function toLayoutInfo(metrics: WindowMetrics, landscapeStage: boolean): LayoutInfo {
  return {
    width: metrics.width,
    height: metrics.height,
    breakpoint: resolveBreakpoint(metrics.width),
    contentWidth: computeContentWidth(metrics.width),
    isDesktop: computeIsDesktop(metrics.width) || (landscapeStage && metrics.width > metrics.height),
    safeTop: metrics.safeTop,
    safeBottom: metrics.safeBottom,
    capsulePadRight: metrics.capsulePadRight,
    navBarHeight: metrics.navBarHeight,
  }
}

export function createLayout(landscapeStage = false): LayoutAdapter {
  const listeners = new Set<(info: LayoutInfo) => void>()

  const emit = (): void => {
    const info = toLayoutInfo(readMetrics(), landscapeStage)
    for (const listener of listeners) listener(info)
  }

  if (typeof (globalThis as { addEventListener?: unknown }).addEventListener === 'function') {
    const win = globalThis as unknown as Window
    win.addEventListener('resize', emit)
  }
  getUni()?.onWindowResize?.(() => emit())

  return {
    get(): LayoutInfo {
      return toLayoutInfo(readMetrics(), landscapeStage)
    },
    subscribe(listener: (info: LayoutInfo) => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
