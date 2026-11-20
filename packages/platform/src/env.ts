/**
 * 构建期开关读取（02 §5.3）—— 全仓库唯一读 `import.meta.env` 的地方。
 *
 * ★★ 三条硬约束（违反其一，mock 开关就会静默失效）：
 *
 *  1. **必须写字面量 `import.meta.env.VITE_xxx`。**
 *     Vite 的 define 替换是编译期**文本级**匹配，不做数据流分析。一旦写成
 *     `const meta = import.meta; meta.env.VITE_USE_MOCK`，替换就不生效，
 *     产物里会原样留下对 `import.meta.env` 的访问；而 ESM 浏览器与小程式运行时
 *     根本没有 `import.meta.env`，取到 `undefined`，开关于是恒为"关"。
 *     本项目曾因此出现"全站 Failed to fetch"（mock 没挂上，请求直接打 localhost:3000）。
 *
 *  2. **不要在 `.env` 之外 hardcode 开关值**：切 mock / 切真后端只改 `.env`。
 *
 *  3. **端判定不在这里做**。真实端由 `adapters/detect.ts` 读
 *     `uni.getSystemInfoSync().uniPlatform` 运行时探测；构建期写死平台会让
 *     "iOS 小程序无钻石支付"这类能力矩阵按构建机而不是按运行端算错。
 */

/** `VITE_USE_MOCK=1` → 走 packages/api-mock 的进程内 mock */
export const USE_MOCK: boolean = import.meta.env.VITE_USE_MOCK === '1'

/** 真实后端地址（仅 `VITE_USE_MOCK=0` 时被请求适配器使用） */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? 'http://localhost:3000'

/** 开发模式判定（Vite 在构建期把 `DEV` / `MODE` 一并内联） */
export const IS_DEV: boolean = import.meta.env.DEV === true || import.meta.env.MODE === 'development'

/** 逻辑平台标识：仅用于日志/埋点标注，不参与能力判定 */
export const ENV_PLATFORM: string = import.meta.env.VITE_PLATFORM ?? 'h5'

export function getEnv(): {
  useMock: boolean
  apiBase: string
  isDev: boolean
  platform: string
} {
  return { useMock: USE_MOCK, apiBase: API_BASE, isDev: IS_DEV, platform: ENV_PLATFORM }
}

// Optional media host for the size-limited WeChat test/release package.
const mediaOrigin = (import.meta.env.VITE_MEDIA_ORIGIN ?? '').replace(/\/+$/, '')
export function mediaUrl(path: string | undefined): string {
  return mediaOrigin && path?.startsWith('/static/') ? mediaOrigin + path : path || ''
}
