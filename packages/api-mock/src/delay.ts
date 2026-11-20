/**
 * 可配置延迟（02 §5.1）。
 * - 默认 120ms：让 loading 态在走查时真的能看到
 * - `weak-net` 场景 3000ms：配合 `PENDING → DONE` 演示弱网回查
 */
import { getScenario } from './scenario.js'

export const DEFAULT_DELAY_MS = 120
export const WEAK_NET_DELAY_MS = 3000

export function delayFor(scenario = getScenario()): number {
  return scenario === 'weak-net' ? WEAK_NET_DELAY_MS : DEFAULT_DELAY_MS
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** 包裹一次响应：统一在这里加延迟，handler 内部保持同步纯逻辑 */
export async function withDelay<T>(produce: () => T, ms?: number): Promise<T> {
  const wait = ms ?? delayFor()
  if (wait > 0) await sleep(wait)
  return produce()
}
