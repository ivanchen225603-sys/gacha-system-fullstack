# 参考实现：MySQL / Redis Lua / Kafka 路线（**不参与构建，不是现网链路**）

这四个文件是架构方案 v1.x 里"生产形态"路线的产物，**保留作为设计讨论材料**。
当前仓库实际落地的是 **PostgreSQL + 事务 + advisory lock + outbox**，与这里完全不同路线，
但语义等价（见根 `README.md` 的「明确不做与后续边界」）。

| 文件 | 原方案角色 | 现状 |
|---|---|---|
| `schema.mysql.sql` | MySQL 8.0 20 张逻辑表 + 分片标注 | 未使用。现网表结构是 [`apps/api-server/deploy/schema.pg.sql`](../../../apps/api-server/deploy/schema.pg.sql) |
| `draw_execute.lua` | Redis 原子抽卡脚本（`{u:<userId>}` hash tag 保同 slot） | 未使用。现网走 PG 事务 + `pg_advisory_xact_lock` |
| `kafka-consumer.ts` | Kafka 至少一次投递 + 幂等落库 + 重试/DLT | 未使用。现网只有 outbox 表，**没有投递进程** |
| `tsconfig.json` | 上述 TS 文件的独立类型检查配置 | 已从 `apps/api-server` 的构建里摘除 |

## 为什么放在 `docs/` 而不是 `apps/api-server/deploy/`

它们曾被放在 `deploy/` 目录里，和**真正在用的** `schema.pg.sql` 并列，
结果很容易被误读成"这个项目的线上链路是 MySQL + Kafka"。
移到 `docs/reference/` 后语义明确：**这是参考设计，不是可运行的代码**。

对应的 npm script（`typecheck:deploy`）已移除，所以这里的 `.ts` **不再参与类型检查与构建**，
改动它不会影响任何测试。

> **`kafkajs` / `mysql2` 这两个 devDependency 仍留在 `apps/api-server/package.json` 里。**
> 它们只服务本文这三个参考文件。移除它们会改动 `pnpm-lock.yaml`，
> 而本仓库的锁文件此前已因供应链最短发布期策略重解过一次，
> 为了不让"清理"变成"锁文件波动"，这里选择保留依赖、用文档说明边界。
