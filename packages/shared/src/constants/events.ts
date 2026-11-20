/**
 * 埋点事件名（集中一处，禁止页面里手写字符串）。
 */
export const EVENTS = {
  APP_LAUNCH: 'app_launch',
  LOGIN_SUCCESS: 'login_success',
  POOL_VIEW: 'pool_view',
  DRAW_CONFIRM_OPEN: 'draw_confirm_open',
  DRAW_EXECUTE: 'draw_execute',
  DRAW_SUCCESS: 'draw_success',
  DRAW_PENDING: 'draw_pending',
  DRAW_FAILED: 'draw_failed',
  REVEAL_FINISH: 'reveal_finish',
  CONSUME_WARN_SHOW: 'consume_warn_show',
  CONSUME_WARN_ACTION: 'consume_warn_action',
  CARD_ART_FALLBACK: 'card_art_fallback',
  CARD_CONVERT: 'card_convert',
  TASK_CLAIM: 'task_claim',
  SHOP_REDEEM: 'shop_redeem',
  THEME_SWITCH: 'theme_switch',
  PAY_CAPABILITY_MISS: 'pay_capability_miss',
} as const

export type EventName = (typeof EVENTS)[keyof typeof EVENTS]
