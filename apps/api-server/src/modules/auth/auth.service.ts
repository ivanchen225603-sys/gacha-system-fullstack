/**
 * 鉴权服务：A01 登录 / A02 刷新 / A03 登出（01 §5.2.7）。
 *
 * 三条设计约束（改代码前先读）：
 *  1. **refresh 也要落 `sessions`**：只登记 access 的话，登出时吊销不掉 refresh，
 *     用户拿 refresh 一直续签 → 等于登出无效；
 *  2. **按 phone 认用户**：登录入参只有手机号，用户主键却是 `userId`，所以按 phone 反查
 *     （生产上是 `phone` 唯一索引，此处等价为一次全表遍历）；
 *  3. **profile 一律交给 `UserService.profileOf` 装配**：登录响应里的 profile 与 U30 必须
 *     逐字段一致，两处各拼一遍迟早漂移。
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  ERROR_CODE,
  LoginRequestSchema,
  LoginResultSchema,
  LogoutResultSchema,
  RefreshRequestSchema,
  RefreshResultSchema,
} from '@aichar/shared/schema'
import type { LoginRequest, LoginResult, LogoutResult, RefreshResult } from '@aichar/shared/schema'
import { DEFAULT_THEME } from '@aichar/shared/constants'
import { APP_CONFIG, isDevEnv } from '../../config.js'
import type { AuthContext } from '../../common/auth.guard.js'
import { nowTs } from '../../common/envelope.js'
import { AppError } from '../../common/errors.js'
import { parseOrThrow } from '../../common/validate.js'
import { signJwt, verifyJwt, type JwtPayload } from '../../infra/jwt.js'
import type { SessionEntity, UserEntity } from '../../infra/store.js'
import { StoreService } from '../../infra/store.service.js'
import { AssetService } from '../../infra/asset.service.js'
import { UserService } from '../user/user.service.js'
import { syntheticPhoneOf } from './phone.js'

/** 新用户初始昵称（与演示账号同款，避免空昵称让对方头部塌陷） */
const DEFAULT_NICKNAME = '圣域新兵'
/** 新用户初始徽章 */
const DEFAULT_BADGE = '青铜圣斗士'
/** 新用户赠券数量：M0 只送 1 张，保证"登录后能试抽一次" */
const REGISTER_TICKET_GRANT = 1

@Injectable()
export class AuthService {
  /**
   * `@Inject` 是**必须**的：本仓库用 `tsx`（esbuild）直跑 TS，esbuild 不产出
   * `design:paramtypes`，靠类型推导的注入会拿到 `undefined`（运行时才炸）。
   * 显式 token 不依赖元数据，换 tsc/swc 编译也照常工作。
   */
  constructor(
    @Inject(StoreService) private readonly storeService: StoreService,
    @Inject(AssetService) private readonly asset: AssetService,
    @Inject(UserService) private readonly userService: UserService,
  ) {}

  private get store() {
    return this.storeService.store
  }

  /**
   * A01 登录。
   *
   * 三种登录方式都归一到同一个"手机号"，因为用户表只以手机号作为自然键：
   *  - `sms`：手机号 + 验证码（仅开发/测试模拟，不发送真实短信）；
   *  - `wechat`：只有 `wxCode`，由它派生一个**确定性**的伪手机号当自然键
   *    （真实实现应是 openid → 用户的映射表）；
   *  - `password`：手机号 + 密码（演示账号任意非空密码均可）。
   */
  login(body: unknown): LoginResult {
    // 三种入口目前都是模拟身份验证，不能只禁用短信却留下密码/微信旁路。
    // 必须在查找/创建用户、赠券和签发会话之前拒绝，且不提供生产绕过开关。
    if (!isDevEnv()) {
      throw new AppError(ERROR_CODE.NO_PERMISSION, '模拟登录仅供开发或测试使用，当前环境未启用真实身份验证')
    }
    const input = parseOrThrow(LoginRequestSchema, body)
    const phone = this.resolvePhone(input)

    const existing = this.findByPhone(phone)
    const user = existing ?? this.createUser(phone)
    if (user.banned) throw new AppError(ERROR_CODE.ACCOUNT_BANNED)

    const access = this.issue(user, 'access', input.type)
    const refresh = this.issue(user, 'refresh', input.type)

    // 先清过期会话再登记新会话：内存实现没有 TTL 线程，写时顺手回收
    this.pruneExpiredSessions(user.userId)
    this.persistSession(access.payload)
    // refresh 同样登记，否则 A03 吊销不掉（文件头约束 1）
    this.persistSession(refresh.payload)

    // 登录推进每日任务 t1：这是 `task_def.trigger_type=1` 里**唯一由鉴权域触发**的条目
    // （t2/t4 在抽卡引擎、t3/t5/t6 在各自业务域），不是拷贝残留，别删。
    // 位置必须在这里 —— token 与 session 都落库之后、返回之前：登录失败或账号封禁的
    // 分支已经提前 throw，否则"反复试密码"也能把每日登录任务刷满。
    this.asset.bumpTask(user.userId, 't1')

    return LoginResultSchema.parse({
      accessToken: access.token,
      refreshToken: refresh.token,
      expiresIn: APP_CONFIG.accessTtlSec,
      isNewUser: !existing,
      profile: this.userService.profileOf(user.userId),
    })
  }

  /**
   * A02 刷新 access。
   *
   * 只签发新 access、**不轮换 refresh**：契约（`RefreshResultSchema`）只回 accessToken，
   * 若在这里轮换 refresh 而客户端拿不到新值，用户下次刷新就直接失败。
   */
  refresh(body: unknown): RefreshResult {
    const input = parseOrThrow(RefreshRequestSchema, body)
    const payload = this.requireActiveSession(input.refreshToken, 'refresh')

    const user = this.store.users.get(payload.sub)
    if (!user) throw new AppError(ERROR_CODE.UNAUTHORIZED, '账号不存在')
    if (user.banned) throw new AppError(ERROR_CODE.ACCOUNT_BANNED)

    const access = this.issue(user, 'access', payload.platform)
    this.persistSession(access.payload)

    return RefreshResultSchema.parse({
      accessToken: access.token,
      expiresIn: APP_CONFIG.accessTtlSec,
    })
  }

  /**
   * A03 登出。
   *
   * 吊销粒度取"该用户全部会话"（而不是只吊销当前 access）：移动端常见"多端登录 +
   * 任一端登出"，只吊销当前 token 会让其它设备的 refresh 继续可用，属于安全缺口。
   */
  logout(auth: AuthContext | null): LogoutResult {
    if (!auth) throw new AppError(ERROR_CODE.UNAUTHORIZED, '请先登录')

    for (const session of this.store.sessions.values()) {
      if (session.userId === auth.userId) session.revoked = true
    }
    return LogoutResultSchema.parse({ loggedOutAt: nowTs() })
  }

  // ---------------------------------------------------------------------------
  // 内部实现
  // ---------------------------------------------------------------------------

  /** 把三种登录方式归一成手机号；缺参直接 10001，不做静默兜底 */
  private resolvePhone(input: LoginRequest): string {
    if (input.type === 'sms') {
      const phone = (input.phone ?? '').trim()
      if (!phone) throw new AppError(ERROR_CODE.PARAM_INVALID, '请输入手机号')
      this.assertPhone(phone)
      if (!(input.code ?? '').trim()) throw new AppError(ERROR_CODE.PARAM_INVALID, '请输入验证码')
      return phone
    }

    if (input.type === 'wechat') {
      const wxCode = (input.wxCode ?? '').trim()
      if (!wxCode) throw new AppError(ERROR_CODE.PARAM_INVALID, '缺少微信授权码')
      return this.syntheticPhoneOf(wxCode)
    }

    const phone = (input.phone ?? '').trim()
    if (!phone) throw new AppError(ERROR_CODE.PARAM_INVALID, '请输入手机号')
    this.assertPhone(phone)
    if (!(input.password ?? '').trim()) throw new AppError(ERROR_CODE.PARAM_INVALID, '请输入密码')
    return phone
  }

  /**
   * 手机号只做"1 开头 + 11 位数字"的**宽松**校验。
   *
   * 为什么不校验号段：本项目没有短信网关，号段表既无法验证真伪，又会让测试数据难造；
   * 真正的号段与在网校验属于三方网关的职责，不该在登录链路上复制一份。
   */
  private assertPhone(phone: string): void {
    if (!/^1\d{10}$/.test(phone)) {
      throw new AppError(ERROR_CODE.PARAM_INVALID, '手机号格式不正确')
    }
  }

  /**
   * 微信登录的确定性伪手机号：同一 `wxCode` 必得同一号码，**占位手机号保证同 wxCode
   * 幂等登录**（等价于 openid → user 映射），而不是每次新建账号。
   *
   * 为什么不落 `openid` 列：`user` 表以 `phone` 作自然键，加列属于契约层变更；
   * 这里用确定性派生换取同样的效果，将来接真实微信登录时替换本函数即可。
   */
  private syntheticPhoneOf(wxCode: string): string {
    return syntheticPhoneOf(wxCode)
  }

  private findByPhone(phone: string): UserEntity | undefined {
    for (const user of this.store.users.values()) {
      if (user.phone === phone) return user
    }
    return undefined
  }

  /**
   * 新用户建档：用户 / 钱包 / 设置三张表必须同批建好。
   *
   * 赠券刻意不手改 `wallet.ticket`，而是"建零额钱包 + `grant`"，让赠券在 `ledger`
   * 留下流水 —— 余额与流水必须能对上，这是本项目对"钱"的硬规则。
   */
  private createUser(phone: string): UserEntity {
    const at = nowTs()
    const userId = this.store.nextId('u')
    const phoneTail = phone.slice(-5)
    // uid 是展示用短号：优先取手机号后 5 位，非数字渠道（微信伪号仍是数字）退化为自增
    const uid = /^\d{5}$/.test(phoneTail) ? phoneTail : String(10_000 + this.store.users.size + 1)

    const user: UserEntity = {
      userId,
      uid,
      phone,
      nickname: DEFAULT_NICKNAME,
      avatar: '',
      badge: DEFAULT_BADGE,
      realnameStatus: 'none',
      // 明文实名信息一律不入库（01 §5.2.6）
      realnameMasked: null,
      realnameHash: null,
      isMinor: false,
      banned: false,
      createdAt: at,
    }
    this.store.users.set(userId, user)

    // walletOf 建零额钱包（钻石 0 / 券 0 / 星尘 0，免费次数 1），再用 grant 补赠券
    this.asset.walletOf(userId)
    this.store.settings.set(userId, {
      userId,
      theme: DEFAULT_THEME,
      reduceMotion: false,
      vibration: true,
      skipDefault: false,
      sound: true,
    })
    this.asset.grant(userId, 2, REGISTER_TICKET_GRANT, 'register', null, '新用户登录赠券')

    return user
  }

  private issue(
    user: UserEntity,
    typ: JwtPayload['typ'],
    platform?: string,
  ): { token: string; payload: JwtPayload } {
    const ttlSec = typ === 'access' ? APP_CONFIG.accessTtlSec : APP_CONFIG.refreshTtlSec
    return signJwt({ sub: user.userId, typ, platform }, ttlSec)
  }

  private persistSession(payload: JwtPayload): void {
    const session: SessionEntity = {
      tokenId: payload.jti,
      userId: payload.sub,
      // exp 是秒，会话表按毫秒存（与 `nowTs()` 同口径）
      expiresAt: payload.exp * 1000,
      revoked: false,
    }
    this.store.sessions.set(payload.jti, session)
  }

  /**
   * 校验 token 本身 + 其会话登记：签名合法但会话已吊销/不存在，一律视为未登录。
   *
   * 为什么"会话不存在"也算失败：只有本服务签发的 token 才会登记会话，
   * 缺登记只可能是登出后清理过，或 token 来自别的环境。
   */
  private requireActiveSession(token: string, typ: JwtPayload['typ']): JwtPayload {
    const payload = verifyJwt(token, typ)
    const session = this.store.sessions.get(payload.jti)
    if (!session || session.revoked) {
      throw new AppError(ERROR_CODE.UNAUTHORIZED, '登录态已失效，请重新登录')
    }
    return payload
  }

  private pruneExpiredSessions(userId: string): void {
    const at = nowTs()
    for (const [tokenId, session] of this.store.sessions) {
      if (session.userId !== userId) continue
      if (session.expiresAt <= at) this.store.sessions.delete(tokenId)
    }
  }
}
