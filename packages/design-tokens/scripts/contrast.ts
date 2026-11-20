/**
 * WCAG 2.1 对比度门禁（01 §1.6.3 / 02 §4.4）。
 *
 * 用法：
 *   pnpm --filter @aichar/design-tokens test   # 只跑门禁（CI）
 *   pnpm gen:tokens                            # 构建时会调用同一套断言，未过门禁直接失败
 *
 * 口径：
 *   - 正文级（--text-1/--text-2/--accent/按钮文字）: ≥ 4.5
 *   - 辅助文字（--text-3）: 门禁要求 ≥ 4.5（本项目收紧，原型浅色主题曾只有 3.22）
 *   - 稀有度三档 × 渐变亮/暗停点：两侧停点都要 ≥ 4.5
 *   - < 5.5 的项写入报告，供设计复盘（不阻断构建）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

export const GATE_MIN = 4.5
export const REVIEW_MIN = 5.5

export type Rgb = { r: number; g: number; b: number; a: number }

export interface ThemeTokens {
  id: string
  name: string
  vars: Record<string, string>
}

export interface Combo {
  key: string
  label: string
  fgToken: string
  bgToken: string
  /** 背景是渐变/半透明时需要指定采样点 */
  sample?: 'light' | 'dark' | 'auto'
  /** 结论文案的来源章节 */
  note?: string
}

/** 21 组固定组合（01 §1.6.3 的 12 组正文级 + 稀有度 3 档 × 2 停点 + 按钮 4 组） */
export const COMBOS: Combo[] = [
  { key: 'text1-bg0', label: '正文 / 页面底', fgToken: '--text-1', bgToken: '--bg-0' },
  { key: 'text1-bgcard', label: '正文 / 卡片', fgToken: '--text-1', bgToken: '--bg-card' },
  { key: 'text1-bg2', label: '正文 / 次级底', fgToken: '--text-1', bgToken: '--bg-2' },
  { key: 'text2-bg0', label: '次要文字 / 页面底', fgToken: '--text-2', bgToken: '--bg-0' },
  { key: 'text2-bgcard', label: '次要文字 / 卡片', fgToken: '--text-2', bgToken: '--bg-card' },
  { key: 'text3-bg0', label: '辅助文字 / 页面底', fgToken: '--text-3', bgToken: '--bg-0' },
  { key: 'accent-bg0', label: '主色文字 / 页面底', fgToken: '--accent', bgToken: '--bg-0' },
  { key: 'accent2-bg0', label: '链接色 / 页面底', fgToken: '--accent-2', bgToken: '--bg-0' },
  { key: 'accent3-bg0', label: '强调色 / 页面底', fgToken: '--accent-3', bgToken: '--bg-0' },
  { key: 'danger-bg0', label: '危险色 / 页面底', fgToken: '--danger', bgToken: '--bg-0' },
  { key: 'success-bg0', label: '成功色 / 页面底', fgToken: '--success', bgToken: '--bg-0' },
  { key: 'warning-bg0', label: '警示色 / 页面底', fgToken: '--warning', bgToken: '--bg-0' },
  { key: 'info-bg0', label: '信息色 / 页面底', fgToken: '--info', bgToken: '--bg-0' },
  { key: 'inv-accent', label: '按钮文字 / 主色实底', fgToken: '--text-inv', bgToken: '--accent' },
  {
    key: 'inv-gradbtn-light',
    label: '按钮文字 / 主按钮渐变（亮停）',
    fgToken: '--text-inv',
    bgToken: '--grad-btn',
    sample: 'light',
  },
  {
    key: 'inv-gradbtn-dark',
    label: '按钮文字 / 主按钮渐变（暗停）',
    fgToken: '--text-inv',
    bgToken: '--grad-btn',
    sample: 'dark',
  },
  {
    key: 'inv-gradbtn2-light',
    label: '按钮文字 / 次按钮渐变（亮停）',
    fgToken: '--text-inv',
    bgToken: '--grad-btn-2',
    sample: 'light',
  },
  {
    key: 'inv-gradbtn2-dark',
    label: '按钮文字 / 次按钮渐变（暗停）',
    fgToken: '--text-inv',
    bgToken: '--grad-btn-2',
    sample: 'dark',
  },
  {
    key: 'rarity3',
    label: 'R 星级文字 / 星底（最差停点）',
    fgToken: '--rarity-3',
    bgToken: '--rarity-3-bg',
    sample: 'auto',
  },
  {
    key: 'rarity4',
    label: 'SR 星级文字 / 星底（最差停点）',
    fgToken: '--rarity-4',
    bgToken: '--rarity-4-bg',
    sample: 'auto',
  },
  {
    key: 'rarity5',
    label: 'SSR 星级文字 / 星底（最差停点）',
    fgToken: '--rarity-5',
    bgToken: '--rarity-5-bg',
    sample: 'auto',
  },
]

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const RGBA_RE = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/

export function parseColor(value: string): Rgb | null {
  const trimmed = value.trim()
  if (HEX_RE.test(trimmed)) {
    const hex = trimmed.slice(1)
    const expand = hex.length <= 4 ? hex.split('').map((c) => c + c).join('') : hex
    const r = parseInt(expand.slice(0, 2), 16)
    const g = parseInt(expand.slice(2, 4), 16)
    const b = parseInt(expand.slice(4, 6), 16)
    const a = expand.length === 8 ? parseInt(expand.slice(6, 8), 16) / 255 : 1
    return { r, g, b, a }
  }
  const m = RGBA_RE.exec(trimmed)
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    }
  }
  return null
}

/** 从任意值里抽出所有可计算的颜色（渐变 = 多个停点） */
export function extractColors(value: string): Rgb[] {
  const direct = parseColor(value)
  if (direct) return [direct]
  const found: Rgb[] = []
  const re = /(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/g
  let m = re.exec(value)
  while (m) {
    const parsed = parseColor(m[1])
    if (parsed) found.push(parsed)
    m = re.exec(value)
  }
  return found
}

/** 半透明前景/背景先合成到不透明底（WCAG 要求不透明比较） */
export function flatten(fg: Rgb, bg: Rgb): Rgb {
  if (fg.a >= 1) return fg
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  }
}

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

export function relativeLuminance(color: Rgb): number {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const light = Math.max(la, lb)
  const dark = Math.min(la, lb)
  return (light + 0.05) / (dark + 0.05)
}

export interface ComboResult {
  combo: Combo
  ratio: number
  pass: boolean
  review: boolean
}

export interface ThemeResult {
  themeId: string
  themeName: string
  results: ComboResult[]
  fails: ComboResult[]
}

/**
 * 计算单套主题的 21 组对比度。
 * 背景是半透明时，先合成到「页面底 --bg-0」再比较——这是用户真实看到的效果。
 */
export function evaluateTheme(theme: ThemeTokens): ThemeResult {
  const pageBase = parseColor(theme.vars['--bg-0'] ?? '#000000') ?? { r: 0, g: 0, b: 0, a: 1 }
  const results: ComboResult[] = COMBOS.map((combo) => {
    const fgRaw = theme.vars[combo.fgToken]
    const bgRaw = theme.vars[combo.bgToken]
    if (!fgRaw || !bgRaw) {
      return { combo, ratio: 0, pass: false, review: true }
    }
    const fgColors = extractColors(fgRaw)
    const bgColors = extractColors(bgRaw)
    if (!fgColors.length || !bgColors.length) {
      return { combo, ratio: 0, pass: false, review: true }
    }
    const fg = fgColors[0]

    let candidates = bgColors
    if (combo.sample === 'light' || combo.sample === 'dark') {
      // 渐变取最亮/最暗停点（对文字最不利的两端各测一次）
      const sorted = [...bgColors].sort((a, b) => relativeLuminance(b) - relativeLuminance(a))
      candidates = [combo.sample === 'light' ? sorted[0] : sorted[sorted.length - 1]]
    }

    const ratios = candidates.map((bg) => {
      const flatBg = flatten(bg, pageBase)
      const flatFg = flatten(fg, flatBg)
      return contrastRatio(flatFg, flatBg)
    })
    // 多停点时取最差（最严格）
    const ratio = Math.min(...ratios)
    return {
      combo,
      ratio: Math.round(ratio * 100) / 100,
      pass: ratio >= GATE_MIN,
      review: ratio < REVIEW_MIN,
    }
  })

  return {
    themeId: theme.id,
    themeName: theme.name,
    results,
    fails: results.filter((r) => !r.pass),
  }
}

export function loadThemes(): ThemeTokens[] {
  const dir = path.join(ROOT, 'themes')
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
  return files.map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ThemeTokens)
}

export function evaluateAll(themes: ThemeTokens[] = loadThemes()): ThemeResult[] {
  return themes.map(evaluateTheme)
}

export function renderReport(reports: ThemeResult[]): string {
  const lines: string[] = []
  lines.push('# 主题对比度实测报告（WCAG 2.1）')
  lines.push('')
  lines.push(`- 门禁阈值：正文级与按钮/稀有度组合 **≥ ${GATE_MIN}:1**；< ${REVIEW_MIN}:1 标记「留意」供设计复盘`)
  lines.push(`- 组合数：${COMBOS.length} 组 × ${reports.length} 套主题`)
  lines.push('- 生成方式：`pnpm gen:tokens`（构建期同断言，未过门禁直接失败）')
  lines.push('')
  const summary = reports.map((r) => `${r.themeId}: ${r.fails.length === 0 ? 'PASS' : `FAIL(${r.fails.length})`}`)
  lines.push(`**结论**：${summary.join(' · ')}`)
  lines.push('')
  for (const report of reports) {
    lines.push(`## ${report.themeId} · ${report.themeName}`)
    lines.push('')
    lines.push('| # | 组合 | 令牌 | 实测 | 结论 |')
    lines.push('|---|---|---|---|---|')
    report.results.forEach((r, i) => {
      const verdict = !r.pass ? '❌ FAIL' : r.review ? '⚠️ 留意' : '✅ AA'
      lines.push(
        `| ${i + 1} | ${r.combo.label} | \`${r.combo.fgToken}\` / \`${r.combo.bgToken}\` | ${r.ratio.toFixed(2)}:1 | ${verdict} |`,
      )
    })
    lines.push('')
  }
  return lines.join('\n') + '\n'
}

function main(): void {
  const reports = evaluateAll()
  const outFile = path.join(ROOT, 'dist', 'contrast-report.md')
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, renderReport(reports), 'utf8')

  let failed = 0
  for (const report of reports) {
    const badge = report.fails.length ? '❌' : '✅'
    console.log(
      `${badge} ${report.themeId.padEnd(10)} ${report.themeName}  组数=${report.results.length}  最低=${Math.min(
        ...report.results.map((r) => r.ratio),
      ).toFixed(2)}`,
    )
    for (const fail of report.fails) {
      failed += 1
      console.log(
        `     ✗ ${fail.combo.label}  ${fail.combo.fgToken}/${fail.combo.bgToken} = ${fail.ratio.toFixed(2)} (< ${GATE_MIN})`,
      )
    }
  }
  console.log(`\n报告：${path.relative(process.cwd(), outFile)}`)
  if (failed > 0) {
    console.error(`\n对比度门禁未通过：${failed} 项 < ${GATE_MIN}:1`)
    process.exitCode = 1
    return
  }
  console.log(`\n对比度门禁通过：${reports.length} 套主题 × ${COMBOS.length} 组全部 ≥ ${GATE_MIN}:1`)
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))

if (invokedDirectly) main()
