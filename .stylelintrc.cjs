/**
 * Stylelint 配置（02 §2.6 的两条样式门禁 + 基础健康度规则）。
 *
 * 落地的两条门禁（用内置规则的组合实现，效果比自写插件更严格且可维护）：
 *   1. `no-hex-color`        → color-no-hex + color-named:never + function-disallowed-list(rgb/hsl…)
 *   2. `no-root-selector-on-mp` → selector-disallowed-list: [:root, html]
 *      （小程序 WXSS 对 :root/html 支持不完整，变量必须挂 `page{}` 与 `.theme-*` 根 view）
 *
 * 例外：`packages/design-tokens/dist/**` 是生成物（色值只能来自主题 JSON），不参与 lint。
 */
module.exports = {
  ignoreFiles: [
    '**/node_modules/**',
    '**/dist/**',
    'prototype/**',
    'docs/**',
    'apps/*/unpackage/**',
  ],
  rules: {
    // ★ no-hex-color
    'color-no-hex': [true, { message: '禁止 hex 字面量，请使用 var(--token)（02 §2.6）' }],
    'color-named': ['never', { message: '禁止颜色关键字，请使用 var(--token)' }],
    'function-disallowed-list': [
      ['rgb', 'rgba', 'hsl', 'hsla'],
      { message: '禁止 rgb/rgba/hsl 字面量，请使用 var(--token) 或其 -soft 派生变量' },
    ],

    // ★ no-root-selector-on-mp
    'selector-disallowed-list': [
      [':root', 'html'],
      { message: '禁止 :root / html 选择器：小程序变量必须挂 page{} 与根 view 的 .theme-* 类' },
    ],

    // 基础健康度（不引入第三方 config，避免样式规则随大版本漂移）
    'block-no-empty': true,
    'declaration-block-no-duplicate-properties': [true, { ignore: ['consecutive-duplicates'] }],
    'no-duplicate-selectors': true,
    'unit-no-unknown': true,
    'property-no-unknown': [true, { ignoreProperties: ['safe-area-inset-bottom'] }],
    'comment-no-empty': true,
  },
  overrides: [
    {
      files: ['**/*.scss'],
      customSyntax: 'postcss-scss',
    },
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html',
    },
  ],
}
