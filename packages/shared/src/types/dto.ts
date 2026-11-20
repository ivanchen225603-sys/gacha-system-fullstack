/**
 * DTO 全部由 zod `z.infer` 导出（02 §1.3：**不手写 interface**）。
 * 这个文件只是类型出口，方便 `import type { DrawExecuteResult } from '@aichar/shared/types'`。
 */
export type {
  ApiResponse,
  CursorPage,
  ErrorCodeValue,
} from '../schema/common.js'

export type {
  PityProgress,
  PoolSummary,
  PoolList,
  UpCard,
  PoolDetail,
  PoolCardItem,
  RarityRate,
  PoolRates,
  Bootstrap,
} from '../schema/pool.js'

export type {
  DrawnCard,
  WalletSnapshot,
  ConsumeWarn,
  DrawPity,
  DrawExecuteRequest,
  DrawExecuteResult,
  DrawBatch,
  DrawRequestStatus,
  RateSimulation,
} from '../schema/draw.js'

export type {
  DrawRecordItem,
  DrawRecordList,
  DrawRecordDetail,
  DrawStats,
} from '../schema/record.js'

export type {
  MyCardItem,
  MyCardList,
  CardDetail,
  ConvertRequest,
  ConvertResult,
  MarkReadRequest,
  MarkReadResult,
  CardPaged,
} from '../schema/card.js'

export type {
  Wallet,
  LedgerItem,
  LedgerList,
  Coupon,
  CouponList,
  Item,
  ItemList,
  Task,
  TaskList,
  ClaimRequest,
  ClaimResult,
  ShopItem,
  ShopList,
  RedeemRequest,
  RedeemResult,
} from '../schema/resource.js'

export type {
  ContentBlock,
  AnnouncementItem,
  AnnouncementList,
  AnnouncementDetail,
  FaqItem,
  FaqList,
} from '../schema/content.js'

export type { ComplianceStatus, RealnameRequest, RealnameResult } from '../schema/compliance.js'

export type {
  ShareCard,
  UserSettings,
  UserProfile,
  UpdateSettingsRequest,
  UpdateSettingsResult,
  PityList,
} from '../schema/user.js'

export type {
  LoginType,
  LoginRequest,
  LoginResult,
  RefreshRequest,
  RefreshResult,
  LogoutResult,
} from '../schema/auth.js'
