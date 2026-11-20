/**
 * Promise helpers that stay safe on the official Android JS engine
 * (no Promise.allSettled / AbortController / Intl / WHATWG URL).
 */

export type SettledResult<T> =
  | { status: 'fulfilled'; value: T }
  | { status: 'rejected'; reason: unknown }

/** Same contract as Promise.allSettled, implemented with Promise.all. */
export function allSettled<T>(promises: ReadonlyArray<Promise<T>>): Promise<Array<SettledResult<T>>> {
  return Promise.all(
    promises.map((promise) =>
      promise.then(
        (value): SettledResult<T> => ({ status: 'fulfilled', value }),
        (reason: unknown): SettledResult<T> => ({ status: 'rejected', reason }),
      ),
    ),
  )
}