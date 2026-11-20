/**
 * mock 内存态持久化：刷新 H5 页面后仍保留登录后的钱包、图鉴、抽卡记录。
 * 小程序同样走 storage（若运行环境提供 localStorage 或 uni storage 则由调用方写入；
 * 这里只依赖 Web Storage，H5 直接可用）。
 *
 * 设置页「重置模拟数据」会清掉这份快照并重新播种。
 */
import type { MockStore } from './store.js'

export const MOCK_PERSIST_KEY = 'aichar.mock.store.v1'

function memory(): Storage | null {
  try {
    const ls = (globalThis as unknown as { localStorage?: Storage }).localStorage
    return ls ?? null
  } catch {
    return null
  }
}

export function persistStore(store: MockStore): void {
  const ls = memory()
  if (!ls) return
  try {
    ls.setItem(MOCK_PERSIST_KEY, JSON.stringify(store))
  } catch {
    // 配额满等失败忽略：内存态仍可用，只是刷新会回到初始种子
  }
}

export function loadPersistedStore(): MockStore | null {
  const ls = memory()
  if (!ls) return null
  try {
    const raw = ls.getItem(MOCK_PERSIST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as MockStore
    if (!parsed || typeof parsed !== 'object' || !parsed.wallet || !parsed.wallet.freeDate) return null
    return parsed
  } catch {
    return null
  }
}

export function clearPersistedStore(): void {
  const ls = memory()
  if (!ls) return
  try {
    ls.removeItem(MOCK_PERSIST_KEY)
  } catch {
    /* ignore */
  }
}
