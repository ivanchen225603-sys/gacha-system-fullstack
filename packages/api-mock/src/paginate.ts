/**
 * 游标分页（01 §5.1：记录/流水/图鉴走 cursor，后台表格才用 page+size）。
 * mock 的游标就是"偏移量的字符串形式"，对前端而言与真游标语义一致（不透明）。
 */
export interface Paged<T> {
  list: T[]
  nextCursor: string | null
  hasMore: boolean
}

export function paginate<T>(items: readonly T[], cursor: string | undefined, size = 20): Paged<T> {
  const offset = Math.max(0, Number.parseInt(cursor ?? '0', 10) || 0)
  const pageSize = Math.max(1, Math.min(100, size))
  const slice = items.slice(offset, offset + pageSize)
  const next = offset + slice.length
  return {
    list: [...slice],
    nextCursor: next < items.length ? String(next) : null,
    hasMore: next < items.length,
  }
}
