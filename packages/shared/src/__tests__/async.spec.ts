import { describe, expect, it } from 'vitest'
import { allSettled } from '../async.js'

describe('allSettled (no Promise.allSettled)', () => {
  it('keeps fulfilled and rejected results in order', async () => {
    const results = await allSettled<number | string>([
      Promise.resolve(1),
      Promise.reject(new Error('nope')),
      Promise.resolve('ok'),
    ])
    expect(results).toHaveLength(3)
    expect(results[0]).toEqual({ status: 'fulfilled', value: 1 })
    expect(results[1]?.status).toBe('rejected')
    expect(results[2]).toEqual({ status: 'fulfilled', value: 'ok' })
  })
})