/**
 * 一次性转换脚本：prototype/css/themes.css → packages/design-tokens/themes/*.json
 *
 * 规则（02 §4.1）：
 *  1. 一个 `[data-theme="x"]` 块 → 一个 themes/x.json
 *  2. 只搬颜色类变量；尺寸/字阶等与主题无关的内容归 tokens.base.json
 *  3. `linear-gradient` / `radial-gradient` 原样保留为整段字符串，不拆起止色
 *  4. `--theme-id` / `--theme-name` 转为 JSON 的 id / name 字段，不输出为 CSS 变量
 *  5. `fresh` 使用 01 §1.6.3（= 02 §4.4）的修订值，不抄原型
 *
 * 产物是**一次性生成后入库**的源文件；之后以 themes/*.json 为唯一真源。
 * 用法：node tools/gen-themes.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'prototype/css/themes.css')
const OUT_DIR = path.join(ROOT, 'packages/design-tokens/themes')
const SCHEMA_OUT = path.join(ROOT, 'packages/design-tokens/schema/theme.schema.json')

/** fresh 主题的修订值（01 §1.6.3 / 02 §4.4），只列被修订的 14 个变量 */
const FRESH_OVERRIDES = {
  '--accent': '#0f7d79',
  '--grad-btn': 'linear-gradient(180deg, #14827d, #0b6a66)',
  '--grad-btn-2': 'linear-gradient(180deg, #2470cc, #1a4f9e)',
  '--warning': '#8f6a12',
  '--rarity-3': '#1f5f9e',
  '--rarity-4': '#6a2fb0',
  '--rarity-5': '#7d5a0c',
  '--success': '#127a52',
  '--danger': '#b53232',
  '--accent-2': '#1f68c9',
  '--info': '#1f68c9',
  '--accent-3': '#a8551a',
  '--text-3': '#5c6f78',
  '--focus': '#0f7d79',
}

/** 主题展示顺序（goldcloth 为默认主题） */
const ORDER = ['goldcloth', 'star', 'sakura', 'cyber', 'ink', 'fresh', 'ocean']

const css = fs.readFileSync(SRC, 'utf8')
const blockRe = /\[data-theme="([a-z0-9-]+)"\]\s*\{([\s\S]*?)\n\}/g
const themes = new Map()

let m = blockRe.exec(css)
while (m) {
  const id = m[1]
  const body = m[2]
  /** @type {Record<string, string>} */
  const vars = {}
  let name = id
  const declRe = /(--[a-z0-9-]+)\s*:\s*([\s\S]*?);/g
  let d = declRe.exec(body)
  while (d) {
    const key = d[1]
    const value = d[2].replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
    if (key === '--theme-id') {
      // 语义化字段，不作为 CSS 变量输出
    } else if (key === '--theme-name') {
      name = value
    } else {
      vars[key] = value
    }
    d = declRe.exec(body)
  }
  themes.set(id, { id, name, vars })
  m = blockRe.exec(css)
}

if (themes.size !== 7) {
  throw new Error(`期望解析到 7 套主题，实际 ${themes.size}：${[...themes.keys()].join(',')}`)
}

// fresh 修订值覆盖
const fresh = themes.get('fresh')
for (const [key, value] of Object.entries(FRESH_OVERRIDES)) {
  if (!(key in fresh.vars)) throw new Error(`fresh 主题缺少变量 ${key}`)
  fresh.vars[key] = value
}

// 变量名一致性校验：7 套主题必须变量集合完全一致
const goldKeys = Object.keys(themes.get('goldcloth').vars)
for (const [id, theme] of themes) {
  const keys = Object.keys(theme.vars)
  const missing = goldKeys.filter((k) => !keys.includes(k))
  const extra = keys.filter((k) => !goldKeys.includes(k))
  if (missing.length || extra.length) {
    throw new Error(`${id} 变量集不一致：缺 ${missing.join(',')} / 多 ${extra.join(',')}`)
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true })
for (const id of ORDER) {
  const theme = themes.get(id)
  if (!theme) throw new Error(`缺少主题 ${id}`)
  const ordered = { id: theme.id, name: theme.name, vars: theme.vars }
  fs.writeFileSync(path.join(OUT_DIR, `${id}.json`), JSON.stringify(ordered, null, 2) + '\n', 'utf8')
}

// 变量名白名单（theme.schema.json）
const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'AICar theme token file',
  description:
    '主题令牌文件契约：变量名白名单 + 全部必填 + 颜色格式校验。缺一个变量或写错名字，构建直接失败（01 §1.6.1 硬约束 1）。',
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'vars'],
  properties: {
    id: { type: 'string', enum: [...ORDER] },
    name: { type: 'string', minLength: 1 },
    vars: {
      type: 'object',
      additionalProperties: false,
      required: goldKeys,
      properties: Object.fromEntries(
        goldKeys.map((key) => [
          key,
          {
            type: 'string',
            minLength: 1,
            pattern:
              '^(#[0-9a-fA-F]{3,8}|rgba?\\([^)]*\\)|linear-gradient\\([^)]*\\)[\\s\\S]*|radial-gradient\\([^)]*\\)[\\s\\S]*|var\\([^)]*\\))$',
          },
        ]),
      ),
    },
  },
}
fs.mkdirSync(path.dirname(SCHEMA_OUT), { recursive: true })
fs.writeFileSync(SCHEMA_OUT, JSON.stringify(schema, null, 2) + '\n', 'utf8')

console.log(`✅ 生成 7 套主题 JSON（变量 ${goldKeys.length} 个）→ ${path.relative(ROOT, OUT_DIR)}`)
console.log('   fresh 已使用 01 §1.6.3 修订值：', Object.keys(FRESH_OVERRIDES).length, '个变量')
