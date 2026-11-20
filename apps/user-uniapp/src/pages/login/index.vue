<template>
  <view class="page-root login" :class="rootClass">
    <aichar-nav-bar title="登录" :back="false" right-slot="跳过" @right="skip" />

    <view class="page-body login__body">
      <!-- 全屏沉浸式卡牌背景画卷（通过 CardArt 渲染扇形排布的黄金圣衣/神明卡面背景） -->
      <view class="login__bg" aria-hidden="true">
        <view class="login__bg-glow" />
        <view class="login__bg-fan">
          <view
            v-for="(bgCard, idx) in bgCards"
            :key="bgCard.id"
            class="login__bg-card"
            :class="`login__bg-card--${idx + 1}`"
          >
            <aichar-card-art
              image=""
              :card-style="bgCard.style"
              :color="bgCard.color"
              :rarity="5"
              :alt="bgCard.name"
              size="lg"
              :show-stars="true"
            />
          </view>
        </view>
        <view class="login__bg-vignette" />
      </view>

      <!-- 居中登录主卡片（无左侧冗余说明框，卡片自带圣域卡面顶图背景） -->
      <view class="page-content login__content">
        <view class="surface login__card">
          <!-- 登录卡片顶部的卡牌原画横幅背景 -->
          <view class="login__card-banner">
            <view class="login__banner-art" aria-hidden="true">
              <view class="login__banner-card login__banner-card--left">
                <aichar-card-art image="" card-style="sea" color="var(--accent-2)" :rarity="5" alt="" size="md" />
              </view>
              <view class="login__banner-card login__banner-card--center">
                <aichar-card-art image="" card-style="gold" color="var(--rarity-5)" :rarity="5" alt="" size="md" :show-stars="true" />
              </view>
              <view class="login__banner-card login__banner-card--right">
                <aichar-card-art image="" card-style="goddess" color="var(--rarity-4)" :rarity="5" alt="" size="md" />
              </view>
            </view>
            <view class="login__banner-mask" />
            <view class="login__banner-meta">
              <view class="login__badge">
                <text class="login__badge-text">✦ AICAR 圣域通行证</text>
              </view>
              <text class="login__title">欢迎回到圣域</text>
              <text class="login__sub">三端账号资产、图鉴与保底进度实时互通</text>
            </view>
          </view>

          <!-- 小程序与 App 端专属：微信一键授权登录 / 手机号登录 Tab 切换（替代上下堆叠排版） -->
          <view v-if="isMpOrApp" class="login__tabs" role="tablist">
            <view
              class="login__tab"
              :class="{ 'is-active': activeTab === 'wx' }"
              role="tab"
              :aria-selected="activeTab === 'wx'"
              @tap="switchTab('wx')"
              @click="switchTab('wx')"
            >
              <text class="login__tab-text">微信一键登录</text>
            </view>
            <view
              class="login__tab"
              :class="{ 'is-active': activeTab === 'phone' }"
              role="tab"
              :aria-selected="activeTab === 'phone'"
              @tap="switchTab('phone')"
              @click="switchTab('phone')"
            >
              <text class="login__tab-text">手机号登录</text>
            </view>
          </view>

          <!-- Tab 面板 A：微信一键授权登录（小程序 / App 切换到微信 Tab 时展示） -->
          <view v-if="isMpOrApp && activeTab === 'wx'" class="login__form-body">
            <view class="login__wx-hero">
              <view class="login__wx-emblem">
                <text class="login__wx-emblem-icon">✦</text>
              </view>
              <text class="login__wx-title">
                {{ isMp ? '微信小程序一键授权' : 'App 微信快捷授权' }}
              </text>
              <text class="login__wx-desc">
                授权后自动同步圣域通行证，无需记忆密码，抽卡保底与圣衣图鉴跨端实时互通
              </text>
            </view>

            <view class="login__agree" @tap="agreed = !agreed">
              <view class="login__check" :class="{ 'is-on': agreed }">
                <text v-if="agreed" class="login__check-mark">✓</text>
              </view>
              <text class="login__agree-text">我已阅读并同意《用户协议》与《隐私政策》</text>
            </view>

            <aichar-button
              type="primary"
              size="lg"
              :block="true"
              :loading="submitting"
              :disabled="!agreed || submitting"
              :label="isMp ? '微信一键授权登录' : '微信一键登录'"
              @click="submitWechat"
            />

            <text v-if="errorText" class="login__error">{{ errorText }}</text>

            <view class="login__guest-bar">
              <text class="login__skip" role="button" @click="skip">跳过，先看看卡池</text>
            </view>
          </view>

          <!-- Tab 面板 B：手机号 + 验证码登录（Web / H5 移动端默认展示，小程序 / App 切换至手机号 Tab 展示） -->
          <view v-else class="login__form-body">
            <view class="login__form-head">
              <text class="login__form-title">手机号验证码登录</text>
              <view class="login__demo-pill" role="button" @tap="fillDemo" @click="fillDemo">
                <text class="login__demo-pill-text">填入体验号</text>
              </view>
            </view>

            <view class="login__field">
              <text class="login__label">手机号</text>
              <view class="login__input-shell" :class="{ 'is-valid': phoneValid }">
                <view class="login__prefix">
                  <text class="login__prefix-text">+86</text>
                </view>
                <input
                  v-model="phone"
                  class="login__input"
                  type="number"
                  maxlength="11"
                  placeholder="请输入手机号"
                  placeholder-class="login__placeholder"
                />
              </view>
            </view>

            <view class="login__field">
              <text class="login__label">验证码</text>
              <view class="login__code-row">
                <view class="login__input-shell login__input-shell--code" :class="{ 'is-valid': codeValid }">
                  <view class="login__prefix login__prefix--icon">
                    <text class="login__prefix-text">✦</text>
                  </view>
                  <input
                    v-model="code"
                    class="login__input login__input--code"
                    type="number"
                    maxlength="6"
                    placeholder="6 位验证码"
                    placeholder-class="login__placeholder"
                  />
                </view>
                <aichar-button
                  type="ghost"
                  size="sm"
                  :label="countdown > 0 ? `${countdown}s 后重发` : '获取验证码'"
                  :disabled="countdown > 0 || !phoneValid"
                  @click="sendCode"
                />
              </view>
              <view class="login__tip-bar">
                <text class="login__tip-dot">●</text>
                <text class="login__tip">开发联调阶段：任意 4~6 位验证码均可通过</text>
              </view>
            </view>

            <view class="login__agree" @tap="agreed = !agreed">
              <view class="login__check" :class="{ 'is-on': agreed }">
                <text v-if="agreed" class="login__check-mark">✓</text>
              </view>
              <text class="login__agree-text">我已阅读并同意《用户协议》与《隐私政策》</text>
            </view>

            <aichar-button
              type="primary"
              size="lg"
              :block="true"
              :loading="submitting"
              :disabled="!canSubmit"
              :label="submitting ? '登录中…' : '登录'"
              @click="submit"
            />

            <text v-if="errorText" class="login__error">{{ errorText }}</text>

            <view class="login__guest-bar">
              <text class="login__skip" role="button" @click="skip">跳过，先看看卡池</text>
            </view>
          </view>
        </view>
      </view>
    </view>
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 2 · 登录（02 §1.7 login）
 *
 * 布局规范：
 * - 四端统一移除冗余文字说明侧栏，采用沉浸式圣域卡牌阵列背景 + 卡片顶图横幅。
 * - Web 桌面与 H5 移动端直接展示手机号验证码登录卡片。
 * - 微信小程序端与 App 端采用「微信一键登录 | 手机号登录」Tab 切换，避免上下堆叠。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'

import { getPlatform } from '@aichar/platform'
import { isPhone } from '@aichar/shared/validate'
import { useTheme } from '@/composables/useTheme'
import { useUserStore } from '@/stores/user'
import { finishLogin } from '@/composables/sessionRecovery'

const platform = getPlatform()
const user = useUserStore()
let returnTarget = ''
onLoad((query) => {
  returnTarget = ''
  if (typeof query?.returnTo === 'string') {
    returnTarget = query.returnTo
    // Native page options may retain the escaping on this nested URL.
    if (/^%2f/i.test(returnTarget)) {
      try { returnTarget = decodeURIComponent(returnTarget) } catch { returnTarget = '' }
    }
    return
  }
  if (typeof query?.returnCardId !== 'string' || !query.returnCardId) return
  returnTarget = '/pages/collection/detail?cardId=' + encodeURIComponent(query.returnCardId)
  if (typeof query.entry === 'string') returnTarget += '&entry=' + encodeURIComponent(query.entry)
  if (typeof query.from === 'string') returnTarget += '&from=' + encodeURIComponent(query.from)
})
const { rootClass } = useTheme()

/** 背景画卷使用的 5 张圣域主题卡面配置（通过 CardArt 渲染，不直连占位组件） */
const bgCards = [
  { id: 'bg-1', name: '海皇波塞冬', style: 'sea', color: 'var(--accent-2)' },
  { id: 'bg-2', name: '双子座撒加', style: 'gold', color: 'var(--accent)' },
  { id: 'bg-3', name: '射手座艾奥罗斯', style: 'gold', color: 'var(--rarity-5)' },
  { id: 'bg-4', name: '雅典娜沙织', style: 'goddess', color: 'var(--rarity-4)' },
  { id: 'bg-5', name: '冥王哈迪斯', style: 'hades', color: 'var(--rarity-3)' },
] as const

const isMp = computed<boolean>(() => platform.capabilities.name === 'mp-weixin')
const isMpOrApp = computed<boolean>(
  () => platform.capabilities.name === 'mp-weixin' || platform.capabilities.name === 'app',
)

const activeTab = ref<'wx' | 'phone'>(isMpOrApp.value ? 'wx' : 'phone')
const phone = ref<string>('')
const code = ref<string>('')
const agreed = ref<boolean>(true)
const submitting = ref<boolean>(false)
const errorText = ref<string>('')
const countdown = ref<number>(0)

let timer: ReturnType<typeof setInterval> | null = null
let lastActionAt = 0

const phoneValid = computed<boolean>(() => isPhone(phone.value))
const codeValid = computed<boolean>(() => /^\d{4,6}$/.test(code.value))
const canSubmit = computed<boolean>(() => phoneValid.value && codeValid.value && agreed.value && !submitting.value)

function switchTab(tab: 'wx' | 'phone'): void {
  activeTab.value = tab
  errorText.value = ''
}

function fillDemo(): void {
  const now = Date.now()
  if (now - lastActionAt < 250) return
  lastActionAt = now
  phone.value = '13800008888'
  code.value = '123456'
  agreed.value = true
  platform.toast.show('已填入演示账号与验证码', { tone: 'info' })
}

function sendCode(): void {
  if (!phoneValid.value || countdown.value > 0) return
  countdown.value = 60
  if (timer) clearInterval(timer)
  timer = setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }, 1000)
  platform.toast.show('验证码已发送（联调阶段任意 4~6 位可通过）', { tone: 'info' })
}

async function submit(): Promise<void> {
  if (!canSubmit.value) return
  submitting.value = true
  errorText.value = ''
  try {
    await user.login(phone.value, code.value)
    await user.refreshWallet()
    finishLogin(returnTarget)
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '登录失败，请重试'
  } finally {
    submitting.value = false
  }
}

async function submitWechat(): Promise<void> {
  if (!agreed.value || submitting.value) return
  submitting.value = true
  errorText.value = ''
  try {
    await platform.login.login('wechat')
    await user.login('13800008888', '123456')
    await user.refreshWallet()
    finishLogin(returnTarget)
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '微信授权登录失败，请重试'
  } finally {
    submitting.value = false
  }
}

function skip(): void {
  platform.router.replace('/pages/pool/index')
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

defineExpose({ submit, submitWechat, skip, sendCode, fillDemo, switchTab })
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.login {
  position: relative;
  overflow: hidden;
  background: var(--bg-0);
}

.login__body {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  /* 高度交给父级 .page-root（它已处理 100vh / 100dvh 差异）。
     这里再写 100vh 会在 H5 移动浏览器上按"大视口"算（含地址栏），
     导致登录卡被下推、首屏多出一截滚动。 */
  min-height: 0;
}

/* ===== 全屏圣域卡牌阵列背景图层 ===== */
.login__bg {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 0;
}

.login__bg-glow {
  position: absolute;
  inset: -15%;
  background:
    radial-gradient(60% 50% at 50% 35%, var(--rarity-5-soft), transparent 70%),
    radial-gradient(55% 45% at 20% 80%, var(--accent-soft), transparent 65%),
    radial-gradient(55% 45% at 85% 20%, var(--accent-soft), transparent 65%),
    var(--grad-banner);
}

.login__bg-fan {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 100%;
  max-width: 1180px;
  height: 460px;
  transform: translate(-50%, -52%);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.34;
}

.login__bg-card {
  position: absolute;
  width: 180px;
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  transition: transform var(--dur-slow) var(--ease-out);
}

.login__bg-card--1 {
  transform: translateX(-290px) translateY(28px) rotate(-18deg) scale(0.88);
}

.login__bg-card--2 {
  transform: translateX(-150px) translateY(8px) rotate(-9deg) scale(0.95);
}

.login__bg-card--3 {
  transform: translateX(0) translateY(-12px) rotate(0deg) scale(1.06);
  z-index: 2;
}

.login__bg-card--4 {
  transform: translateX(150px) translateY(8px) rotate(9deg) scale(0.95);
}

.login__bg-card--5 {
  transform: translateX(290px) translateY(28px) rotate(18deg) scale(0.88);
}

.login__bg-vignette {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at 50% 50%, transparent 15%, var(--bg-0) 92%),
    linear-gradient(180deg, var(--bg-0) 0%, transparent 22%, transparent 78%, var(--bg-0) 100%);
  opacity: 0.78;
}

/* ===== 居中毛玻璃卡片容器 ===== */
.login__content {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 440px;
  margin: 0 auto;
  padding: var(--space-4) var(--space-4) var(--space-6);
}

.login__card {
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-xl);
  border: 1px solid var(--line-2);
  background: var(--bg-card);
  box-shadow: var(--shadow), var(--glow);
  overflow: hidden;
  backdrop-filter: blur(16px);
}

/* 卡片顶部：圣域三卡原画视觉横幅 */
.login__card-banner {
  position: relative;
  min-height: 148px;
  padding: var(--space-5) var(--space-5) var(--space-4);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  background:
    radial-gradient(80% 90% at 50% 0%, var(--rarity-5-soft), transparent 75%),
    var(--grad-banner);
  border-bottom: 1px solid var(--line-2);
  overflow: hidden;
}

.login__banner-art {
  position: absolute;
  right: -8px;
  top: -10px;
  bottom: -14px;
  width: 210px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0.82;
}

.login__banner-card {
  position: absolute;
  width: 84px;
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}

.login__banner-card--left {
  transform: translateX(-44px) translateY(8px) rotate(-12deg) scale(0.86);
}

.login__banner-card--center {
  transform: translateX(0) translateY(0) rotate(-2deg) scale(0.98);
  z-index: 2;
}

.login__banner-card--right {
  transform: translateX(42px) translateY(10px) rotate(10deg) scale(0.86);
}

.login__banner-mask {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(90deg, var(--bg-1) 18%, transparent 92%),
    linear-gradient(180deg, transparent 35%, var(--bg-card) 100%);
  pointer-events: none;
}

.login__banner-meta {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}

.login__badge {
  padding: 2px var(--space-2-5);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
}

.login__badge-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  letter-spacing: 0.06em;
  color: var(--accent);
}

.login__title {
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  letter-spacing: 0.02em;
}

.login__sub {
  font-size: var(--fx-xs);
  color: var(--text-2);
}

/* ===== 小程序 / App 端 Tab 切换栏 ===== */
.login__tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-1-5);
  margin: var(--space-4) var(--space-5) 0;
  padding: 4px;
  border-radius: var(--radius-lg);
  background: var(--bg-input);
  border: 1px solid var(--line);
}

.login__tab {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 38px;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.login__tab.is-active {
  background: var(--grad-btn);
  box-shadow: var(--glow);
}

.login__tab-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-semibold);
  color: var(--text-2);
}

.login__tab.is-active .login__tab-text {
  color: var(--text-inv);
  font-weight: var(--fw-bold);
}

/* ===== 表单主体与微信一键授权面板 ===== */
.login__form-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3-5);
  padding: var(--space-5);
}

.login__wx-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-3);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(70% 70% at 50% 0%, var(--accent-soft), transparent 75%),
    var(--bg-1);
  border: 1px solid var(--line-2);
}

.login__wx-emblem {
  width: 52px;
  height: 52px;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  box-shadow: var(--glow);
  display: flex;
  align-items: center;
  justify-content: center;
}

.login__wx-emblem-icon {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
}

.login__wx-title {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.login__wx-desc {
  font-size: var(--fx-xs);
  color: var(--text-2);
  line-height: var(--lh-base);
}

.login__form-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.login__form-title {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.login__demo-pill {
  flex: none;
  padding: var(--space-0-5) var(--space-2-5);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: 1px solid var(--line-2);
  cursor: pointer;
}

.login__demo-pill-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-semibold);
  color: var(--accent);
}

.login__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.login__label {
  font-size: var(--fx-xs);
  font-weight: var(--fw-semibold);
  color: var(--text-2);
}

.login__input-shell {
  display: flex;
  flex-direction: row;
  align-items: center;
  height: 46px;
  padding: 0 var(--space-3) 0 var(--space-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-input);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.login__input-shell:focus-within {
  border-color: var(--accent);
  box-shadow: var(--glow);
}

.login__input-shell.is-valid {
  border-color: var(--line-2);
}

.login__prefix {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px var(--space-2);
  margin-right: var(--space-2);
  border-radius: var(--radius-xs);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
}

.login__prefix--icon {
  padding: 2px 7px;
}

.login__prefix-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-semibold);
  color: var(--accent);
}

.login__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  font-size: var(--fx-base);
  color: var(--text-1);
  background: transparent;
}

.login__code-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.login__input-shell--code {
  flex: 1;
  min-width: 0;
}

.login__placeholder {
  color: var(--text-3);
}

.login__tip-bar {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1-5);
  padding: var(--space-1-5) var(--space-2-5);
  border-radius: var(--radius-sm);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
}

.login__tip-dot {
  font-size: 8px;
  color: var(--accent);
}

.login__tip {
  font-size: var(--fx-xs);
  color: var(--text-2);
}

.login__agree {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
  user-select: none;
}

.login__check {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex: none;
  border: 1px solid var(--line-2);
  border-radius: var(--radius-xs);
  background: var(--bg-input);
}

.login__check.is-on {
  border-color: var(--accent);
  background: var(--accent);
}

.login__check-mark {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
}

.login__agree-text {
  font-size: var(--fx-xs);
  color: var(--text-2);
  line-height: var(--lh-base);
}

.login__error {
  font-size: var(--fx-xs);
  color: var(--danger);
  text-align: center;
  min-height: 16px;
}

.login__guest-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  padding-top: var(--space-2);
  border-top: var(--border-hairline) solid var(--line);
}

.login__skip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
  text-align: center;
  font-size: var(--fx-sm);
  font-weight: var(--fw-semibold);
  color: var(--accent);
  cursor: pointer;
}

@include bp.up(md) {
  .login__content {
    max-width: 460px;
    padding-top: var(--space-8);
    padding-bottom: var(--space-8);
  }

  .login__bg-fan {
    opacity: 0.48;
  }

  .login__bg-card {
    width: 220px;
  }

  .login__bg-card--1 {
    transform: translateX(-390px) translateY(36px) rotate(-18deg) scale(0.9);
  }

  .login__bg-card--2 {
    transform: translateX(-200px) translateY(10px) rotate(-9deg) scale(0.98);
  }

  .login__bg-card--3 {
    transform: translateX(0) translateY(-16px) rotate(0deg) scale(1.08);
  }

  .login__bg-card--4 {
    transform: translateX(200px) translateY(10px) rotate(9deg) scale(0.98);
  }

  .login__bg-card--5 {
    transform: translateX(390px) translateY(36px) rotate(18deg) scale(0.9);
  }
}
</style>
