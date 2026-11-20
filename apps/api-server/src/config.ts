/**
 * 服务端运行配置（环境变量优先，默认值面向本地开发/测试）。
 *
 * 取舍说明：架构文档的同步链路是 Redis + Lua + Kafka + 分库分表，但本地/CI
 * 不一定具备这些中间件。这里把"选哪个实现"做成配置项，业务代码只依赖端口接口：
 *   - `STORE_DRIVER=memory`（默认）：内存仓储，单进程内可用，测试直接跑
 *   - `STORE_DRIVER=pg`：PostgreSQL（`DATABASE_URL`），按用户事务 + 行级/advisory 锁，
 *     多进程/多副本安全（见 `src/infra/pg/`）
 *   - `RATE_LIMIT=redis`（配了 `REDIS_URL` 时默认）/ `memory` / `off`：限流计数存放处
 *
 * JWT 密钥（01 §5.5）：
 *   - `JWT_KEYS=k2:secret2,k1:secret1` + `JWT_ACTIVE_KID=k2`：多密钥轮换，签发用 active，
 *     验签按 token header 的 `kid` 选钥（旧 kid 在 refresh 有效期内保留即可平滑轮换）；
 *   - 只配 `JWT_SECRET` 等价于 `JWT_KEYS=k1:<JWT_SECRET>`；
 *   - 非开发环境（`NODE_ENV` 不是 development/test）**缺密钥直接启动失败**，见 `assertRuntimeConfig()`。
 */
/**
 * 本地联调读取 `apps/api-server/.env`（不覆盖已存在的环境变量；.env 不入库，模板见 .env.example）。
 * 测试进程（vitest）刻意不读，保证用例永远跑在内存驱动上、不受本机配置影响。
 */
if (!process.env.VITEST && process.env.AICHAR_SKIP_DOTENV !== '1') {
  try {
    process.loadEnvFile(new URL('../.env', import.meta.url))
  } catch {
    // 没有 .env 是正常情况（生产由部署平台注入环境变量）
  }
}

function num(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const APP_CONFIG = {
  /** HTTP 端口（01 §7.2：draw-service 容器内 3000） */
  port: num('PORT', 3000),

  /** 运行环境：development / test / production（未设置按 development 处理，但会打警告） */
  nodeEnv: process.env.NODE_ENV ?? 'development',

  /** JWT：access 2h / refresh 7d（01 §5.5）；密钥环见 `infra/jwt.ts` */
  jwtKeys: process.env.JWT_KEYS ?? '',
  jwtActiveKid: process.env.JWT_ACTIVE_KID ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  accessTtlSec: num('ACCESS_TTL_SEC', 2 * 3600),
  refreshTtlSec: num('REFRESH_TTL_SEC', 7 * 86400),

  /** 幂等键 TTL：1800s（01 §2.3 崩溃窗口 SLA） */
  idemTtlSec: num('IDEM_TTL_SEC', 1800),

  /** 仓储实现：memory（默认，测试）/ pg（PostgreSQL，生产与联调） */
  storeDriver: (process.env.STORE_DRIVER ?? process.env.REPO ?? 'memory') as 'memory' | 'pg',
  /** PostgreSQL 连接串，例：postgres://aichar:***@127.0.0.1:5432/aichar */
  databaseUrl: process.env.DATABASE_URL ?? '',
  /** 连接池大小：每个在途写请求占用一条连接（事务内持有用户锁） */
  pgPoolMax: num('PG_POOL_MAX', 20),
  /** 每次请求装载的历史行上限（记录/批次/流水按新到旧），防止重度用户每次全量装载 */
  pgHistoryLimit: num('PG_HISTORY_LIMIT', 2000),
  /** 首次启动是否写入演示种子（演示账号 + 后台初始配置）；生产设 SEED=0 */
  seed: process.env.SEED !== '0',

  /** Redis 连接串，例：redis://127.0.0.1:6379/5 */
  redisUrl: process.env.REDIS_URL ?? '',
  /** Redis key 前缀（与本机其它项目共用一个 Redis 时隔离用） */
  redisPrefix: process.env.REDIS_PREFIX ?? 'aichar:',

  /** 限流：redis / memory / off；未设置时有 REDIS_URL 用 redis，否则 memory */
  rateLimit: (process.env.RATE_LIMIT ?? (process.env.REDIS_URL ? 'redis' : 'memory')) as
    | 'redis'
    | 'memory'
    | 'off',
  /** 限流规则覆盖，格式 `name=容量/窗口秒,...`，如 `draw_user=5/1,draw_user_min=60/60` */
  rateLimitRules: process.env.RATE_LIMIT_RULES ?? '',
  /** 信任反向代理的 X-Forwarded-For（经网关部署时开启，否则客户端可伪造 IP 绕过按 IP 限流） */
  trustProxy: process.env.TRUST_PROXY === '1',

  /** 弱网模拟：PENDING → DONE 的延迟（ms），仅测试/演示用 */
  pendingDelayMs: num('PENDING_DELAY_MS', 0),

  /** 时区：所有"每日重置"按该时区切日（01 §3.4.2） */
  timezoneOffsetHours: num('TZ_OFFSET_HOURS', 8),
} as const

/** 开发期默认密钥：只允许在 development/test 使用 */
export const DEV_JWT_SECRET = 'dev-only-change-me-aichar'

export function isDevEnv(env = APP_CONFIG.nodeEnv): boolean {
  return env === 'development' || env === 'test'
}

/**
 * 启动期配置自检（fail fast）：配置缺失必须在启动时炸，而不是上线后才发现
 * "所有 token 都用开发默认密钥签发"。返回告警列表供启动日志输出。
 */
export function assertRuntimeConfig(config: typeof APP_CONFIG = APP_CONFIG): string[] {
  const warnings: string[] = []
  const hasKey = Boolean(config.jwtKeys || config.jwtSecret)
  if (!isDevEnv(config.nodeEnv)) {
    if (!hasKey) {
      throw new Error(`[config] NODE_ENV=${config.nodeEnv} 时必须设置 JWT_KEYS 或 JWT_SECRET（拒绝使用开发默认密钥）`)
    }
    if (config.jwtSecret && config.jwtSecret.length < 32 && !config.jwtKeys) {
      throw new Error('[config] JWT_SECRET 过短（生产要求 ≥32 字符）')
    }
    if (config.storeDriver === 'memory') {
      throw new Error('[config] 非开发环境禁止 STORE_DRIVER=memory（多副本会各算各的余额与保底）')
    }
    if (config.rateLimit !== 'redis') {
      warnings.push(`RATE_LIMIT=${config.rateLimit}：非开发环境建议使用 redis，否则多副本各自计数`)
    }
  } else if (!hasKey) {
    warnings.push('未设置 JWT_KEYS/JWT_SECRET，正在使用开发默认密钥（仅限本地）')
  }
  if (config.storeDriver === 'pg' && !config.databaseUrl) {
    throw new Error('[config] STORE_DRIVER=pg 需要 DATABASE_URL')
  }
  if (config.rateLimit === 'redis' && !config.redisUrl) {
    throw new Error('[config] RATE_LIMIT=redis 需要 REDIS_URL')
  }
  return warnings
}

/** 一天的毫秒数（多处用到，避免散落魔法数字） */
export const DAY_MS = 86_400_000
