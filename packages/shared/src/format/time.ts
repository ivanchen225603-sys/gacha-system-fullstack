/**
 * 时间格式化（01 §5.1：展示统一 Asia/Shanghai；服务端下发毫秒时间戳）。
 * 说明：倒计时必须用服务端 `serverTime` 校正后传入，**不要直接用本机时间**（02 §2.5 Countdown）。
 */

const SHANGHAI_OFFSET_MS = 8 * 3600_000

interface Parts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/** 取 Asia/Shanghai 的日期分量（服务端权威口径，不用 UTC 直接切日） */
export function shanghaiParts(ts: number): Parts {
  // Asia/Shanghai is UTC+8 year-round (no DST). Avoid Intl: the official Android
  // JS engine has no ICU, so `new Intl.DateTimeFormat` throws at module load and
  // blanks the App (Uncaught ReferenceError: Intl is not defined).
  const shifted = new Date(ts + SHANGHAI_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  }
}
function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '长期开放'
  const p = shanghaiParts(ts)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

export function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '长期开放'
  const p = shanghaiParts(ts)
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`
}

export function formatClock(ts: number): string {
  const p = shanghaiParts(ts)
  return `${pad(p.hour)}:${pad(p.minute)}`
}

/** 中文相对时间（记录列表用） */
export function relativeTime(ts: number, now: number): string {
  const diff = now - ts
  if (diff < 0) return formatDateTime(ts)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`
  return formatDate(ts)
}

/**
 * 倒计时文案。
 * @param remainMs 剩余毫秒（已用服务端时间校正）
 * @param format dhms：剩余 3 天 02:14:30 / dh：剩余 02:14
 */
export function countdownText(remainMs: number, format: 'dhms' | 'dh' = 'dhms'): string {
  if (remainMs <= 0) return '已结束'
  const totalSeconds = Math.floor(remainMs / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (format === 'dh') {
    return days > 0 ? `剩余 ${days} 天 ${pad(hours)}:${pad(minutes)}` : `剩余 ${pad(hours)}:${pad(minutes)}`
  }
  if (days > 0) {
    return `剩余 ${days} 天 ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
  }
  return `剩余 ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

/** 自然日键（每日任务/免费次数口径）：20261113 */
export function todayKey(now: number): string {
  const p = shanghaiParts(now)
  return `${p.year}${pad(p.month)}${pad(p.day)}`
}

/** 下一个 Asia/Shanghai 零点的时间戳（每日重置倒计时用） */
export function nextMidnight(now: number): number {
  const p = shanghaiParts(now)
  // 用 UTC 反推：上海 = UTC+8，因此"上海次日 00:00"= UTC 前一日 16:00
  const utcMidnight = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0)
  const shanghaiOffset = SHANGHAI_OFFSET_MS
  const startOfToday = utcMidnight - shanghaiOffset
  const candidate = startOfToday + 24 * 3600_000
  return candidate > now ? candidate : candidate + 24 * 3600_000
}
