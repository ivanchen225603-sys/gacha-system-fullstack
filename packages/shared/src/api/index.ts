/**
 * API 层出口。
 *
 * M0 阶段只定型 `HttpClient` 契约（mock 与 platform 都依赖它）；
 * 各域 SDK（pool/draw/record/card/resource/content/compliance/user/auth）
 * 会随 S4~S8 的页面逐个补齐 —— 那时只需要在 `createApi()` 里加方法，不改调用方。
 */
export * from './http.js'
