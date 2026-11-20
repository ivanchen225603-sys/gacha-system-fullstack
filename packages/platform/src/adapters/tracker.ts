/**
 * 埋点适配器（01 §6.5 第 13 项）：H5 用 sendBeacon，小程序用 uni.request 批量上报。
 * M0 无后端：事件只在内存里缓冲 + dev 环境打印，绝不发网络请求。
 */
import type { TrackerAdapter } from '../types.js'
import { getUni } from './uni-env.js'

interface TrackEvent {
  event: string
  payload: Record<string, unknown>
  at: number
}

const MAX_BUFFER = 50

export function createTracker(kind: 'web' | 'uni', isDev: boolean): TrackerAdapter {
  let buffer: TrackEvent[] = []

  const flushViaWeb = (events: TrackEvent[]): void => {
    const nav = (globalThis as unknown as { navigator?: { sendBeacon?: (url: string, data: Blob) => boolean } }).navigator
    if (!nav?.sendBeacon) return
    try {
      nav.sendBeacon('/api/v1/track', new Blob([JSON.stringify(events)], { type: 'application/json' }))
    } catch {
      /* 埋点失败不影响业务 */
    }
  }

  const flushViaUni = (events: TrackEvent[]): void => {
    const uni = getUni()
    if (!uni?.request) return
    try {
      uni.request({
        url: '/api/v1/track',
        method: 'POST',
        data: { events },
      })
    } catch {
      /* ignore */
    }
  }

  return {
    track(event: string, payload: Record<string, unknown> = {}): void {
      const item: TrackEvent = { event, payload, at: Date.now() }
      buffer.push(item)
      if (isDev) console.info('[track]', event, payload)
      if (buffer.length >= MAX_BUFFER) void this.flush()
    },
    async flush(): Promise<void> {
      if (buffer.length === 0) return
      const events = buffer
      buffer = []
      if (kind === 'web') flushViaWeb(events)
      else flushViaUni(events)
    },
  }
}
