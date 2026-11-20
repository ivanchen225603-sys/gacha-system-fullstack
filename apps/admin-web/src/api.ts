import { ref } from 'vue'

interface Session {
  accessToken: string
  expiresAt: number
  username: string
}
const key = 'gacha-admin-session'
function restore(): Session | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Session | null
    return saved && saved.expiresAt > Date.now() ? saved : null
  } catch {
    return null
  }
}
export const session = ref<Session | null>(restore())
export function signOut() {
  session.value = null
  sessionStorage.removeItem(key)
}
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const account = session.value
  const response = await fetch(
    `${import.meta.env.VITE_API_BASE ?? 'http://127.0.0.1:3000'}/admin/v1${path}`,
    {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(account ? { Authorization: `Bearer ${account.accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    },
  )
  if (response.status === 401 && account && session.value === account) signOut()
  const result = (await response.json()) as { code: number; message: string; data: T }
  if (!response.ok || result.code !== 0)
    throw new Error(result.message || `HTTP ${response.status}`)
  return result.data
}
export async function login(username: string, password: string) {
  const result = await api<{ accessToken: string; expiresIn: number }>('/auth/login', 'POST', {
    username,
    password,
  })
  session.value = {
    accessToken: result.accessToken,
    expiresAt: Date.now() + result.expiresIn * 1000,
    username,
  }
  sessionStorage.setItem(key, JSON.stringify(session.value))
}
export interface Pool {
  id: string
  code: string
  name: string
  type: number
  pityGroup: string
  costSingle: number
  costTen: number
  ruleVersion: string
  version: number
  status: number
  tagline: string
  desc: string
  [key: string]: unknown
}
export interface Page<T> {
  list: T[]
  nextCursor: string | null
  hasMore: boolean
  total?: number
}
export interface DrawRecord {
  recordId: string
  userId: string
  requestId?: string
  batchId: string
  cardName: string
  rarity: number
  poolName: string
  poolVersion?: number
  ruleVersion?: string | null
  pitySnapshot?: { sinceLastSsr: number; sinceLastSrAbove: number; upMissCount: number }
  drawIndex: number
  isPityTriggered: boolean
  createdAt: number
}
export interface Audit {
  logId: string
  operator: string
  action: string
  targetId: string
  reason: string
  before: string
  after: string
  createdAt: number
}
export interface Rule {
  ruleVersion: string
  hardAt: number
  softStartAt: number
  stepPerDraw: number
  baseRate5: number
  srInterval: number
  upMissThreshold: number
}
export interface Simulation {
  sampleSize: number
  ssrRate: number
  srRate: number
  rRate: number
  expectedSsrRate: number
  expectedSrRate: number
  deviation: number
  passes: boolean
  seed: number
  elapsedMs: number
  ruleVersion: string
}
export const statusName = (value: number) =>
  ['草稿', '灰度', '上线', '下线', '归档'][value] ?? String(value)
export const date = (value: number) => new Date(value).toLocaleString('zh-CN')
export const percent = (value: number) => `${(value * 100).toFixed(3)}%`
