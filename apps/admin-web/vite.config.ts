import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * 运营后台构建配置。
 *
 * 与用户端（uni-app）完全隔离：**不引入 uni-app 插件**，只是普通 Vue3 SPA。
 * 共享的是 `packages/shared`（schema/domain）与 `packages/api-mock`（联调期假数据），
 * 所以后端就绪后这里只需要把 baseURL 指过去，页面不用改。
 */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  optimizeDeps: {
    exclude: ['@aichar/shared', '@aichar/platform', '@aichar/api-mock'],
  },
})
