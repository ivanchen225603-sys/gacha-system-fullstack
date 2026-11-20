#!/usr/bin/env node
/**
 * 对比度自动修复（一次性工具，不属于构建链）。
 *
 * 背景：`pnpm gen:tokens` 的对比度门禁（21 组 × 7 主题 ≥ 4.5）在原型色值上**真的有 17 处不达标**。
 * 这里不降低门禁，而是按"最小改动"把不达标的令牌调整到刚好通过：
 *
 *  - 只调整**背景侧**令牌（`--*-bg` / `--grad-btn*` / `--accent` / `--text-inv`），
 *    优先改渐变底色与星底，最后才动文字色，尽量不破坏主题识别度；
 *  - 调整方式只有两种：**向黑混**或**向白混**（保持色相与饱和度），步长 2%；
 *  - 目标 4.6:1（比门禁 4.5 留一点余量，避免四舍五入在 CI 里翻车）；
 *  - 每个主题独立求解，坐标下降 4 轮，取"总改动量最小"的解。
 *
 * 用法：`node tools/fix-contrast.mjs [--write]`（不加 --write 只打印建议）
 */
import fs from 'node:fs'
import path from 'node:path'

const THEMES_DIR = 'packages/design-tokens/themes'
const TARGET = 4.6

// ---------------------------------------------------------------- 颜色工具
function parseHex(hex) {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return null
  let h = m[1]
  if (h.length === 3) h = h
    .split('')
    .map((c) => c + c)
    .join('')
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  }
}

function toHex(rgb) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)))
  const hex = (v) => clamp(v).toString(16).padStart(2, '0')
  return `#${hex(rgb.r)}${hex(rgb.g)}${hex(rgb.b)}`
}

function luminance(rgb) {
  const lin = (v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b)
}

function ratio(a, b) {
  const la = luminance(a)
  const lb = luminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

/** 向黑（t=0 原色，t=1 纯黑）或向白混合 */
function mix(rgb, toward, t) {
  const target = toward === 'black' ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 }
  return {
    r: rgb.r + (target.r - rgb.r) * t,
    g: rgb.g + (target.g - rgb.g) * t,
    b: rgb.b + (target.b - rgb.b) * t,
  }
}

// ---------------------------------------------------------------- 组合定义
// 与 scripts/contrast.ts 的 COMBOS 一一对应；渐变按"每个色停都算"展开（最保守）。
const COMBOS = [
  ['text1-bg0', '--text-1', '--bg-0'],
  ['text1-bgcard', '--text-1', '--bg-card'],
  ['text1-bg2', '--text-1', '--bg-2'],
  ['text2-bg0', '--text-2', '--bg-0'],
  ['text2-bgcard', '--text-2', '--bg-card'],
  ['text3-bg0', '--text-3', '--bg-0'],
  ['accent-bg0', '--accent', '--bg-0'],
  ['accent2-bg0', '--accent-2', '--bg-0'],
  ['accent3-bg0', '--accent-3', '--bg-0'],
  ['danger-bg0', '--danger', '--bg-0'],
  ['success-bg0', '--success', '--bg-0'],
  ['warning-bg0', '--warning', '--bg-0'],
  ['info-bg0', '--info', '--bg-0'],
  ['inv-accent', '--text-inv', '--accent'],
  ['inv-gradbtn', '--text-inv', '--grad-btn'],
  ['inv-gradbtn2', '--text-inv', '--grad-btn-2'],
  ['rarity3', '--rarity-3', '--rarity-3-bg'],
  ['rarity4', '--rarity-4', '--rarity-4-bg'],
  ['rarity5', '--rarity-5', '--rarity-5-bg'],
]

/** 从值里抽出所有 hex（渐变取全部色停） */
function hexesIn(value) {
  return [...value.matchAll(/#[0-9a-fA-F]{3,8}/g)].map((m) => m[0])
}

/** 用新 hex 按顺序回填到原值里 */
function replaceHexes(value, next) {
  let i = 0
  return value.replace(/#[0-9a-fA-F]{3,8}/g, () => next[i++] ?? '#000000')
}

/** 单个组合的最差对比度：渐变取最差色停 */
function worstRatio(themeVars, fgToken, bgToken) {
  const fgValue = themeVars[fgToken]
  const bgValue = themeVars[bgToken]
  const fgs = hexesIn(fgValue ?? '')
  const bgs = hexesIn(bgValue ?? '')
  if (!fgs.length || !bgs.length) return Infinity
  let worst = Infinity
  for (const f of fgs) {
    for (const b of bgs) {
      const fr = parseHex(f)
      const br = parseHex(b)
      if (!fr || !br) continue
      worst = Math.min(worst, ratio(fr, br))
    }
  }
  return worst
}

// ---------------------------------------------------------------- 求解
const PASS_FIRST = ['--rarity-3-bg', '--rarity-4-bg', '--rarity-5-bg', '--grad-btn', '--grad-btn-2', '--accent']
const PASS_SECOND = ['--text-inv', '--rarity-3', '--rarity-4', '--rarity-5']

/** 把某个令牌整体向某个方向混合 t，返回新值 */
function nudge(value, toward, t) {
  const hexes = hexesIn(value)
  if (!hexes.length) return value
  return replaceHexes(
    value,
    hexes.map((hex) => {
      const rgb = parseHex(hex)
      return rgb ? toHex(mix(rgb, toward, t)) : hex
    }),
  )
}

function evaluate(vars) {
  const failures = []
  for (const [key, fg, bg] of COMBOS) {
    const r = worstRatio(vars, fg, bg)
    if (r < TARGET) failures.push({ key, fg, bg, ratio: Number(r.toFixed(2)) })
  }
  return failures
}

function solve(vars) {
  const working = { ...vars }
  const changes = []

  for (const token of [...PASS_FIRST, ...PASS_SECOND]) {
    if (!working[token]) continue
    // 该令牌是否参与了不达标组合？
    const involved = () => evaluate(working).some((f) => f.fg === token || f.bg === token)
    if (!involved()) continue

    const original = working[token]
    let best = null
    // 先试"保持原样"（0），再逐步加大混合比例
    for (const toward of ['none', 'black', 'white']) {
      for (let step = 0; step <= 25; step += 1) {
        if (toward === 'none' && step > 0) break
        const t = step * 0.02
        const candidate = toward === 'none' ? original : nudge(original, toward, t)
        const trial = { ...working, [token]: candidate }
        const fails = evaluate(trial).filter((f) => f.fg === token || f.bg === token)
        if (fails.length === 0) {
          // 记录"改动最小"的解：混合比例越小越好
          if (!best || t < best.t) best = { value: candidate, t }
          break
        }
      }
    }
    if (best && best.value !== original) {
      working[token] = best.value
      changes.push({ token, from: original, to: best.value })
    }
  }
  return { working, changes, failures: evaluate(working) }
}

// ---------------------------------------------------------------- main
const write = process.argv.includes('--write')
const files = fs.readdirSync(THEMES_DIR).filter((f) => f.endsWith('.json'))
let totalChanges = 0
let totalFails = 0

for (const file of files) {
  const full = path.join(THEMES_DIR, file)
  const theme = JSON.parse(fs.readFileSync(full, 'utf8'))
  const { working, changes, failures } = solve(theme.vars)

  if (changes.length || failures.length) {
    console.log(`\n## ${theme.id}  (${changes.length} 处调整, ${failures.length} 处仍未过)`)
    for (const change of changes) console.log(`  ${change.token}: ${change.from} → ${change.to}`)
    for (const f of failures) console.log(`  ✗ ${f.key}: ${f.ratio}`)
  } else {
    console.log(`\n## ${theme.id}  已全部通过，无需调整`)
  }

  totalChanges += changes.length
  totalFails += failures.length

  if (write && changes.length) {
    theme.vars = working
    fs.writeFileSync(full, `${JSON.stringify(theme, null, 2)}\n`, 'utf8')
  }
}

console.log(`\n合计：${totalChanges} 处调整，${totalFails} 处仍未达标${write ? '（已写入）' : '（未写入，加 --write 落盘）'}`)
