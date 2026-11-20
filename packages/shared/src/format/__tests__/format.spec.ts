import { describe, expect, it } from 'vitest'
import {
  formatClock,
  formatDate,
  formatDateTime,
  nextMidnight,
  shanghaiParts,
  todayKey,
} from '../time.js'
import { formatCompact, formatNumber, formatSigned } from '../currency.js'

describe('shanghaiParts (UTC+8, no Intl)', () => {
  it('converts a UTC instant into Asia/Shanghai components', () => {
    // 2026-11-14 18:05:00Z → 2026-11-15 02:05:00+08
    const ts = Date.UTC(2026, 10, 14, 18, 5, 0)
    expect(shanghaiParts(ts)).toEqual({
      year: 2026,
      month: 11,
      day: 15,
      hour: 2,
      minute: 5,
      second: 0,
    })
    expect(formatDate(ts)).toBe('2026-11-15')
    expect(formatDateTime(ts)).toBe('2026-11-15 02:05')
    expect(formatClock(ts)).toBe('02:05')
    expect(todayKey(ts)).toBe('20261115')
  })

  it('rolls midnight correctly and leaves formatDate empty-safe', () => {
    const justBefore = Date.UTC(2026, 10, 14, 15, 59, 59) // 23:59:59+08
    const midnight = Date.UTC(2026, 10, 14, 16, 0, 0) // 00:00:00+08 next day
    expect(todayKey(justBefore)).toBe('20261114')
    expect(todayKey(midnight)).toBe('20261115')
    expect(nextMidnight(justBefore)).toBe(midnight)
    expect(formatDate(null)).toBe('长期开放')
    expect(formatDateTime(0)).toBe('长期开放')
  })
})

describe('formatNumber without Intl', () => {
  it('groups thousands like zh-CN and handles signs / non-finite', () => {
    expect(formatNumber(12800)).toBe('12,800')
    expect(formatNumber(-1600)).toBe('-1,600')
    expect(formatNumber(0)).toBe('0')
    expect(formatNumber(Number.NaN)).toBe('0')
    expect(formatSigned(88)).toBe('+88')
    expect(formatSigned(-1600)).toBe('-1,600')
    expect(formatCompact(12800)).toBe('1.28万')
  })
})