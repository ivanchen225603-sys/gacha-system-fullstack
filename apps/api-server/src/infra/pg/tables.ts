/**
 * `MemoryStore` 集合 ↔ PostgreSQL 表的映射（与 deploy/schema.pg.sql 一一对应）。
 *
 * 两类集合：
 *  - `map`：`Map<key, entity>`，表主键列 `k` 就是 Map 的 key（业务代码里 `keyOf(...)` 拼出来的那个），
 *    原样存回去，保证"代码按什么 key 取，库里就按什么 key 存"，不需要逆推 key 规则；
 *  - `list`：数组（批次/记录/流水/券/道具/订单/转化），主键是实体自身 id，
 *    `ord BIGSERIAL` 记录插入顺序；`order` 标明数组在内存里是"新在前"(unshift)还是"旧在前"(push)。
 *
 * 每张表 `data JSONB` 存完整实体（无损还原），`cols` 是投影列（查询/对账/索引用）。
 */
import type { MemoryStore } from '../store.js'

export type ColType = 'text' | 'int' | 'bool' | 'json'

export interface ColDef {
  field: string
  col: string
  type: ColType
}

interface BaseDef {
  /** MemoryStore 上的字段名 */
  name: keyof MemoryStore & string
  table: string
  cols: ColDef[]
  /** 是否在"用户维度"装载（WHERE user_id = $1） */
  scope: 'user' | 'global'
  /** 实体 → user_id（map 的值可能是 number/Set，需要自定义） */
  userIdOf?: (key: string, value: unknown) => string
  /** 实体 ↔ JSONB（Set 等不可直接序列化的值在这里转换） */
  toJson?: (value: unknown) => unknown
  fromJson?: (json: unknown) => unknown
}

export interface MapDef extends BaseDef {
  kind: 'map'
  /** 只装载近期行（毫秒时间列 + 回看窗口），例如幂等键只需 TTL 窗口内 */
  recentBy?: { col: string; windowMs: () => number }
}

export interface ListDef extends BaseDef {
  kind: 'list'
  pkCol: string
  pkOf: (entity: Record<string, unknown>) => string
  /** desc：内存数组新在前（unshift）；asc：旧在前（push） */
  order: 'asc' | 'desc'
  /** 是否受 PG_HISTORY_LIMIT 限制（只装载最近 N 行） */
  limited?: boolean
}

export type CollectionDef = MapDef | ListDef

const c = (field: string, type: ColType = 'text', col?: string): ColDef => ({
  field,
  type,
  col: col ?? field.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`),
})

const userIdPrefix = (key: string): string => key.split(':')[0] ?? key

export function collectionDefs(idemWindowMs: () => number): CollectionDef[] {
  return [
    {
      kind: 'map',
      name: 'users',
      table: 'app_user',
      scope: 'user',
      cols: [c('userId'), c('uid'), c('phone'), c('banned', 'bool'), c('createdAt', 'int')],
    },
    {
      kind: 'map',
      name: 'sessions',
      table: 'user_session',
      scope: 'user',
      cols: [c('userId'), c('expiresAt', 'int'), c('revoked', 'bool')],
    },
    { kind: 'map', name: 'settings', table: 'user_settings', scope: 'user', cols: [c('userId')] },
    {
      kind: 'map',
      name: 'wallets',
      table: 'user_wallet',
      scope: 'user',
      cols: [
        c('userId'),
        c('diamond', 'int'),
        c('ticket', 'int'),
        c('dust', 'int'),
        c('freeToday', 'int'),
        c('freeDate'),
      ],
    },
    {
      kind: 'map',
      name: 'owned',
      table: 'user_card',
      scope: 'user',
      cols: [c('userId'), c('cardId'), c('count', 'int')],
    },
    {
      kind: 'map',
      name: 'pity',
      table: 'user_pity_state',
      scope: 'user',
      cols: [
        c('userId'),
        c('pityGroup'),
        c('totalDrawCount', 'int'),
        c('sinceLastSsr', 'int'),
        c('sinceLastSrAbove', 'int'),
        c('upMissCount', 'int'),
      ],
    },
    {
      kind: 'map',
      name: 'idem',
      table: 'draw_idem',
      scope: 'user',
      cols: [c('userId'), c('state'), c('createdAt', 'int')],
      recentBy: { col: 'created_at', windowMs: idemWindowMs },
    },
    {
      kind: 'map',
      name: 'tasks',
      table: 'user_task_progress',
      scope: 'user',
      cols: [
        c('userId'),
        c('taskId'),
        c('periodKey'),
        c('progress', 'int'),
        c('completedAt', 'int'),
        c('claimedAt', 'int'),
      ],
    },
    { kind: 'map', name: 'daily', table: 'draw_daily_counter', scope: 'user', cols: [c('userId')] },
    { kind: 'map', name: 'counter', table: 'draw_session_counter', scope: 'user', cols: [c('userId')] },
    {
      kind: 'map',
      name: 'poolUsed',
      table: 'user_pool_used',
      scope: 'user',
      cols: [],
      userIdOf: (key) => userIdPrefix(key),
    },
    {
      kind: 'map',
      name: 'announcementRead',
      table: 'announcement_read',
      scope: 'user',
      cols: [],
      userIdOf: (key) => key,
      toJson: (value) => [...(value as Set<string>)].sort(),
      fromJson: (json) => new Set(json as string[]),
    },
    { kind: 'map', name: 'poolVersions', table: 'pool_version', scope: 'global', cols: [] },
    {
      kind: 'list',
      name: 'batches',
      table: 'draw_batch',
      scope: 'user',
      pkCol: 'batch_id',
      pkOf: (e) => String(e.batchId),
      order: 'desc',
      limited: true,
      cols: [
        c('userId'),
        c('poolId'),
        c('requestId'),
        c('times', 'int'),
        c('payType', 'int'),
        c('costAmount', 'int'),
        c('createdAt', 'int'),
      ],
    },
    {
      kind: 'list',
      name: 'records',
      table: 'draw_record',
      scope: 'user',
      pkCol: 'record_id',
      pkOf: (e) => String(e.recordId),
      order: 'desc',
      limited: true,
      cols: [
        c('userId'),
        c('batchId'),
        c('seq', 'int'),
        c('poolId'),
        c('cardId'),
        c('rarity', 'int'),
        c('isUp', 'bool'),
        c('isPityTriggered', 'bool'),
        c('createdAt', 'int'),
      ],
    },
    {
      kind: 'list',
      name: 'ledger',
      table: 'user_currency_log',
      scope: 'user',
      pkCol: 'ledger_id',
      pkOf: (e) => String(e.ledgerId),
      order: 'desc',
      limited: true,
      cols: [
        c('userId'),
        c('currency', 'int'),
        c('bizType'),
        c('changeAmount', 'int'),
        c('balanceAfter', 'int'),
        c('refId'),
        c('createdAt', 'int'),
      ],
    },
    {
      kind: 'list',
      name: 'coupons',
      table: 'user_coupon',
      scope: 'user',
      pkCol: 'coupon_id',
      pkOf: (e) => String(e.couponId),
      order: 'asc',
      cols: [c('userId'), c('status'), c('expireAt', 'int')],
    },
    {
      kind: 'list',
      name: 'items',
      table: 'user_item',
      scope: 'user',
      pkCol: 'item_id',
      pkOf: (e) => String(e.itemId),
      order: 'asc',
      cols: [c('userId'), c('itemType', 'int'), c('count', 'int')],
    },
    {
      kind: 'list',
      name: 'orders',
      table: 'shop_order',
      scope: 'user',
      pkCol: 'order_no',
      pkOf: (e) => String(e.orderNo),
      order: 'desc',
      cols: [
        c('userId'),
        c('itemId'),
        c('requestId'),
        c('quantity', 'int'),
        c('priceDustTotal', 'int'),
        c('createdAt', 'int'),
      ],
    },
    {
      kind: 'list',
      name: 'converts',
      table: 'card_convert_log',
      scope: 'user',
      pkCol: 'k',
      pkOf: (e) => `${String(e.userId)}:${String(e.requestId)}`,
      order: 'asc',
      cols: [
        c('userId'),
        c('cardId'),
        c('count', 'int'),
        c('diamondGain', 'int'),
        c('dustGain', 'int'),
        c('createdAt', 'int'),
      ],
    },
  ]
}
