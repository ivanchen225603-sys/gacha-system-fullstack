# CI 与演示验收

## 隔离边界

- 工作流：`.github/workflows/portfolio-ci.yml`，触发 PR、main / `cloud/admin-config-closure-20261114` push、手动 workflow_dispatch。
- Node 版本来自 `.nvmrc`，pnpm 11.25.0，`--frozen-lockfile`，不放宽依赖安全规则。
- PG 17.6 / Redis 7.4.5 服务容器只服务单个 runner；无生产 secret，无部署步骤，无写仓库权限，checkout 不保留 Git 凭证。
- `gacha_test` 专门用于重建 schema 的集成测试，`gacha_demo` 用于浏览器展示。固定端口 55432 / 56379 与本机 Compose 保持一致。Redis 测试 db15、应用 db0。
- API、H5、后台统一启动于回环地址 3000 / 5173 / 5174，两个前端均使用真实 API。JWT 密钥每次随机生成，模拟登录只用于开发演示。

## 运行方式

本地首次安装依赖后：

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
node tools/demo.mjs test
node tools/demo.mjs e2e
```

两条命令顺序执行；先关闭其他演示进程。测试退出后保留数据库容器和演示数据。`node tools/demo.mjs stop` 只停止容器，不删除 volume。

GitHub：打开 Actions → Portfolio CI → Run workflow，选择要验收的分支。首次推送 workflow 前，该入口不会出现。查看对应提交的各步结果；失败时下载 `browser-results-*`，保留 7 天。不要把旧提交的成功状态当成新提交通过。

`e2e-services` 是 CI 专用同等入口：不创建容器，要求调用者事先准备同端口、同账号的**独立临时** PG/Redis 和两个数据库。需要使用已有隔离服务时，可显式提供 `DATABASE_URL` / `REDIS_URL` 并设置 `DEMO_ALLOW_RESET=1`。启动器仅接受回环主机、`gacha_demo` 或 `gacha_demo_test` 库名，拒绝连接查询参数；仍须自行确认这是独立测试数据，绝不能复用业务库。两套浏览器用例依次运行，失败立即退出，已启动的进程会被清理。

## 演示检查单

1. 用户端用标注的模拟验证码登录，选择卡池，单抽/十连，检查余额、保底与历史。
2. 后台使用页面明确标注的模拟管理员入口，查看卡池及流水。
3. 新建测试草稿，校验不合法的概率/配置不会被发布；发布有效配置后从用户端验证实际生效。
4. 模拟页面显示参数与统计口径，不将样本频率称为数学保证；模拟不扣真实演示余额。
5. 展示截图或录屏时明确这是开发演示，不包含生产账号、密钥或用户资料。

以上为验收目标，不是通过声明。具体页面、命令和通过数量由本轮实际测试记录补全。历史 135 个后端、84 个用户端测试见上一轮云端核验文档；新增后台功能必须重新跑本轮套件。

后台 Vue 单文件组件使用独立命令 `pnpm --filter @aichar/admin-web typecheck`，不可用根 `pnpm typecheck` 或 Vite 构建成功替代其通过结论。CI 两个类型检查均执行。

## 验证状态

- 工作流、启动器：本轮新增；已进行本地语法/结构检查。
- GitHub Actions：尚未在远端触发，本文件不宣称 CI 已通过。
- Docker Compose 完整启动：当前云环境没有 Docker，待有 Docker 的 runner / 本机验证。
- 本轮应用测试与演示素材：由本轮最终验收记录提供，不预填数量。

## 录制演示素材

两套浏览器测试通过后，可在服务关闭前自动录制只读演示：

```bash
# Bash / macOS / Linux
DEMO_RECORD=1 node tools/demo.mjs e2e
```

PowerShell：

```powershell
$env:DEMO_RECORD = '1'
node tools/demo.mjs e2e
Remove-Item Env:DEMO_RECORD
```

CI 已为 E2E 步骤设置 `DEMO_RECORD=1`。录制脚本预先建立模拟管理员会话，不展示登录凭据，不重置数据库，不发布配置。若已有本地演示服务，可单独执行 `node tools/record-admin-demo.mjs`；默认后台 5174 / API 3000，可用 `E2E_ADMIN_BASE` / `E2E_API_BASE` / `E2E_CHROMIUM_PATH` 指定隔离演示环境或本机 Chromium。

预期输出目录 `test-results/admin-demo/`：
- `admin-pools-desktop.png`
- `admin-simulate-desktop.png`
- `admin-draws-desktop.png`
- `admin-audit-desktop.png`
- `admin-pools-mobile.png`
- `admin-demo.webm`

CI 的 `browser-results-*` artifact 包含该目录。上面是脚本预期产物与操作方式，不是已成功录制的声明；本轮实际录制和检查结果以最终验收记录为准。
