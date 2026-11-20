/**
 * 后台鉴权与 RBAC（B01 / B17）。
 *
 * 密码存储用 `scrypt` + 随机盐（Node 内置 `node:crypto`，无需额外依赖）。
 * 首版种子账号把明文口令写在 `admin.state.ts` 里是刻意的 —— 那是**演示账号初始化**，
 * 生产环境这些行必须删掉，改由运维脚本注入哈希。
 */
import { Inject, Injectable } from '@nestjs/common'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { ERROR_CODE } from '@aichar/shared/schema'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { nowTs } from '../../common/envelope.js'
import { APP_CONFIG } from '../../config.js'
import { signJwt } from '../../infra/jwt.js'
import {
  AdminLoginRequestSchema,
  AdminLoginResultSchema,
  AdminRoleListSchema,
  AdminRoleUpsertSchema,
  AdminUserListSchema,
  AdminUserUpsertSchema,
} from './admin.schema.js'
import { AdminStateService } from './admin.state.js'

/** scrypt 参数：N=16384 是 Node 默认下限，单次约 30~50ms，够挡住离线爆破 */
function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(plain, salt, 32).toString('hex')
  return `scrypt$${salt}$${derived}`
}

function verifyPassword(plain: string, stored: string): boolean {
  // 种子账号存的是明文（演示用），带 `scrypt$` 前缀的才是哈希
  if (!stored.startsWith('scrypt$')) return plain === stored
  const [, salt, expected] = stored.split('$')
  if (!salt || !expected) return false
  const actual = scryptSync(plain, salt, 32)
  const target = Buffer.from(expected, 'hex')
  return actual.length === target.length && timingSafeEqual(actual, target)
}

@Injectable()
export class AdminAuthService {
  constructor(@Inject(AdminStateService) private readonly state: AdminStateService) {}

  /** B01 后台登录 */
  login(body: unknown, ip: string) {
    const input = parseOrThrow(AdminLoginRequestSchema, body)
    const admin = this.state.admins.get(input.username)
    if (!admin || !verifyPassword(input.password, admin.password)) {
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号或密码错误')
    }
    if (!admin.enabled) throw new AppError(ERROR_CODE.ACCOUNT_BANNED, '后台账号已禁用')

    admin.lastLoginAt = nowTs()
    const { token, payload } = signJwt(
      { sub: admin.adminId, typ: 'access', platform: 'admin' },
      APP_CONFIG.accessTtlSec,
    )
    this.state.log({
      operator: admin.username,
      action: 'login',
      targetType: 'admin_user',
      targetId: admin.adminId,
      reason: '后台登录',
      ip,
    })

    return AdminLoginResultSchema.parse({
      accessToken: token,
      expiresIn: payload.exp - payload.iat,
      admin: {
        adminId: admin.adminId,
        username: admin.username,
        nickname: admin.nickname,
        role: admin.role,
        permissions: this.state.permissionsOf(admin.role),
      },
    })
  }

  // -------------------------------------------------------------------------
  // B17 RBAC
  // -------------------------------------------------------------------------

  listUsers() {
    const list = [...this.state.admins.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((row) => ({
        adminId: row.adminId,
        username: row.username,
        nickname: row.nickname,
        role: row.role,
        enabled: row.enabled,
        lastLoginAt: row.lastLoginAt,
        createdAt: row.createdAt,
      }))
    return AdminUserListSchema.parse({ list })
  }

  createUser(body: unknown, operator: string) {
    const input = parseOrThrow(AdminUserUpsertSchema, body)
    if (this.state.admins.has(input.username)) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, '账号已存在')
    }
    if (!this.state.roles.has(input.role)) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, `角色不存在：${input.role}`)
    }
    const at = nowTs()
    const row = {
      adminId: this.state.nextId('a'),
      username: input.username,
      password: hashPassword(input.password ?? 'ChangeMe123'),
      nickname: input.nickname ?? input.username,
      role: input.role,
      enabled: input.enabled ?? true,
      lastLoginAt: null,
      createdAt: at,
    }
    this.state.admins.set(row.username, row)
    this.state.log({
      operator,
      action: 'create',
      targetType: 'admin_user',
      targetId: row.adminId,
      after: { username: row.username, role: row.role },
      reason: '新增后台账号',
    })
    return this.toUserDto(row)
  }

  updateUser(username: string, body: unknown, operator: string) {
    const existing = this.state.admins.get(username)
    if (!existing) throw new AppError(ERROR_CODE.NOT_FOUND, '后台账号不存在')
    const input = parseOrThrow(AdminUserUpsertSchema.partial(), body)
    const before = { role: existing.role, enabled: existing.enabled, nickname: existing.nickname }

    if (input.role !== undefined) {
      if (!this.state.roles.has(input.role)) {
        throw new AppError(ERROR_CODE.PARAM_INVALID, `角色不存在：${input.role}`)
      }
      existing.role = input.role
    }
    if (input.nickname !== undefined) existing.nickname = input.nickname
    if (input.enabled !== undefined) existing.enabled = input.enabled
    if (input.password !== undefined) existing.password = hashPassword(input.password)

    this.state.log({
      operator,
      action: 'update',
      targetType: 'admin_user',
      targetId: existing.adminId,
      before,
      after: { role: existing.role, enabled: existing.enabled, nickname: existing.nickname },
      reason: '修改后台账号',
    })
    return this.toUserDto(existing)
  }

  listRoles() {
    return AdminRoleListSchema.parse({ list: [...this.state.roles.values()] })
  }

  upsertRole(body: unknown, operator: string) {
    const input = parseOrThrow(AdminRoleUpsertSchema, body)
    const existing = this.state.roles.get(input.role)
    if (existing?.builtin) {
      throw new AppError(ERROR_CODE.RULE_IMMUTABLE, '内置角色不可修改')
    }
    const all = AdminStateService.allPermissions()
    const unknown = input.permissions.filter((permission) => !all.includes(permission))
    if (unknown.length) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, `未知权限点：${unknown.join(', ')}`)
    }
    const row = { role: input.role, name: input.name, permissions: input.permissions, builtin: false }
    this.state.roles.set(input.role, row)
    this.state.log({
      operator,
      action: existing ? 'update' : 'create',
      targetType: 'admin_role',
      targetId: input.role,
      before: existing,
      after: row,
      reason: '配置角色权限',
    })
    return row
  }

  private toUserDto(row: {
    adminId: string
    username: string
    nickname: string
    role: string
    enabled: boolean
    lastLoginAt: number | null
    createdAt: number
  }) {
    return {
      adminId: row.adminId,
      username: row.username,
      nickname: row.nickname,
      role: row.role,
      enabled: row.enabled,
      lastLoginAt: row.lastLoginAt,
      createdAt: row.createdAt,
    }
  }
}
