/**
 * design-tokens 构建脚本：themes/*.json + tokens.base.json → dist/*
 *
 * 产物（02 §1.2 / §4.2）：
 *   dist/tokens.css        page{} 兜底 + 7 组 `.theme-x` / `[data-theme="x"]` 规则（**禁 :root**，小程序可直用）
 *   dist/tokens.scss       SCSS map 镜像（后台只取色板）
 *   dist/uni-theme.json    { themeId: { var: value } }，运行时注入用
 *   dist/card-styles.css   7 种卡面模板（S3 定稿，此处先出骨架，只吃 --card-main / --rarity-*）
 *   dist/contrast-report.md 21 组 × 7 主题实测值
 *
 * 门禁：
 *   - 变量名白名单 + 全必填（schema/theme.schema.json）
 *   - tokens.base.json 里不允许出现颜色
 *   - 21 组对比度 ≥ 4.5，否则构建失败（01 §1.6.3）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COMBOS,
  GATE_MIN,
  evaluateAll,
  loadThemes,
  parseColor,
  renderReport,
  type ThemeTokens,
} from './contrast.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** 默认主题：小程序 `page{}` 兜底必须用它，否则首屏会闪一帧别的主题色 */
const DEFAULT_THEME_ID = 'goldcloth'
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')

/** 从主题色派生的「柔和底色」别名：组件禁止写 rgba() 字面量，只能用这些变量 */
const SOFT_SOURCES: Array<[source: string, alias: string]> = [
  ['--success', '--success-soft'],
  ['--warning', '--warning-soft'],
  ['--info', '--info-soft'],
  ['--rarity-3', '--rarity-3-soft'],
  ['--rarity-4', '--rarity-4-soft'],
  ['--rarity-5', '--rarity-5-soft'],
]

const COLOR_LIKE_RE = /(#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|linear-gradient|radial-gradient)/

interface BaseTokens {
  vars: Record<string, string>
  breakpoints: Record<string, number>
  grid: Record<string, { cols: number; rows: number; gap: number }>
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`[design-tokens] ${message}`)
}

/** 变量名白名单 + 必填 + 值格式（等价于 schema/theme.schema.json 的运行时断言） */
function validateTheme(
  theme: ThemeTokens,
  whitelist: string[],
  knownIds: string[],
): void {
  assert(typeof theme.id === 'string' && theme.id.length > 0, '主题缺少 id')
  assert(typeof theme.name === 'string' && theme.name.length > 0, `${theme.id} 缺少 name`)
  assert(knownIds.includes(theme.id), `${theme.id} 不在 schema 的 id 枚举里`)
  const keys = Object.keys(theme.vars)
  const missing = whitelist.filter((k) => !keys.includes(k))
  const extra = keys.filter((k) => !whitelist.includes(k))
  assert(missing.length === 0, `${theme.id} 缺少变量：${missing.join(', ')}`)
  assert(extra.length === 0, `${theme.id} 出现白名单外变量：${extra.join(', ')}`)
  for (const [key, value] of Object.entries(theme.vars)) {
    const ok =
      parseColor(value) !== null ||
      /^(linear|radial|conic)-gradient\(/.test(value) ||
      /^var\(/.test(value) ||
      isCompositeShadow(key, value)
    assert(ok, `${theme.id} 的 ${key} 值格式不合法：${value}`)
  }
}

/**
 * 复合阴影令牌（`--shadow*` / `--glow*`）允许出现 `0 12px 40px rgba(...)` 这种整体写法。
 *
 * 为什么单独放行：这类值不是"一个颜色"，而是"偏移 + 模糊 + 颜色"的完整阴影表达式，
 * 组件里统一用 `box-shadow: var(--glow-5)` 引用，不存在硬编码色值的问题
 * （`--shadow*`/`--glow*` 之外的颜色变量仍然只允许纯色/渐变/var()）。
 */
function isCompositeShadow(key: string, value: string): boolean {
  if (!/^--(shadow|glow)/.test(key)) return false
  const hasLength = /\d(px|em|rem|%)?/.test(value)
  const hasColorish = /(rgba?\(|#[0-9a-fA-F]{3,8}|var\(--)/.test(value)
  return hasLength && hasColorish
}

function validateBase(base: BaseTokens): void {
  for (const [key, value] of Object.entries(base.vars)) {
    assert(!COLOR_LIKE_RE.test(value), `tokens.base.json 不允许出现颜色：${key} = ${value}`)
    assert(key.startsWith('--'), `tokens.base.json 的键必须是 CSS 变量：${key}`)
  }
}

function hexToSoft(hex: string, alpha: number): string | null {
  const rgb = parseColor(hex)
  if (!rgb) return null
  const r = Math.round(rgb.r)
  const g = Math.round(rgb.g)
  const b = Math.round(rgb.b)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function deriveAliases(theme: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [source, alias] of SOFT_SOURCES) {
    const value = theme.vars[source]
    if (!value) continue
    const soft = hexToSoft(value, 0.16)
    if (soft) out[alias] = soft
  }
  out['--focus-ring'] = '0 0 0 2px var(--focus)'
  return out
}

function block(selector: string, vars: Record<string, string>, indent = '  '): string {
  const body = Object.entries(vars)
    .map(([key, value]) => `${indent}${key}: ${value};`)
    .join('\n')
  return `${selector} {\n${body}\n}\n`
}

function buildCss(themes: ThemeTokens[], base: BaseTokens): string {
  const out: string[] = []
  out.push('/* 由 @aichar/design-tokens 生成，请勿手改。源：tokens.base.json + themes/*.json */')
  out.push('/* 小程序：变量挂 page{} 兜底；三端：页面根 view 用 .theme-xxx 承载主题（禁 :root） */')
  out.push('')

  const defaultTheme = themes.find((theme) => theme.id === DEFAULT_THEME_ID) ?? themes[0]
  out.push(
    block('page', { ...base.vars, ...defaultTheme.vars, ...deriveAliases(defaultTheme) }),
  )

  // ② 每套主题一组选择器：类名给根 view，属性选择器给 H5/后台（可选增强）
  for (const theme of themes) {
    const selector = `.theme-${theme.id},\n[data-theme="${theme.id}"]`
    out.push(block(selector, { ...base.vars, ...theme.vars, ...deriveAliases(theme) }))
  }
  return out.join('\n')
}

function buildScss(themes: ThemeTokens[], base: BaseTokens): string {
  const themeMap = themes
    .map((theme) => {
      const entries = Object.entries({ ...theme.vars, ...deriveAliases(theme) })
        .map(([key, value]) => `    ("${key}", ${value})`)
        .join(',\n')
      return `  ("${theme.id}", (\n${entries}\n  ))`
    })
    .join(',\n')

  const baseEntries = Object.entries(base.vars)
    .map(([key, value]) => `  ("${key}", ${JSON.stringify(value)})`)
    .join(',\n')

  return [
    '// 由 @aichar/design-tokens 生成，请勿手改（后台 admin-web 只取色板，布局用 px）',
    `$theme-ids: (${themes.map((t) => `"${t.id}"`).join(', ')});`,
    `$themes: (\n${themeMap}\n);`,
    `$base: (\n${baseEntries}\n);`,
    '',
    '@mixin theme-vars($id) {',
    '  @each $key, $value in map-get($themes, $id) {',
    '    #{$key}: #{$value};',
    '  }',
    '}',
    '',
    '@mixin base-vars() {',
    '  @each $key, $value in $base {',
    '    #{$key}: #{$value};',
    '  }',
    '}',
    '',
  ].join('\n')
}

function buildUniTheme(themes: ThemeTokens[], base: BaseTokens): string {
  const payload: Record<string, Record<string, string>> = {}
  for (const theme of themes) {
    payload[theme.id] = { ...base.vars, ...theme.vars, ...deriveAliases(theme) }
  }
  return JSON.stringify(payload, null, 2) + '\n'
}

/** 7 种卡面模板：只吃 --card-main（由 card.color 注入）与 --rarity-*-bg，不出现任何字面色值 */
function buildCardStyles(): string {
  const styles: Array<[string, string]> = [
    ['silver', 'repeating-radial-gradient(circle at 50% 120%, var(--card-main) 0 1px, transparent 1px 14px)'],
    ['bronze', 'repeating-linear-gradient(45deg, var(--card-main) 0 1px, transparent 1px 10px)'],
    [
      'gold',
      'linear-gradient(135deg, var(--card-main) 0%, transparent 45%), linear-gradient(315deg, var(--card-main) 0%, transparent 40%)',
    ],
    ['sea', 'repeating-linear-gradient(0deg, var(--card-main) 0 1px, transparent 1px 16px)'],
    [
      'god',
      'repeating-conic-gradient(from 0deg at 50% 50%, var(--card-main) 0deg 1deg, transparent 1deg 22deg)',
    ],
    [
      'goddess',
      'radial-gradient(circle at 50% 30%, var(--card-main) 0%, transparent 55%), repeating-radial-gradient(circle at 50% 30%, var(--card-main) 0 1px, transparent 1px 26px)',
    ],
    [
      'hades',
      'repeating-linear-gradient(60deg, var(--card-main) 0 1px, transparent 1px 18px), repeating-linear-gradient(-60deg, var(--card-main) 0 1px, transparent 1px 18px)',
    ],
  ]

  const lines: string[] = []
  lines.push('/* 由 @aichar/design-tokens 生成：7 种卡面模板（card.style 决定纹样，card.color 通过 --card-main 注入） */')
  lines.push('/* D12：纹样必须与题材无关；单卡 DOM ≤ 20 节点；零请求 */')
  lines.push('')
  lines.push('.aichar-card {')
  lines.push('  position: relative;')
  lines.push('  overflow: hidden;')
  lines.push('  isolation: isolate;')
  lines.push('  border-radius: var(--radius-lg);')
  lines.push('}')
  lines.push('')
  lines.push('.aichar-card__pattern {')
  lines.push('  position: absolute;')
  lines.push('  inset: 0;')
  lines.push('  opacity: 0.22;')
  lines.push('  pointer-events: none;')
  lines.push('  z-index: 0;')
  lines.push('}')
  lines.push('')
  for (const [name, pattern] of styles) {
    lines.push(`.aichar-card--${name} { background-image: var(--rarity-3-bg); }`)
    lines.push(`.aichar-card--${name} .aichar-card__pattern { background-image: ${pattern}; }`)
    lines.push('')
  }
  lines.push('.aichar-card--r5 { background-image: var(--rarity-5-bg); box-shadow: var(--glow-5); }')
  lines.push('.aichar-card--r4 { background-image: var(--rarity-4-bg); box-shadow: var(--glow-4); }')
  lines.push('.aichar-card--r2 { background-image: var(--rarity-2-bg); }')
  lines.push('.aichar-card--r3 { background-image: var(--rarity-3-bg); }')
  lines.push('')
  return lines.join('\n')
}

function main(): void {
  const base = readJson<BaseTokens>(path.join(ROOT, 'tokens.base.json'))
  const themes = loadThemes()
  assert(themes.length === 7, `期望 7 套主题，实际 ${themes.length}`)
  const whitelist = Object.keys(themes[0].vars)
  const knownIds = themes.map((t) => t.id)
  validateBase(base)
  for (const theme of themes) validateTheme(theme, whitelist, knownIds)

  // ★ 对比度门禁（未过直接抛错 → pnpm gen:tokens 失败）
  const reports = evaluateAll(themes)
  const fails = reports.flatMap((r) => r.fails.map((f) => `${r.themeId}/${f.combo.key}=${f.ratio}`))
  fs.mkdirSync(DIST, { recursive: true })
  fs.writeFileSync(path.join(DIST, 'contrast-report.md'), renderReport(reports), 'utf8')
  assert(
    fails.length === 0,
    `对比度门禁未通过（阈值 ${GATE_MIN}）：\n  ${fails.join('\n  ')}`,
  )

  const css = buildCss(themes, base)
  fs.writeFileSync(path.join(DIST, 'tokens.css'), css, 'utf8')
  fs.writeFileSync(path.join(DIST, 'tokens.scss'), buildScss(themes, base), 'utf8')
  fs.writeFileSync(path.join(DIST, 'uni-theme.json'), buildUniTheme(themes, base), 'utf8')
  fs.writeFileSync(path.join(DIST, 'card-styles.css'), buildCardStyles(), 'utf8')

  const softCount = Object.keys(deriveAliases(themes[0])).length
  console.log(
    `✅ tokens: ${themes.length} 套主题 × ${whitelist.length} 色变量 + ${Object.keys(base.vars).length} 基础变量 + ${softCount} 派生别名`,
  )
  console.log(`   组合数 ${COMBOS.length} × ${themes.length} 全部 ≥ ${GATE_MIN}:1`)
  console.log(`   产物：dist/{tokens.css,tokens.scss,uni-theme.json,card-styles.css,contrast-report.md}`)
}

main()
