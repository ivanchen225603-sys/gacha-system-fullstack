/**
 * `@aichar/api-mock` 出口。
 * 使用方式（只有一行差异，02 §5.3）：
 *   platform/adapters/request.ts → if (USE_MOCK) installMock(httpClient)
 */
export { installMock, uninstallMock, bootstrapMock, resetMock, dispatch, currentStore, routeCount } from './server.js'
export type { BootstrapMockOptions, MockStore } from './server.js'
export { ROUTES, matchRoute } from './router.js'
export type { RouteEntry } from './router.js'
export { SCENARIOS, getScenario, setScenario, parseScenario } from './scenario.js'
export type { ForceScenario } from './scenario.js'
export * from './fixtures/index.js'
