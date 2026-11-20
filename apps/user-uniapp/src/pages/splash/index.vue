<template>
  <view class="page-root splash" :class="rootClass">
    <view class="splash__body">
      <view class="splash__logo">
        <text class="splash__logo-mark">✦</text>
      </view>
      <text class="splash__title">AICar 圣域</text>
      <text class="splash__sub">{{ statusText }}</text>

      <aichar-async-state
        v-if="state === 'error'"
        state="error"
        :error="error"
        empty-text=""
        @retry="load"
      />

      <view v-else class="splash__pools">
        <text v-if="state === 'ready'" class="splash__hint">
          进行中卡池 {{ bootstrap?.activePools.length ?? 0 }} 个 · 公告 {{ bootstrap?.announcements.length ?? 0 }} 条
        </text>
        <view class="splash__dots">
          <view v-for="n in 3" :key="n" class="splash__dot" :class="{ 'is-on': loading && step === n }" />
        </view>
      </view>
    </view>

    <text class="splash__footer">健康游戏忠告 · 理性消费</text>
  </view>
</template>

<script setup lang="ts">
/**
 * 页 1 · 启动页（02 §1.7 splash）
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { HttpError } from '@aichar/shared'
import { ERROR_CODE } from '@aichar/shared/schema'
import { fetchBootstrap, type Bootstrap } from '@/api'
import { useTheme } from '@/composables/useTheme'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const user = useUserStore()
const { rootClass, setTheme } = useTheme()

const state = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref<string>('')
const bootstrap = ref<Bootstrap | null>(null)
const step = ref<number>(1)
const loading = computed<boolean>(() => state.value === 'loading')

const statusText = computed<string>(() => {
  if (state.value === 'error') return '启动失败，请点击重试'
  if (state.value === 'ready') return `主题 ${bootstrap.value?.defaultTheme ?? ''} 已就绪`
  return '正在加载…'
})

async function load(): Promise<void> {
  state.value = 'loading'
  error.value = ''
  try {
    step.value = 1
    bootstrap.value = await fetchBootstrap()

    step.value = 2
    if (user.isLoggedIn && bootstrap.value.defaultTheme) {
      setTheme(bootstrap.value.defaultTheme)
    }
    if (user.isLoggedIn) {
      await user.refreshWallet()
      await user.refreshCompliance()
    }

    step.value = 3
    state.value = 'ready'
    if (user.isLoggedIn) platform.router.switchTab('/pages/pool/index')
    else platform.router.replace('/pages/login/index')
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : '网络异常，请重试'
    const code = err instanceof HttpError ? err.code : 0
    const expired =
      code === ERROR_CODE.UNAUTHORIZED ||
      code === ERROR_CODE.TOKEN_EXPIRED ||
      message.includes('登录已过期')
    if (user.isLoggedIn && expired) {
      await user.logout()
      platform.router.replace('/pages/login/index')
      return
    }
    state.value = 'error'
    error.value = message
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
.splash {
  align-items: center;
  justify-content: center;
  padding: var(--space-6);
  background: var(--grad-banner);
}

.splash__body {
  display: flex;
  flex: 1;
  width: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
}

.splash__logo {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 84px;
  height: 84px;
  border-radius: var(--radius-xl);
  background: var(--grad-btn);
  box-shadow: var(--glow);
}

.splash__logo-mark {
  font-size: var(--fx-3xl);
  color: var(--text-inv);
}

.splash__title {
  margin-top: var(--space-2);
  font-size: var(--fx-2xl);
  font-weight: var(--fw-bold);
  letter-spacing: 0.14em;
  color: var(--text-1);
}

.splash__sub {
  font-size: var(--fx-sm);
  color: var(--text-2);
}

.splash__pools {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.splash__hint {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.splash__dots {
  display: flex;
  flex-direction: row;
  gap: var(--space-2);
}

.splash__dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-3);
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.splash__dot.is-on {
  background: var(--accent);
  transform: scale(1.25);
}

.splash__footer {
  padding-bottom: env(safe-area-inset-bottom, 0px);
  font-size: var(--fx-xs);
  letter-spacing: 0.08em;
  color: var(--text-3);
}
</style>
