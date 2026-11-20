/**
 * 后台的**可变状态**（与用户端 `MemoryStore` 刻意分开）。
 *
 * 为什么分开：用户端 store 存的是"玩家资产与流水"，必须账实相符、可审计；
 * 后台这份存的是"配置草稿与发布历史"，本质是**版本化的配置编辑**，两者的
 * 生命周期、备份策略、回滚方式完全不同。混在一张 Map 里会让"回滚配置"
 * 变成"回滚用户数据"级别的操作，风险不可接受。
 *
 * 生产形态下这里对应 `card_pool` / `card` / `guarantee_rule` /
 * `pool_version` / `card_stock` / `admin_user` / `admin_role` / `audit_log` 八张表。
 */
import { Injectable } from '@nestjs/common'
import { CARDS, POOLS, RULES } from '@aichar/game-config'
import { nowTs } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { ERROR_CODE } from '@aichar/shared/schema'
import type { PityRule } from '@aichar/shared/domain'
import { RULE } from '../../infra/rule.js'
import type {
  AdminCard,
  AdminPool,
  AdminRule,
  AdminVersionItem,
  PublishAction,
} from './admin.schema.js'

export interface AdminUserRow {
  adminId: string
  username: string
  password: string
  nickname: string
  role: string
  enabled: boolean
  lastLoginAt: number | null
  createdAt: number
}

export interface AdminRoleRow {
  role: string
  name: string
  permissions: string[]
  builtin: boolean
}

export interface AuditLogRow {
  logId: string
  operator: string
  action: string
  targetType: string
  targetId: string
  before: string
  after: string
  reason: string
  ip: string
  createdAt: number
}

export interface PublishedPool { pool: AdminPool; rule: PityRule }

/** 后台配置文档（PG 持久化形态） */
export interface AdminStateDoc {
  seq: number
  published?: Array<[string, PublishedPool]>
  pools: Array<[string, AdminPool]>
  cards: Array<[string, AdminCard]>
  rules: Array<[string, AdminRule]>
  versions: Array<[string, AdminVersionItem[]]>
  stocks: Array<[string, number]>
  schedules: Array<[string, Array<{ startAt: number; endAt: number }>]>
  admins: Array<[string, AdminUserRow]>
  roles: Array<[string, AdminRoleRow]>
}

/** 权限点：`模块:动作`，粒度到"能不能点这个按钮" */
const ALL_PERMISSIONS = [
  'pool:read',
  'pool:write',
  'pool:publish',
  'card:read',
  'card:write',
  'rule:read',
  'rule:write',
  'stock:read',
  'stock:write',
  'record:read',
  'dashboard:read',
  'audit:read',
  'rbac:write',
]

@Injectable()
export class AdminStateService {
  /** 卡池配置（草稿与线上共用一行，`status` 区分） */
  readonly published = new Map<string, PublishedPool>()
  readonly pools = new Map<string, AdminPool>()
  readonly cards = new Map<string, AdminCard>()
  readonly rules = new Map<string, AdminRule>()
  /** 每个卡池的发布历史（新在前） */
  readonly versions = new Map<string, AdminVersionItem[]>()
  /** 限量库存 `poolId:cardId` → 总量 */
  readonly stocks = new Map<string, number>()
  /** 多时间窗排期 `poolId` → windows */
  readonly schedules = new Map<string, Array<{ startAt: number; endAt: number }>>()
  readonly audit: AuditLogRow[] = []
  readonly admins = new Map<string, AdminUserRow>()
  readonly roles = new Map<string, AdminRoleRow>()

  private seq = 0

  constructor() {
    this.seed()
    for (const pool of this.pools.values()) this.capture(pool.id)
  }

  nextId(prefix: string): string {
    this.seq += 1
    return `${prefix}-${String(this.seq).padStart(8, '0')}`
  }

  /**
   * 导出可持久化的配置文档（`STORE_DRIVER=pg` 时写 `admin_state_doc`）。
   * 审计日志不在文档里 —— 它单独落 `audit_log` 表（只追加）。
   */
  exportDoc(): AdminStateDoc {
    return {
      seq: this.seq,
      published: [...this.published.entries()],
      pools: [...this.pools.entries()],
      cards: [...this.cards.entries()],
      rules: [...this.rules.entries()],
      versions: [...this.versions.entries()],
      stocks: [...this.stocks.entries()],
      schedules: [...this.schedules.entries()],
      admins: [...this.admins.entries()],
      roles: [...this.roles.entries()],
    }
  }

  /** 用库里的文档整体替换内存态（在后台全局锁内调用，保证多进程看到同一份配置） */
  importDoc(doc: AdminStateDoc, audit: AuditLogRow[]): void {
    const fill = <V>(target: Map<string, V>, rows: Array<[string, V]>): void => {
      target.clear()
      for (const [key, value] of rows) target.set(key, value)
    }
    this.seq = doc.seq
    fill(this.pools, doc.pools)
    fill(this.cards, doc.cards)
    fill(this.rules, doc.rules)
    this.published.clear()
    if (doc.published) fill(this.published, doc.published)
    else for (const pool of this.pools.values()) {
      // Legacy fixtures advertised aliases while the engine always used RULE.
      if (!this.rules.has(pool.ruleVersion)) pool.ruleVersion = RULE.ruleVersion
      this.capture(pool.id)
    }
    fill(this.versions, doc.versions)
    fill(this.stocks, doc.stocks)
    fill(this.schedules, doc.schedules)
    fill(this.admins, doc.admins)
    fill(this.roles, doc.roles)
    this.audit.length = 0
    this.audit.push(...audit)
  }

  /** Capture only on a publish action; editing a draft never mutates a published snapshot. */
  capture(poolId: string): void {
    const pool = this.requirePool(poolId)
    const rule = this.rules.get(pool.ruleVersion)
    if (!rule) throw new AppError(ERROR_CODE.CONFIG_INVALID, '保底规则版本不存在')
    this.published.set(poolId, structuredClone({ pool, rule }))
  }

  private seed(): void {
    const at = nowTs()

    for (const pool of POOLS) {
      this.pools.set(pool.id, {
        id: pool.id,
        code: pool.code,
        name: pool.name,
        type: pool.type,
        pityGroup: pool.pityGroup,
        startAt: pool.startAt,
        endAt: pool.endAt,
        totalLimit: pool.totalLimit,
        dailyLimit: pool.dailyLimit,
        hasFree: pool.hasFree,
        hasUp: pool.hasUp,
        costSingle: pool.costSingle,
        costTen: pool.costTen,
        costType: pool.costType,
        ruleVersion: RULE.ruleVersion,
        up5: [...pool.up5],
        up4: [...pool.up4],
        off5: [...pool.off5],
        pool5: [...pool.pool5],
        pool4: [...pool.pool4],
        pool3: [...pool.pool3],
        pool2: [...(pool.pool2 ?? [])],
        status: pool.status as AdminPool['status'],
        coverUrl: pool.coverUrl,
        tagline: pool.tagline,
        desc: pool.desc,
        shareWith: pool.shareWith,
        sortWeight: pool.sortWeight,
        version: 1,
        updatedAt: at,
        updatedBy: 'system',
      })
      this.versions.set(pool.id, [
        {
          version: 1,
          action: 'ONLINE',
          status: pool.status as AdminPool['status'],
          grayRatio: 0,
          reason: '初始配置导入',
          operator: 'system',
          createdAt: at,
        },
      ])
    }

    for (const card of CARDS) {
      this.cards.set(card.id, {
        id: card.id,
        code: card.code ?? card.id,
        name: card.name,
        title: card.title,
        rarity: card.rarity,
        series: card.series,
        attr: card.attr,
        color: card.color,
        style: card.style,
        tagline: card.tagline,
        description: card.description,
        imageUrl: card.imageUrl,
        thumbUrl: card.thumbUrl,
        rarityEffect: card.rarityEffect,
        isLimited: card.isLimited ?? false,
        totalStock: card.totalStock ?? 0,
      })
      // 限量卡才需要库存管理；不限量卡不进 stocks（B12 只列"被限量管理过"的）
      if (card.isLimited) {
        for (const pool of POOLS) {
          const inPool = [
            ...pool.up5,
            ...pool.up4,
            ...pool.off5,
            ...pool.pool5,
            ...pool.pool4,
            ...pool.pool3,
            ...(pool.pool2 ?? []),
          ].includes(card.id)
          if (inPool) this.stocks.set(`${pool.id}:${card.id}`, card.totalStock ?? 0)
        }
      }
    }

    this.rules.set(RULE.ruleVersion, {
      id: this.nextId('rule'),
      ruleVersion: RULE.ruleVersion,
      hardRarity: RULE.hardRarity,
      hardAt: RULE.hardAt,
      softRarity: RULE.softRarity,
      softStartAt: RULE.softStartAt,
      stepPerDraw: RULE.stepPerDraw,
      baseRate5: RULE.baseRate5,
      baseRate4: RULE.baseRate4,
      baseRate3: RULE.baseRate3,
      srInterval: RULE.srInterval,
      srIntervalMinRarity: RULE.srIntervalMinRarity,
      upRate: RULE.upRate,
      upMissThreshold: RULE.upMissThreshold,
      status: 2,
      updatedAt: at,
      updatedBy: 'system',
    })

    // 内置角色：超管 / 运营 / 财务（只读流水与看板）
    this.roles.set('super_admin', {
      role: 'super_admin',
      name: '超级管理员',
      permissions: [...ALL_PERMISSIONS],
      builtin: true,
    })
    this.roles.set('operator', {
      role: 'operator',
      name: '运营',
      permissions: [
        'pool:read',
        'pool:write',
        'pool:publish',
        'card:read',
        'card:write',
        'rule:read',
        'stock:read',
        'stock:write',
        'record:read',
        'dashboard:read',
      ],
      builtin: true,
    })
    this.roles.set('auditor', {
      role: 'auditor',
      name: '审计',
      permissions: ['pool:read', 'card:read', 'rule:read', 'record:read', 'dashboard:read', 'audit:read'],
      builtin: true,
    })

    this.admins.set('admin', {
      adminId: 'a_0001',
      username: 'admin',
      password: 'admin123',
      nickname: '系统管理员',
      role: 'super_admin',
      enabled: true,
      lastLoginAt: null,
      createdAt: at,
    })
    this.admins.set('ops', {
      adminId: 'a_0002',
      username: 'ops',
      password: 'ops123',
      nickname: '运营小王',
      role: 'operator',
      enabled: true,
      lastLoginAt: null,
      createdAt: at,
    })
  }

  /** 写审计日志（所有写操作必须调用；B16 的数据来源） */
  log(input: {
    operator: string
    action: string
    targetType: string
    targetId: string
    before?: unknown
    after?: unknown
    reason?: string
    ip?: string
  }): AuditLogRow {
    const row: AuditLogRow = {
      logId: this.nextId('audit'),
      operator: input.operator,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      before: input.before === undefined ? '' : JSON.stringify(input.before),
      after: input.after === undefined ? '' : JSON.stringify(input.after),
      reason: input.reason ?? '',
      ip: input.ip ?? '',
      createdAt: nowTs(),
    }
    this.audit.unshift(row)
    return row
  }

  /** 发布动作 → 配置状态（与 `PoolStatus` 同口径：0 草稿 / 1 灰度 / 2 上线 / 3 下线） */
  statusOf(action: PublishAction): AdminPool['status'] {
    if (action === 'DRAFT') return 0
    if (action === 'GRAY') return 1
    if (action === 'ONLINE') return 2
    if (action === 'OFFLINE') return 3
    return 2
  }

  requirePool(poolId: string): AdminPool {
    const pool = this.pools.get(poolId)
    if (!pool) throw new AppError(ERROR_CODE.NOT_FOUND, '卡池不存在')
    return pool
  }

  requireCard(cardId: string): AdminCard {
    const card = this.cards.get(cardId)
    if (!card) throw new AppError(ERROR_CODE.NOT_FOUND, '卡牌不存在')
    return card
  }

  /** 当前生效规则的版本号（`card_pool.rule_version` 的默认值） */
  effectiveRuleVersion(): string {
    return RULES.ruleVersion
  }

  permissionsOf(role: string): string[] {
    return this.roles.get(role)?.permissions ?? []
  }

  /** 提供给客户端的权限点全集（前端用来决定是否渲染按钮） */
  static allPermissions(): string[] {
    return [...ALL_PERMISSIONS]
  }
}

export type { AdminRule }
