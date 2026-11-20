/// <reference types="@dcloudio/types" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

// 全局 CSS 产物（由 packages/design-tokens 生成，构建前必须先跑 pnpm gen:tokens）
declare module '@aichar/design-tokens/tokens.css'
declare module '@aichar/design-tokens/card-styles.css'

interface ImportMetaEnv {
  readonly VITE_USE_MOCK?: string
  readonly VITE_MEDIA_ORIGIN?: string
  readonly VITE_API_BASE?: string
  readonly VITE_PLATFORM?: string
  /** Vite 内置：开发模式标记，构建期被内联为 true/false */
  readonly DEV?: boolean
  /** Vite 内置：当前模式字符串（development / production） */
  readonly MODE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
