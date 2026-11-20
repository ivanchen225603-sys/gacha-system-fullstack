/**
 * 根 ESLint 配置（02 §2.6）。
 * 两条自定义规则来自工作区内的 `eslint-plugin-aichar`：
 *   - aichar/no-conditional-compile
 *   - aichar/no-direct-card-art
 * 样式里的 hex/rgb 与 `:root` 由 `.stylelintrc.cjs` 拦截。
 */
module.exports = {
  root: true,
  env: { browser: true, es2022: true, node: true },
  parser: 'vue-eslint-parser',
  parserOptions: {
    parser: '@typescript-eslint/parser',
    ecmaVersion: 2022,
    sourceType: 'module',
    extraFileExtensions: ['.vue'],
  },
  globals: {
    uni: 'readonly',
    wx: 'readonly',
    plus: 'readonly',
    getCurrentPages: 'readonly',
    UniApp: 'readonly',
  },
  plugins: ['@typescript-eslint', 'vue', 'aichar'],
  extends: ['eslint:recommended', 'plugin:vue/vue3-essential', 'plugin:@typescript-eslint/recommended'],
  settings: {
    'import/resolver': { typescript: {} },
  },
  rules: {
    // ★ 一致性防线
    'aichar/no-conditional-compile': ['error', { allow: ['packages/platform/src/adapters/'] }],
    // CardArt 自身与 ui 的统一出口必须能引 CardPlaceholder，其余位置一律禁止（D12）
    // 例外仅限 dev/components.vue：S2 组件验收页要逐个预览 30 个原子，
    // CardPlaceholder 本身是原子之一（02 §2 C 组 5 个），不预览它就无法验收。
    // 该页不进生产路由，也不产出面客卡面，故不构成 D12 的绕过。
    'aichar/no-direct-card-art': [
      'error',
      {
        allow: [
          'packages/ui/src/card/CardArt.vue',
          'packages/ui/src/index.ts',
          'apps/user-uniapp/src/pages/dev/components.vue',
        ],
      },
    ],

    // 工程可读性（保持在 M0 可执行，不做风格洁癖）
    'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-unused-vars': 'off',
    '@typescript-eslint/no-empty-object-type': 'off',
    '@typescript-eslint/consistent-type-imports': 'off',
    'vue/multi-word-component-names': 'off',
    'vue/no-v-html': 'off',
    'vue/require-default-prop': 'off',
    'vue/require-explicit-emits': 'off',
    // TypeScript 有类型检查兜底，no-undef 会把类型名/类型断言误判为未定义变量
    // （官方 @typescript-eslint 文档同样建议在 TS 项目里关闭它）
    'no-undef': 'off',
  },
  overrides: [
    {
      files: ['*.cjs', '*.js', '*.mjs', 'tools/**'],
      parser: 'espree',
      parserOptions: { ecmaVersion: 2022, sourceType: 'script' },
      env: { node: true },
    },
    {
      files: ['packages/design-tokens/scripts/**/*.ts', 'tools/**/*.ts'],
      env: { node: true },
      rules: {
        // 构建脚本是 CLI 工具，输出就是它的产品，允许 console
        'no-console': 'off',
      },
    },
  ],
  ignorePatterns: [
    'node_modules/',
    'dist/',
    '**/dist/',
    'prototype/',
    'docs/',
    '**/*.d.ts',
    'apps/*/unpackage/',
  ],
}
