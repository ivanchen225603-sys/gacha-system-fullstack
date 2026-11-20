/**
 * 存储适配器（01 §6.5 第 11 项）。
 * - H5：`localStorage`（隐私模式会抛错 → try/catch 降级到内存）
 * - 小程序/App：`uni.setStorageSync`，**单 key ≤ 1MB，超限静默失败** → 这里主动兜一层
 */
import type { StorageAdapter } from '../types.js'
import { getUni } from './uni-env.js'

const MP_SINGLE_KEY_LIMIT = 1024 * 1024

const memory = new Map<string, string>()

function memoryStorage(): StorageAdapter {
  return {
    get<T>(key: string): T | null {
      const raw = memory.get(key)
      if (raw === undefined) return null
      try {
        return JSON.parse(raw) as T
      } catch {
        return null
      }
    },
    set<T>(key: string, value: T): void {
      try {
        memory.set(key, JSON.stringify(value))
      } catch {
        /* 忽略循环引用等极端情况 */
      }
    },
    remove(key: string): void {
      memory.delete(key)
    },
  }
}

export function createStorage(kind: 'local' | 'uni'): StorageAdapter {
  if (kind === 'uni') {
    const uni = getUni()
    if (!uni?.setStorageSync || !uni.getStorageSync) return memoryStorage()
    return {
      get<T>(key: string): T | null {
        try {
          const value = uni.getStorageSync?.(key)
          if (value === '' || value === undefined || value === null) return null
          return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T)
        } catch {
          return null
        }
      },
      set<T>(key: string, value: T): void {
        try {
          const serialized = JSON.stringify(value)
          if (serialized.length > MP_SINGLE_KEY_LIMIT) {
            console.warn(`[platform/storage] key "${key}" 超过小程序单 key 1MB 限制，已跳过写入`)
            return
          }
          uni.setStorageSync?.(key, serialized)
        } catch (error) {
          console.warn('[platform/storage] 写入失败（小程序会静默失败，这里显式告警）', error)
        }
      },
      remove(key: string): void {
        try {
          uni.removeStorageSync?.(key)
        } catch {
          /* ignore */
        }
      },
    }
  }

  const local = (globalThis as unknown as { localStorage?: Storage }).localStorage
  if (!local) return memoryStorage()

  return {
    get<T>(key: string): T | null {
      try {
        const raw = local.getItem(key)
        if (raw === null) return null
        return JSON.parse(raw) as T
      } catch {
        return null
      }
    },
    set<T>(key: string, value: T): void {
      try {
        local.setItem(key, JSON.stringify(value))
      } catch {
        // 隐私模式 / 配额超限：降级到内存，保证功能不崩
        memoryStorage().set(key, value)
      }
    },
    remove(key: string): void {
      try {
        local.removeItem(key)
      } catch {
        /* ignore */
      }
    },
  }
}

/** 项目中用到的 storage key（集中管理，避免拼写漂移） */
export const STORAGE_KEYS = {
  THEME_ID: 'themeId',
  ACCESS_TOKEN: 'accessToken',
  REFRESH_TOKEN: 'refreshToken',
  SETTINGS: 'settings',
  THEME_RESUME_DRAW: 'themeResumeDraw',
} as const
