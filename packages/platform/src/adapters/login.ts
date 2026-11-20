/**
 * 登录适配器（01 §6.5 第 10 项）：sms / wechat / password 三类入口，三端统一返回 { code, type }。
 * M0 只是拿到"可以换 token 的凭证"，真正的换 token 在 A01。
 */
import type { LoginAdapter, LoginType } from '../types.js'
import { getUni } from './uni-env.js'

export function createLogin(kind: 'web' | 'uni'): LoginAdapter {
  return {
    async login(type: LoginType, params?: Record<string, string>): Promise<{ code: string; type: LoginType }> {
      if (type === 'wechat' && kind === 'uni') {
        const uni = getUni()
        if (uni?.login) {
          return new Promise((resolve) => {
            uni.login?.({
              provider: 'weixin',
              success: (res: { code?: string }) => resolve({ code: res?.code ?? 'mock-code', type }),
              fail: () => resolve({ code: 'mock-code', type }),
            })
          })
        }
      }
      // H5 / 短信 / 密码：M0 直接用入参里的验证码当凭证（mock 下任意验证码通过）
      return { code: params?.code ?? params?.password ?? 'mock-code', type }
    },
  }
}
