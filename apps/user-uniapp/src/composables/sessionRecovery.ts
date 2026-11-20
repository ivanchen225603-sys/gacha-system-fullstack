import { getPlatform } from '@aichar/platform'
import { HttpError } from '@aichar/shared/api'
import { ERROR_CODE } from '@aichar/shared/schema'
import manifest from '../pages.json'

const login = '/pages/login/index'
const home = '/pages/pool/index'
const routes = new Set(manifest.pages.map(page => '/' + page.path))
for (const pkg of manifest.subPackages) {
  for (const page of pkg.pages) routes.add('/' + pkg.root + '/' + page.path)
}
const tabs = new Set(manifest.tabBar.list.map(tab => '/' + tab.pagePath))
let opening = false
let account: { readonly accessToken: string; clearSession(): void } | undefined

export function bindSessionRecovery(user: NonNullable<typeof account>): void {
  account = user
}

export function currentSession(): string | undefined {
  return account?.accessToken
}

export function isSessionError(error: unknown): boolean {
  return error instanceof HttpError &&
    (error.code === ERROR_CODE.UNAUTHORIZED || error.code === ERROR_CODE.TOKEN_EXPIRED)
}

export function currentPage(): string {
  const route = getPlatform().router.currentRoute()
  return route && !route.startsWith('/') ? '/' + route : route
}

function returnable(url: string): boolean {
  const path = url.split('?')[0] ?? ''
  return routes.has(path) && path !== login && path !== '/pages/splash/index' && !/[#\r\n]/.test(url)
}

export function goToLogin(origin: string, session = currentSession()): void {
  if (opening || session !== currentSession() || !returnable(origin) || currentPage() !== origin) return
  opening = true
  account?.clearSession()
  const url = login + '?returnTo=' + encodeURIComponent(origin)
  uni.redirectTo({
    url,
    success: () => { opening = false },
    fail: () => uni.reLaunch({ url, complete: () => { opening = false } }),
  })
}

export function finishLogin(target: string): void {
  const url = returnable(target) ? target : home
  // #ifdef H5
  // The H5 uni navigation APIs encode every query value again. The original
  // fullPath is already escaped, so pass it directly to the same Vue Router.
  if (url.includes('%')) {
    void getApp().$router.replace(url)
    return
  }
  // #endif
  // Recreate tab pages as well: several load their account data only on mount.
  if (tabs.has(url.split('?')[0]!)) uni.reLaunch({ url })
  else uni.redirectTo({ url, fail: () => uni.reLaunch({ url }) })
}
