/**
 * mock 的确定性 PRNG。
 *
 * 实现放在 `shared/domain/rng`（纯函数、可被将来的服务端复用），这里只做 re-export，
 * 保证"mock 用的随机源"与"审计重放用的随机源"是同一份代码。**禁止 Math.random**。
 */
export { createRng, deriveSeed, hashSeed, type Rng } from '@aichar/shared/domain'

import { hashSeed } from '@aichar/shared/domain'

/**
 * 由 requestId 派生种子（幂等键 → 可复现序列）。
 * 同一个 requestId 重放必然得到同一批卡，这是 U08 回查与审计重放的基础。
 */
export function seedFromRequestId(requestId: string, salt = 0): number {
  return (hashSeed(requestId) ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0
}
