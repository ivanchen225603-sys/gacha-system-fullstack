/**
 * 分享（01 §6.5 第 9 项）：小程序 `onShareAppMessage`、Web Share API、复制链接兜底。
 */
import type { ShareAdapter, SharePayload } from '../types.js'
import { getUni } from './uni-env.js'

export function createShare(kind: 'web' | 'uni'): ShareAdapter {
  return {
    async share(payload: SharePayload): Promise<'shared' | 'copied' | 'unsupported'> {
      if (kind === 'uni') {
        const uni = getUni()
        // 小程序的分享必须由用户手势触发（button open-type="share"），这里只负责复制 path 兜底
        if (uni?.setClipboardData) {
          try {
            uni.setClipboardData({ data: `${payload.title} ${payload.path}` })
            return 'copied'
          } catch {
            return 'unsupported'
          }
        }
        return 'unsupported'
      }

      const nav = (globalThis as unknown as {
        navigator?: {
          share?: (data: { title: string; text?: string; url?: string }) => Promise<void>
          clipboard?: { writeText?: (text: string) => Promise<void> }
        }
      }).navigator

      if (nav?.share) {
        try {
          await nav.share({ title: payload.title, url: payload.path })
          return 'shared'
        } catch {
          // 用户取消或浏览器拒绝：继续走复制兜底
        }
      }
      if (nav?.clipboard?.writeText) {
        await nav.clipboard.writeText(`${payload.title} ${payload.path}`)
        return 'copied'
      }
      return 'unsupported'
    },
  }
}
