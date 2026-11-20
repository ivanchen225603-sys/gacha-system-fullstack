-- =============================================================================
-- AICar 抽卡系统 · PostgreSQL 表结构（STORE_DRIVER=pg 实际使用的版本）
--
-- 与 docs/reference/legacy-mysql-lua/schema.mysql.sql（MySQL 8 参考设计）的关系：
--   - 表名/业务含义对齐；分库分表在 PG 版先不做（单库），分片键仍是 user_id，
--     所有用户态表都有 user_id 列 + 索引，后续按 user_id 做 Citus/分库可直接迁移；
--   - 每张表都有 `data JSONB`：存实体的完整快照（服务端按它无损还原领域对象），
--     其余列是**投影列**（余额、保底计数、稀有度…），用于 SQL 查询/对账/报表/索引；
--     两者在同一条 INSERT/UPDATE 里写入，不会不一致；
--   - 时间戳统一 BIGINT 毫秒（与领域层 nowTs() 同口径）。
--
-- 幂等可重复执行（CREATE ... IF NOT EXISTS），由 `pnpm --filter @aichar/api-server db:migrate` 应用。
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migration (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 用户与会话
CREATE TABLE IF NOT EXISTS app_user (
  k           TEXT PRIMARY KEY,           -- = user_id
  user_id     TEXT NOT NULL,
  uid         TEXT,
  phone       TEXT,
  banned      BOOLEAN,
  created_at  BIGINT,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_app_user_phone ON app_user (phone);
CREATE INDEX IF NOT EXISTS idx_app_user_user ON app_user (user_id);

CREATE TABLE IF NOT EXISTS user_session (
  k           TEXT PRIMARY KEY,           -- = jti
  user_id     TEXT NOT NULL,
  expires_at  BIGINT,
  revoked     BOOLEAN,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_session_user ON user_session (user_id);

CREATE TABLE IF NOT EXISTS user_settings (
  k           TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_settings_user ON user_settings (user_id);

-- ---------------------------------------------------------------- 资产
CREATE TABLE IF NOT EXISTS user_wallet (
  k           TEXT PRIMARY KEY,           -- = user_id
  user_id     TEXT NOT NULL,
  diamond     BIGINT,
  ticket      BIGINT,
  dust        BIGINT,
  free_today  INTEGER,
  free_date   TEXT,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ck_wallet_non_negative CHECK (diamond >= 0 AND ticket >= 0 AND dust >= 0)
);
CREATE INDEX IF NOT EXISTS idx_user_wallet_user ON user_wallet (user_id);

CREATE TABLE IF NOT EXISTS user_currency_log (
  ledger_id      TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL,
  currency       SMALLINT,
  biz_type       TEXT,
  change_amount  BIGINT,
  balance_after  BIGINT,
  ref_id         TEXT,
  created_at     BIGINT,
  ord            BIGSERIAL,
  data           JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_currency_log_user ON user_currency_log (user_id, ord DESC);

CREATE TABLE IF NOT EXISTS user_coupon (
  coupon_id   TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  status      TEXT,
  expire_at   BIGINT,
  ord         BIGSERIAL,
  data        JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_coupon_user ON user_coupon (user_id, ord);

CREATE TABLE IF NOT EXISTS user_item (
  item_id     TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  item_type   INTEGER,
  count       INTEGER,
  ord         BIGSERIAL,
  data        JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_item_user ON user_item (user_id, ord);

CREATE TABLE IF NOT EXISTS user_card (
  k           TEXT PRIMARY KEY,           -- user_id:card_id
  user_id     TEXT NOT NULL,
  card_id     TEXT,
  count       INTEGER,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_card_user ON user_card (user_id);

-- ---------------------------------------------------------------- 抽卡
CREATE TABLE IF NOT EXISTS user_pity_state (
  k                    TEXT PRIMARY KEY,  -- user_id:pity_group
  user_id              TEXT NOT NULL,
  pity_group           TEXT,
  total_draw_count     INTEGER,
  since_last_ssr       INTEGER,
  since_last_sr_above  INTEGER,
  up_miss_count        INTEGER,
  data                 JSONB NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pity_user ON user_pity_state (user_id);

CREATE TABLE IF NOT EXISTS draw_batch (
  batch_id     TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  pool_id      TEXT,
  request_id   TEXT,
  times        SMALLINT,
  pay_type     SMALLINT,
  cost_amount  BIGINT,
  created_at   BIGINT,
  ord          BIGSERIAL,
  data         JSONB NOT NULL
);
-- 幂等闸门：同一用户同一 requestId 只可能有一个批次（跨进程兜底）
CREATE UNIQUE INDEX IF NOT EXISTS uk_batch_idem ON draw_batch (user_id, request_id);
CREATE INDEX IF NOT EXISTS idx_draw_batch_user ON draw_batch (user_id, ord DESC);

CREATE TABLE IF NOT EXISTS draw_record (
  record_id          TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL,
  batch_id           TEXT,
  seq                INTEGER,
  pool_id            TEXT,
  card_id            TEXT,
  rarity             SMALLINT,
  is_up              BOOLEAN,
  is_pity_triggered  BOOLEAN,
  created_at         BIGINT,
  ord                BIGSERIAL,
  data               JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_record_batch_seq ON draw_record (batch_id, seq);
CREATE INDEX IF NOT EXISTS idx_draw_record_user ON draw_record (user_id, ord DESC);
CREATE INDEX IF NOT EXISTS idx_draw_record_created ON draw_record (created_at);

CREATE TABLE IF NOT EXISTS draw_idem (
  k           TEXT PRIMARY KEY,           -- user_id:request_id
  user_id     TEXT NOT NULL,
  state       TEXT,
  created_at  BIGINT,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_draw_idem_user ON draw_idem (user_id, created_at);

CREATE TABLE IF NOT EXISTS draw_daily_counter (
  k           TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_daily_counter_user ON draw_daily_counter (user_id);

CREATE TABLE IF NOT EXISTS draw_session_counter (
  k           TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_session_counter_user ON draw_session_counter (user_id);

CREATE TABLE IF NOT EXISTS user_pool_used (
  k           TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pool_used_user ON user_pool_used (user_id);

-- 全局：卡池配置版本（重放四要素之一）
CREATE TABLE IF NOT EXISTS pool_version (
  k           TEXT PRIMARY KEY,           -- pool_id
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 任务/商店/图鉴转化/公告
CREATE TABLE IF NOT EXISTS user_task_progress (
  k             TEXT PRIMARY KEY,         -- user_id:task_id:period_key
  user_id       TEXT NOT NULL,
  task_id       TEXT,
  period_key    TEXT,
  progress      INTEGER,
  completed_at  BIGINT,
  claimed_at    BIGINT,
  data          JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_progress_user ON user_task_progress (user_id);

CREATE TABLE IF NOT EXISTS shop_order (
  order_no          TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,
  item_id           TEXT,
  request_id        TEXT,
  quantity          INTEGER,
  price_dust_total  BIGINT,
  created_at        BIGINT,
  ord               BIGSERIAL,
  data              JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_shop_order_idem ON shop_order (user_id, request_id);
CREATE INDEX IF NOT EXISTS idx_shop_order_user ON shop_order (user_id, ord DESC);

CREATE TABLE IF NOT EXISTS card_convert_log (
  k             TEXT PRIMARY KEY,         -- user_id:request_id（幂等键）
  user_id       TEXT NOT NULL,
  card_id       TEXT,
  count         INTEGER,
  diamond_gain  BIGINT,
  dust_gain     BIGINT,
  created_at    BIGINT,
  ord           BIGSERIAL,
  data          JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_convert_log_user ON card_convert_log (user_id, ord);

CREATE TABLE IF NOT EXISTS announcement_read (
  k           TEXT PRIMARY KEY,           -- = user_id
  user_id     TEXT NOT NULL,
  data        JSONB NOT NULL,             -- 已读公告 id 数组
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 后台
-- 后台配置（卡池/卡牌/规则/版本/库存/排期/账号/角色）：版本化配置文档，整体乐观更新
CREATE TABLE IF NOT EXISTS admin_state_doc (
  id          TEXT PRIMARY KEY,
  revision    BIGINT NOT NULL DEFAULT 1,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 审计日志：只追加（触发器禁止 UPDATE/DELETE），重启不丢
CREATE TABLE IF NOT EXISTS audit_log (
  log_id       TEXT PRIMARY KEY,
  operator     TEXT,
  action       TEXT,
  target_type  TEXT,
  target_id    TEXT,
  created_at   BIGINT,
  ord          BIGSERIAL,
  data         JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_log_ord ON audit_log (ord DESC);

CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_append_only ON audit_log;
CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();

-- 无 Kafka 时的落库出口：抽卡结算事件写 outbox（同事务），将来接 Kafka 时由 relay 投递
CREATE TABLE IF NOT EXISTS event_outbox (
  id            BIGSERIAL PRIMARY KEY,
  topic         TEXT NOT NULL,
  event_key     TEXT NOT NULL,
  payload       JSONB NOT NULL,
  created_at    BIGINT NOT NULL,
  published_at  BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_outbox_topic_key ON event_outbox (topic, event_key);
CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON event_outbox (id) WHERE published_at IS NULL;

INSERT INTO schema_migration (version) VALUES ('2026-11-14-pg-v1') ON CONFLICT DO NOTHING;
