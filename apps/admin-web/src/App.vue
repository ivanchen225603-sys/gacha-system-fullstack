<template>
  <main v-if="!session" class="login-panel">
    <el-card class="login-card" shadow="always">
      <div class="login-brand">
        <div class="login-brand__badge">✦</div>
        <div>
          <h1 class="login-brand__title">AICar 抽卡运营工作台</h1>
          <p class="login-brand__sub">卡池配置 · 概率模拟 · 流水重放 · 审计闭环</p>
        </div>
      </div>

      <el-alert
        title="隔离演示环境：默认账号仅供本地面试/测试展示，请勿公开部署。"
        type="warning"
        :closable="false"
      />

      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item label="管理员账号">
          <el-input
            v-model="username"
            size="large"
            autocomplete="username"
            aria-label="账号"
            placeholder="请输入账号"
            data-testid="login-username"
          />
        </el-form-item>
        <el-form-item label="登录密码">
          <el-input
            v-model="password"
            size="large"
            type="password"
            show-password
            autocomplete="current-password"
            aria-label="密码"
            placeholder="请输入密码"
            data-testid="login-password"
          />
        </el-form-item>

        <el-alert
          v-if="error"
          data-testid="login-error"
          :title="error"
          type="error"
          :closable="false"
          role="alert"
        />

        <el-button
          class="login-submit-btn"
          native-type="submit"
          type="primary"
          size="large"
          data-testid="login-submit"
          :loading="busy"
          :disabled="!username || !password"
        >
          登录运营后台
        </el-button>
      </el-form>

      <p class="login-hint">
        本地默认演示账号：<code>admin</code> / <code>admin123</code>
      </p>
    </el-card>
  </main>

  <el-container v-else class="admin-shell">
    <el-aside width="220px" class="admin-aside">
      <div class="aside-brand">
        <h2 class="aside-brand__title">✦ AICar 运营台</h2>
        <p class="aside-brand__sub">配置 · 模拟 · 审计闭环</p>
      </div>
      <el-menu class="admin-menu" :default-active="route.path" router>
        <el-menu-item v-for="item in ADMIN_MENU" :key="item.path" :index="item.path">
          {{ item.title }}
        </el-menu-item>
      </el-menu>
    </el-aside>

    <el-container>
      <el-header class="admin-header">
        <strong class="admin-header__title">{{ route.meta.title }}</strong>
        <el-tag type="warning" effect="light" size="small">演示环境 · RBAC & 审计已启用</el-tag>
        <span class="admin-header__user">
          <span>👤</span>
          <span>{{ session.username }}</span>
        </span>
        <el-button size="small" plain @click="signOut">退出会话</el-button>
      </el-header>

      <el-main class="admin-main">
        <router-view :key="route.path" />
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { ADMIN_MENU } from './router'
import { session, login, signOut } from './api'

const route = useRoute()
const username = ref('admin')
const password = ref('')
const busy = ref(false)
const error = ref('')

async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await login(username.value, password.value)
    password.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '登录失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>
