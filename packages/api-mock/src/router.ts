/**
 * 路由表：[方法 + 路径] → handler，32 条 U 接口 + 3 条 A 接口**一条不缺**（02 §5.1）。
 * 缺一条 = 后续页面必然编不过，所以这张表是 M0 的硬交付物。
 */
import type { HttpMethod } from '@aichar/shared/api'
import type { MockHandler } from './handler-types.js'
import * as pool from './handlers/pool.js'
import * as draw from './handlers/draw.js'
import * as record from './handlers/record.js'
import * as card from './handlers/card.js'
import * as resource from './handlers/resource.js'
import * as content from './handlers/content.js'
import * as compliance from './handlers/compliance.js'
import * as user from './handlers/user.js'
import * as auth from './handlers/auth.js'

export interface RouteEntry {
  /** 接口编号（U01 / A01…），便于报错时直接定位到 01 §5.2 的表格 */
  id: string
  method: HttpMethod
  pattern: string
  handler: MockHandler
}

export const ROUTES: RouteEntry[] = [
  // ---- 卡池与公示 U01~U05
  { id: 'U01', method: 'GET', pattern: '/api/v1/app/bootstrap', handler: pool.bootstrap },
  { id: 'U02', method: 'GET', pattern: '/api/v1/pools', handler: pool.listPools },
  { id: 'U03', method: 'GET', pattern: '/api/v1/pools/:code', handler: pool.poolDetail },
  { id: 'U04', method: 'GET', pattern: '/api/v1/pools/:code/cards', handler: pool.poolCards },
  { id: 'U05', method: 'GET', pattern: '/api/v1/pools/:code/rates', handler: pool.poolRates },

  // ---- 抽卡与弱网回查 U06~U08
  { id: 'U06', method: 'POST', pattern: '/api/v1/draw/execute', handler: draw.drawExecute },
  { id: 'U07', method: 'GET', pattern: '/api/v1/draw/batches/:batchId', handler: draw.drawBatch },
  { id: 'U08', method: 'GET', pattern: '/api/v1/draw/requests/:requestId', handler: draw.drawRequestStatus },

  // ---- 记录与统计 U09~U11
  { id: 'U09', method: 'GET', pattern: '/api/v1/draw/records', handler: record.listRecords },
  { id: 'U10', method: 'GET', pattern: '/api/v1/draw/records/:recordId', handler: record.recordDetail },
  { id: 'U11', method: 'GET', pattern: '/api/v1/draw/stats', handler: record.drawStats },

  // ---- 收集与转化 U12~U15（`mine` 必须在 `:cardId` 之前）
  { id: 'U12', method: 'GET', pattern: '/api/v1/cards/mine', handler: card.listMyCards },
  { id: 'U13', method: 'GET', pattern: '/api/v1/cards/:cardId', handler: card.cardDetail },
  { id: 'U14', method: 'POST', pattern: '/api/v1/cards/convert', handler: card.convertCards },
  { id: 'U15', method: 'POST', pattern: '/api/v1/cards/mark-read', handler: card.markRead },

  // ---- 资源域 U16~U23
  { id: 'U16', method: 'GET', pattern: '/api/v1/user/wallet', handler: resource.wallet },
  { id: 'U17', method: 'GET', pattern: '/api/v1/user/currency/ledger', handler: resource.ledger },
  { id: 'U18', method: 'GET', pattern: '/api/v1/user/coupons', handler: resource.coupons },
  { id: 'U19', method: 'GET', pattern: '/api/v1/items/mine', handler: resource.items },
  { id: 'U20', method: 'GET', pattern: '/api/v1/tasks', handler: resource.tasks },
  { id: 'U21', method: 'POST', pattern: '/api/v1/tasks/:taskId/claim', handler: resource.claimTask },
  { id: 'U22', method: 'GET', pattern: '/api/v1/shop/items', handler: resource.shopItems },
  { id: 'U23', method: 'POST', pattern: '/api/v1/shop/redeem', handler: resource.redeem },

  // ---- 运营内容与合规 U24~U28
  { id: 'U24', method: 'GET', pattern: '/api/v1/announcements', handler: content.announcements },
  { id: 'U25', method: 'GET', pattern: '/api/v1/announcements/:id', handler: content.announcementDetail },
  { id: 'U26', method: 'GET', pattern: '/api/v1/faq', handler: content.faq },
  { id: 'U27', method: 'GET', pattern: '/api/v1/compliance/status', handler: compliance.complianceStatus },
  { id: 'U28', method: 'POST', pattern: '/api/v1/compliance/realname', handler: compliance.realname },

  // ---- 分享 / 用户 / 保底 U29~U32
  { id: 'U29', method: 'GET', pattern: '/api/v1/share/card', handler: user.shareCard },
  { id: 'U30', method: 'GET', pattern: '/api/v1/user/profile', handler: user.profile },
  { id: 'U31', method: 'PUT', pattern: '/api/v1/user/settings', handler: user.updateSettings },
  { id: 'U32', method: 'GET', pattern: '/api/v1/user/pity', handler: user.pityList },

  // ---- 鉴权 A01~A03
  { id: 'A01', method: 'POST', pattern: '/api/v1/auth/login', handler: auth.login },
  { id: 'A02', method: 'POST', pattern: '/api/v1/auth/refresh', handler: auth.refresh },
  { id: 'A03', method: 'POST', pattern: '/api/v1/auth/logout', handler: auth.logout },
]

export interface RouteMatch {
  route: RouteEntry
  params: Record<string, string>
}

function splitPath(path: string): string[] {
  return path.split('?')[0]!.split('/').filter(Boolean)
}

/** 精确到段的路由匹配：`/pools/:code` 不会误吃 `/pools/:code/cards` */
export function matchRoute(method: HttpMethod, path: string): RouteMatch | null {
  const segments = splitPath(path)
  for (const route of ROUTES) {
    if (route.method !== method) continue
    const patternSegments = splitPath(route.pattern)
    if (patternSegments.length !== segments.length) continue
    const params: Record<string, string> = {}
    let matched = true
    for (let i = 0; i < patternSegments.length; i += 1) {
      const pattern = patternSegments[i] ?? ''
      const actual = segments[i] ?? ''
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = decodeURIComponent(actual)
      } else if (pattern !== actual) {
        matched = false
        break
      }
    }
    if (matched) return { route, params }
  }
  return null
}
