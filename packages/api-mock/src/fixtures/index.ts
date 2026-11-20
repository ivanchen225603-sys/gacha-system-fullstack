/**
 * fixtures 已迁出到 `@aichar/game-config`（服务端与 mock 共用同一份配置）。
 *
 * 这里保留一层薄转出，是为了让 `api-mock` 内部既有的 `from '../fixtures/index.js'`
 * 引用不必全部改写；**不要再往本文件加数据或类型**，改配置请改 `packages/game-config`。
 */
export * from '@aichar/game-config'
