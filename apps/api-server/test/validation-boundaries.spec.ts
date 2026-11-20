import { describe, expect, it } from 'vitest'
import { paginate } from '../src/common/envelope.js'
import { pageSize } from '../src/common/validate.js'
import { AdminRuleUpsertSchema } from '../src/modules/admin/admin.schema.js'
import { pickPayMethod } from '@aichar/shared/domain'

describe('single boundary validation', () => {
  it.each([[undefined, 20], ['invalid', 20], ['0', 1], ['-5', 1], ['200', 100], ['2.9', 2]])(
    'normalizes page size %s before slicing', (raw, expected) => {
      const rows = Array.from({ length: 110 }, (_, index) => index)
      const first = paginate(rows, undefined, pageSize(raw))
      expect(first.list).toHaveLength(expected)
      expect(paginate(rows, first.nextCursor, pageSize(raw)).list[0]).toBe(expected)
    },
  )

  it.each([0, -1, 1.5])('rejects invalid rule interval %s at entry', (srInterval) => {
    expect(AdminRuleUpsertSchema.safeParse({ ruleVersion: 'test', srInterval }).success).toBe(false)
  })

  it.each([1, 2, 3] as const)('respects explicit payment type %s in the selector', (expectPayType) => {
    const selection = pickPayMethod({
      balances: { freeToday: 1, ticket: 10, diamond: 1600 },
      times: 1, costSingle: 160,
      capabilities: { free: true, ticket: true, diamond: true },
      expectPayType,
    })
    expect(selection.ok).toBe(true)
    if (selection.ok) expect(selection.payType).toBe(expectPayType)
  })
})
