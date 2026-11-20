/**
 * 可复现的确定性 PRNG（xorshift32）。
 *
 * 为什不用 `Math.random()`：01 §2.5 的"可复现四要素"要求同一 `seed` 必须重放出同一序列。
 * mock 与（将来的）服务端都复用这一个实现，保证"客户端看到的序列 = 审计重放的序列"。
 */
export interface Rng {
  /** [0, 1) 均匀分布 */
  next(): number
  /** [0, maxExclusive) 的整数 */
  nextInt(maxExclusive: number): number
  /** 从数组里取一个（空数组返回 null） */
  pick<T>(items: readonly T[]): T | null
  /** 已消耗的随机次数（回放日志用） */
  readonly calls: number
}

/** 32 位字符串哈希（FNV-1a），用于把 requestId 派生成种子 */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * 创建 xorshift32 生成器。
 * @param seed 任意 32 位整数；0 会被替换为非零常量（xorshift 的 0 是不动点）
 */
export function createRng(seed: number): Rng {
  let state = (seed | 0) === 0 ? 0x9e3779b9 : seed | 0
  let calls = 0

  const next = (): number => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state |= 0
    calls += 1
    return (state >>> 0) / 4294967296
  }

  return {
    next,
    nextInt(maxExclusive: number): number {
      if (maxExclusive <= 0) return 0
      return Math.min(maxExclusive - 1, Math.floor(next() * maxExclusive))
    },
    pick<T>(items: readonly T[]): T | null {
      if (!items || items.length === 0) return null
      return items[Math.floor(next() * items.length)] ?? null
    },
    get calls(): number {
      return calls
    },
  }
}

/** 由主种子派生子种子（抽取第 i 抽时的独立流，避免"改一处影响全局"） */
export function deriveSeed(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt + 1, 0x27d4eb2d)) | 0
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  return x >>> 0
}
