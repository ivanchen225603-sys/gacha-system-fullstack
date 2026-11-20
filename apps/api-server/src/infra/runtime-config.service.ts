/** Published configuration is separate from editable drafts and captured per PG request. */
import { Inject, Injectable } from '@nestjs/common'
import { createRng, simulateDraws } from '@aichar/shared/domain'
import type { PityRule, PoolConfig } from '@aichar/shared/domain'
import type { PoolFixture } from '@aichar/game-config'
import { AdminStateService, type PublishedPool } from '../modules/admin/admin.state.js'
import { requestScope } from './request-context.js'
import { AppError } from '../common/errors.js'
import { ERROR_CODE } from '@aichar/shared/schema'

@Injectable()
export class RuntimeConfigService {
  private readonly simulations = new Map<string, ReturnType<typeof simulateDraws> & { simulatedAt: number }>()

  constructor(@Inject(AdminStateService) private readonly state: AdminStateService) {}

  private get rows(): PublishedPool[] {
    return requestScope.getStore()?.published ?? [...this.state.published.values()]
  }

  simulationOf(id: string): ReturnType<typeof simulateDraws> & { simulatedAt: number } {
    const snapshot = this.snapshot(id)
    const key = JSON.stringify(snapshot)
    let result = this.simulations.get(key)
    if (!result) {
      result = { ...simulateDraws({ pool: snapshot.pool, rule: snapshot.rule, rng: createRng(20261114), batches: 10_000, times: 10 }), simulatedAt: Date.now() }
      if (this.simulations.size >= 100) this.simulations.clear()
      this.simulations.set(key, result)
    }
    return result
  }

  allPools(): PoolFixture[] { return this.rows.map((row) => row.pool) }
  findPool(id: string): PoolFixture | undefined {
    return this.rows.find((row) => row.pool.id === id || row.pool.code === id)?.pool
  }
  snapshot(id: string): PublishedPool {
    const row = this.rows.find((row) => row.pool.id === id || row.pool.code === id)
    if (!row) throw new AppError(ERROR_CODE.NOT_FOUND, '卡池不存在')
    return row
  }
  ruleOf(id: string): PityRule { return this.snapshot(id).rule }
  versionOf(id: string): number { return this.snapshot(id).pool.version }
  configOf(id: string): PoolConfig { return this.snapshot(id).pool }
  stockLimitOf(poolId: string, cardId: string): number | undefined {
    return this.state.stocks.get(`${poolId}:${cardId}`)
  }
  scheduleWindowsOf(poolId: string): Array<{ startAt: number; endAt: number }> | undefined {
    return this.state.schedules.get(poolId)
  }
}
