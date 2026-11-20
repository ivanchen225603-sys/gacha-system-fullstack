/**
 * aichar 一致性防线的两条自定义 ESLint 规则（02 §2.6）。
 *
 * 1. `no-conditional-compile` —— 业务代码出现 `#ifdef / #ifndef / #elif / #else / #endif`
 *    即报错。条件编译只允许出现在 `packages/platform/src/adapters/*`。
 * 2. `no-direct-card-art` —— 页面/业务代码直接使用 `CardPlaceholder`，或裸写
 *    `<image :src="card.xxx">`。卡面只能通过 `CardArt` 外壳引用（D12）。
 *
 * 实现说明：M0 版为「文本级」实现（正则扫描源码），原因：
 *   - 规则要同时覆盖 `.ts` 与 `.vue` 的 template，文本级实现不受 parser 差异影响；
 *   - 命中判定简单明确（不允许这些记号出现），不存在 AST 语义歧义。
 * 后续（M1）如需更精细的定位，再升级为 AST visitor 版本。
 */

const COMPILE_RE = /#(ifdef|ifndef|elif|endif)\b/g
const IMAGE_SRC_RE = /<image\b[^>]*?:src\s*=\s*["'][^"']*\b(card|imageUrl|thumbUrl|cardImage)\b/g
const PLACEHOLDER_RE = /\bCardPlaceholder\b/g
const PLACEHOLDER_IMPORT_RE = /(?:import|from)\s*[^;]*CardPlaceholder/g

/**
 * 把注释内容替换成等长空白（保持字符偏移不变），避免"注释里提到 #ifdef"被误判。
 * 只处理 // 、/* *\/ 与 <!-- --> 三种，够覆盖本仓库的写法。
 */
function stripComments(text) {
  const blank = (chunk) => chunk.replace(/[^\n]/g, ' ')
  return text
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, prefix) => prefix + blank(m.slice(prefix.length)))
}

function normalize(p) {
  return String(p || '').replace(/\\/g, '/')
}

function isAllowed(context, options) {
  const file = normalize(context.getFilename())
  const allow = Array.isArray(options.allow) ? options.allow : []
  return allow.some((fragment) => file.includes(normalize(fragment)))
}

const noConditionalCompile = {
  meta: {
    type: 'problem',
    docs: {
      description:
        '禁止在业务代码中使用 uni-app 条件编译指令；平台差异必须收敛到 packages/platform',
    },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      conditional:
        '禁止在业务代码中使用条件编译（{{token}}）。平台差异请走 packages/platform 的适配器（01 §1.4 / 02 §2.6）。',
    },
  },
  create(context) {
    const options = context.options[0] || {}
    if (isAllowed(context, options)) return {}
    return {
      Program(node) {
        const source = context.getSourceCode()
        const text = stripComments(source.getText())
        COMPILE_RE.lastIndex = 0
        let match = COMPILE_RE.exec(text)
        while (match) {
          const at = source.getLocFromIndex(match.index)
          context.report({
            node,
            loc: { start: at, end: at },
            messageId: 'conditional',
            data: { token: '#' + match[1] },
          })
          match = COMPILE_RE.exec(text)
        }
      },
    }
  },
}

const noDirectCardArt = {
  meta: {
    type: 'problem',
    docs: {
      description: '卡面只能通过 CardArt 外壳渲染，页面不得直接使用 CardPlaceholder 或裸 image',
    },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      placeholder:
        '页面/业务代码不得直接引用 CardPlaceholder，请使用 ui/business/CardArt.vue（D12 / 01 §1.6.1）。',
      image:
        '不得裸写 <image :src="card…">，卡面必须通过 CardArt 渲染（美术到位后无需改页面）。',
    },
  },
  create(context) {
    const options = context.options[0] || {}
    if (isAllowed(context, options)) return {}
    return {
      Program(node) {
        const source = context.getSourceCode()
        const text = stripComments(source.getText())
        const reportAt = (index, messageId) => {
          const at = source.getLocFromIndex(index)
          context.report({ node, loc: { start: at, end: at }, messageId })
        }
        PLACEHOLDER_IMPORT_RE.lastIndex = 0
        let imp = PLACEHOLDER_IMPORT_RE.exec(text)
        while (imp) {
          reportAt(imp.index, 'placeholder')
          imp = PLACEHOLDER_IMPORT_RE.exec(text)
        }
        IMAGE_SRC_RE.lastIndex = 0
        let img = IMAGE_SRC_RE.exec(text)
        while (img) {
          reportAt(img.index, 'image')
          img = IMAGE_SRC_RE.exec(text)
        }
      },
    }
  },
}

module.exports = {
  meta: { name: 'eslint-plugin-aichar', version: '0.1.0' },
  rules: {
    'no-conditional-compile': noConditionalCompile,
    'no-direct-card-art': noDirectCardArt,
  },
}
