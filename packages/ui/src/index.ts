/**
 * `@aichar/ui` 显式导出（禁 `export *`，便于摇树；02 §1.5）。
 *
 * A 组基座 9 个 + B 组布局 5 个 + C 组卡面 5 个。
 * D 组（业务块）在 S4/S5 追加，追加时只改本文件，不动页面。
 *
 * ★ 页面只准引 `CardArt`，不准直接引 `CardPlaceholder`（D12）；
 *   `CardPlaceholder` 仍导出，仅为了预览页/文档页能单独展示它。
 */
import type { DefineComponent } from 'vue'

export { default as Button } from './base/Button.vue'
export { default as Tag } from './base/Tag.vue'
export { default as Chip } from './base/Chip.vue'
export { default as Toast } from './base/Toast.vue'
export { default as Modal } from './base/Modal.vue'
export { default as ConfirmModal } from './base/ConfirmModal.vue'
export { default as SectionTitle } from './base/SectionTitle.vue'
export { default as EmptyState } from './base/EmptyState.vue'
export { default as AsyncState } from './base/AsyncState.vue'
export { default as SafeArea } from './base/SafeArea.vue'
export { default as ScrollContainer } from './base/ScrollContainer.vue'
export { default as NavBar } from './base/NavBar.vue'
export { default as TabBar } from './base/TabBar.vue'
export { default as PCNav } from './base/PCNav.vue'

// C 组：卡面与稀有度
export { default as CardPlaceholder } from './card/CardPlaceholder.vue'
export { default as CardArt } from './card/CardArt.vue'
export { default as CardFace } from './card/CardFace.vue'
export { default as RarityBadge } from './card/RarityBadge.vue'
export { default as PityBar } from './card/PityBar.vue'

export type { ConfirmAction } from './base/ConfirmModal.vue'
export type { TabItem } from './base/TabBar.vue'
export type { PCNavItem } from './base/PCNav.vue'
export type { CardFaceData, PityView, CardSize } from './card/types.js'

/** A+B 组组件清单（预览页/文档页按它渲染，避免漏组件） */
export const BASE_COMPONENTS: string[] = [
  'Button',
  'Tag',
  'Chip',
  'Toast',
  'Modal',
  'ConfirmModal',
  'SectionTitle',
  'EmptyState',
  'AsyncState',
  'SafeArea',
  'ScrollContainer',
  'NavBar',
  'TabBar',
  'PCNav',
]

/** C 组组件清单（S3） */
export const CARD_COMPONENTS: string[] = [
  'CardPlaceholder',
  'CardArt',
  'CardFace',
  'RarityBadge',
  'PityBar',
]

/** 供类型收敛用（SFC 的 default export 类型） */
export type UIComponent = DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>

