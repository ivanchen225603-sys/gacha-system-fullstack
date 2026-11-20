/**
 * 用户域 store：登录态 + 钱包 + 合规状态。
 *
 * 数据全部来自接口（A01 / U16 / U27），**store 里不允许出现任何字面量余额/昵称**。
 * 之所以要有 store 而不是页面各自请求：钱包条（WalletChips）在 4 个页面都要用，
 * 且抽卡后需要"一处更新、全局刷新"。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { getPlatform, STORAGE_KEYS } from '@aichar/platform'
import type { ComplianceStatus, LoginResult, Wallet } from '@/api'
import { fetchComplianceStatus, fetchWallet, loginByPhone, logout as logoutRequest } from '@/api'
import { useSettingsStore } from '@/stores/settings'

export const useUserStore = defineStore('user', () => {
  const platform = getPlatform()

  const accessToken = ref<string>(platform.storage.get<string>(STORAGE_KEYS.ACCESS_TOKEN) ?? '')
  const nickname = ref<string>('')
  const uid = ref<string>('')
  const phoneMasked = ref<string>('')
  const isNewUser = ref<boolean>(false)
  const wallet = ref<Wallet | null>(null)
  const compliance = ref<ComplianceStatus | null>(null)

  const isLoggedIn = computed<boolean>(() => accessToken.value.length > 0)
  const diamond = computed<number>(() => wallet.value?.diamond ?? 0)
  const ticket = computed<number>(() => wallet.value?.ticket ?? 0)
  const freeToday = computed<number>(() => wallet.value?.freeToday ?? 0)

  function applyLogin(result: LoginResult): void {
    accessToken.value = result.accessToken
    platform.storage.set(STORAGE_KEYS.ACCESS_TOKEN, result.accessToken)
    platform.storage.set(STORAGE_KEYS.REFRESH_TOKEN, result.refreshToken)
    nickname.value = result.profile.nickname
    uid.value = result.profile.uid
    phoneMasked.value = result.profile.phoneMasked
    isNewUser.value = result.isNewUser
  }

  async function login(phone: string, code: string): Promise<LoginResult> {
    const result = await loginByPhone(phone, code)
    applyLogin(result)
    // 登录后以服务端账号设置为准（主题 / 减弱动效），未登录才用本地值
    const settings = useSettingsStore()
    if (result.profile.settings.theme) settings.setTheme(result.profile.settings.theme)
    settings.setReduceMotion(result.profile.settings.reduceMotion)
    settings.setDrawSound(result.profile.settings.sound)
    return result
  }

  /** 钱包是"每次进页面都刷新"的：抽卡/兑换后余额必须立刻准 */
  async function refreshWallet(): Promise<Wallet | null> {
    const next = await fetchWallet()
    wallet.value = next
    return next
  }

  async function refreshCompliance(): Promise<ComplianceStatus | null> {
    const next = await fetchComplianceStatus()
    compliance.value = next
    return next
  }

  async function logout(): Promise<void> {
    try {
      if (accessToken.value) await logoutRequest()
    } catch {
      // 本地必须清掉，即使服务端吊销失败（弱网 / 过期 token）
    }
    clearSession()
  }

  function clearSession(): void {
    accessToken.value = ''
    wallet.value = null
    compliance.value = null
    nickname.value = ''
    uid.value = ''
    phoneMasked.value = ''
    isNewUser.value = false
    platform.storage.remove(STORAGE_KEYS.ACCESS_TOKEN)
    platform.storage.remove(STORAGE_KEYS.REFRESH_TOKEN)
  }

  return {
    accessToken,
    nickname,
    uid,
    phoneMasked,
    isNewUser,
    wallet,
    compliance,
    isLoggedIn,
    diamond,
    ticket,
    freeToday,
    login,
    logout,
    clearSession,
    applyLogin,
    refreshWallet,
    refreshCompliance,
  }
})
