/**
 * 卡面组（C 组）共用的结构类型。
 *
 * 为什么单独一个文件：`<script setup>` 里不允许 `export`（编译器会报错），
 * 而 `<CardFace>` / `<PityBar>` 的类型需要被页面与 `@aichar/ui` 根出口引用，
 * 所以统一放这里，组件只 `import type`。
 */
import type { CardStyle, Rarity } from '@aichar/shared/types'

/** CardFace 需要的"一张卡"的最小结构（兼容 MyCardItem / PoolCardItem / DrawnCard） */
export interface CardFaceData {
  cardId: string
  name: string
  title?: string
  rarity: Rarity
  style: CardStyle
  color: string
  image?: string
  isUp?: boolean
}

/**
 * PityBar 消费的保底视图。
 * 字段与 `DrawPitySchema` / `PityProgressSchema` 兼容（多传字段不会报错）。
 */
export interface PityView {
  sinceLastSsr: number
  hardAt: number
  softActive: boolean
  upReady: boolean
  usedCount: number
  totalLimit: number
  closed: boolean
  /** 间隔保底：距上次 ≥SR 的抽数 */
  sinceLastSrAbove: number
  /** 间隔保底周期（10） */
  srInterval: number
  /** 间隔保底最低稀有度（4） */
  srIntervalMinRarity: number
}

/** 卡面尺寸档位（三个组件共用，保证 sm/md/lg 视觉一致） */
export type CardSize = 'sm' | 'md' | 'lg'
