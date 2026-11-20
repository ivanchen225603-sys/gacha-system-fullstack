-- =============================================================================
-- 抽卡系统 MySQL 8.0 建表脚本（生产形态）
-- 对应实现：apps/api-server/src/infra/store.ts 的内存适配器
--
-- ★ 为什么现在就要有这份 DDL
--   `MemoryStore` 的每个字段都是照着这里设计的（同名字段、同语义、同约束）。
--   这样 `REPO=mysql` 时只是"换个存储实现"，业务代码不用重写；
--   反过来，如果先写内存再补 DDL，往往会出现"内存里能存、库里存不下"的结构性返工。
--
-- ★ 分库分表
--   分片键统一是 `user_id`，路由是纯函数：
--     dbIndex   = crc32(user_id) % DB_COUNT
--     tableIndex = crc32(user_id) % TABLE_COUNT_PER_DB
--   应用层薄路由（mysql2 手写 SQL），不引入 ShardingSphere —— 热路径只需要
--   "按 user_id 定位到一张表"，中间件带来的复杂度与延迟不划算。
--   下面标注 [分片] 的表都按 (db, table) 各建一份。
--   全库唯一但不需要按用户切分的表（配置类）标注 [全局]。
-- =============================================================================

SET NAMES utf8mb4;
SET time_zone = '+08:00';

-- -----------------------------------------------------------------------------
-- 一、配置域 [全局]
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `card` (
  `id`              VARCHAR(32)  NOT NULL,
  `code`            VARCHAR(64)  NOT NULL,
  `name`            VARCHAR(64)  NOT NULL,
  `title`           VARCHAR(64)  NOT NULL DEFAULT '',
  `rarity`          TINYINT      NOT NULL COMMENT '2=N 3=R 4=SR 5=SSR',
  `series`          VARCHAR(32)  NOT NULL DEFAULT '',
  `attr`            VARCHAR(32)  NOT NULL DEFAULT '',
  `color`           VARCHAR(16)  NOT NULL DEFAULT '',
  `style`           VARCHAR(16)  NOT NULL DEFAULT 'silver',
  `tagline`         VARCHAR(128) NOT NULL DEFAULT '',
  `description`     TEXT,
  `image_url`       VARCHAR(255) NOT NULL DEFAULT '',
  `thumb_url`       VARCHAR(255) NOT NULL DEFAULT '',
  `rarity_effect`   SMALLINT     NOT NULL DEFAULT 320 COMMENT '揭示动画时长 ms',
  `is_limited`      TINYINT(1)   NOT NULL DEFAULT 0,
  `total_stock`     INT          NOT NULL DEFAULT 0,
  `created_at`      BIGINT       NOT NULL,
  `updated_at`      BIGINT       NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_card_code` (`code`),
  KEY `idx_card_rarity` (`rarity`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卡牌静态配置';

CREATE TABLE IF NOT EXISTS `card_pool` (
  `id`              VARCHAR(32)  NOT NULL,
  `code`            VARCHAR(64)  NOT NULL,
  `name`            VARCHAR(64)  NOT NULL,
  `type`            TINYINT      NOT NULL COMMENT '1 常驻 2 限定 3 新手 4 活动',
  `pity_group`      VARCHAR(32)  NOT NULL COMMENT '保底组：同组共享保底计数',
  `start_at`        BIGINT       NULL,
  `end_at`          BIGINT       NULL,
  `total_limit`     INT          NOT NULL DEFAULT 0 COMMENT '0=不限（新手池 50）',
  `daily_limit`     INT          NOT NULL DEFAULT 0,
  `has_free`        TINYINT(1)   NOT NULL DEFAULT 0,
  `has_up`          TINYINT(1)   NOT NULL DEFAULT 0,
  `cost_single`     INT          NOT NULL DEFAULT 160,
  `cost_ten`        INT          NOT NULL DEFAULT 1600,
  `cost_type`       TINYINT      NOT NULL DEFAULT 1,
  `rule_version`    VARCHAR(64)  NOT NULL,
  `status`          TINYINT      NOT NULL DEFAULT 0 COMMENT '0 草稿 1 灰度 2 上线 3 下线 4 归档',
  `gray_ratio`      TINYINT      NOT NULL DEFAULT 0,
  `sort_weight`     INT          NOT NULL DEFAULT 0,
  `cover_url`       VARCHAR(255) NOT NULL DEFAULT '',
  `tagline`         VARCHAR(128) NOT NULL DEFAULT '',
  `desc`            TEXT,
  `share_with`      VARCHAR(64)  NOT NULL DEFAULT '',
  `created_at`      BIGINT       NOT NULL,
  `updated_at`      BIGINT       NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pool_code` (`code`),
  KEY `idx_pool_status` (`status`),
  KEY `idx_pool_pity_group` (`pity_group`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卡池配置';

CREATE TABLE IF NOT EXISTS `pool_card_weight` (
  `pool_id`         VARCHAR(32)  NOT NULL,
  `card_id`         VARCHAR(32)  NOT NULL,
  `group_name`      VARCHAR(8)   NOT NULL COMMENT 'up5/up4/off5/pool5/pool4/pool3/pool2',
  `weight`          INT          NOT NULL DEFAULT 1,
  PRIMARY KEY (`pool_id`, `card_id`, `group_name`),
  KEY `idx_weight_group` (`pool_id`, `group_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卡池卡牌权重（权重为 0 表示不在该组）';

CREATE TABLE IF NOT EXISTS `guarantee_rule` (
  `id`                    VARCHAR(32) NOT NULL,
  `rule_version`          VARCHAR(64) NOT NULL,
  `hard_rarity`           TINYINT     NOT NULL,
  `hard_at`               INT         NOT NULL,
  `soft_rarity`           TINYINT     NOT NULL,
  `soft_start_at`         INT         NOT NULL,
  `step_per_draw`         DECIMAL(6,4) NOT NULL,
  `base_rate5`            DECIMAL(7,6) NOT NULL,
  `base_rate4`            DECIMAL(7,6) NOT NULL,
  `base_rate3`            DECIMAL(7,6) NOT NULL,
  `sr_interval`           INT         NOT NULL DEFAULT 10 COMMENT '间隔保底周期（跨抽口径）',
  `sr_interval_min_rarity` TINYINT    NOT NULL DEFAULT 4,
  `up_rate`               DECIMAL(5,4) NOT NULL,
  `up_miss_threshold`     INT         NOT NULL DEFAULT 1,
  `status`                TINYINT     NOT NULL DEFAULT 0,
  `created_at`            BIGINT      NOT NULL,
  `updated_at`            BIGINT      NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rule_version` (`rule_version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='保底规则（生效中不可改，只能新建版本）';

CREATE TABLE IF NOT EXISTS `pool_version` (
  `id`              BIGINT      NOT NULL AUTO_INCREMENT,
  `pool_id`         VARCHAR(32) NOT NULL,
  `version`         INT         NOT NULL,
  `action`          VARCHAR(16) NOT NULL COMMENT 'DRAFT/GRAY/ONLINE/OFFLINE/ROLLBACK',
  `status`          TINYINT     NOT NULL,
  `gray_ratio`      TINYINT     NOT NULL DEFAULT 0,
  `reason`          VARCHAR(255) NOT NULL DEFAULT '',
  `operator`        VARCHAR(64) NOT NULL,
  `approval_id`     VARCHAR(64) NOT NULL DEFAULT '',
  `snapshot`        JSON        NULL COMMENT '该版本的完整配置快照，回滚时按它冲新版本',
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pool_version` (`pool_id`, `version`),
  KEY `idx_version_created` (`pool_id`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='卡池版本历史（只追加，不回改）';

-- -----------------------------------------------------------------------------
-- 二、用户域 [分片 by user_id]
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `user` (
  `user_id`         VARCHAR(32) NOT NULL,
  `uid`             VARCHAR(16) NOT NULL COMMENT '对外展示的短号',
  `phone`           VARCHAR(32) NOT NULL DEFAULT '',
  `nickname`        VARCHAR(64) NOT NULL,
  `avatar`          VARCHAR(255) NOT NULL DEFAULT '',
  `badge`           VARCHAR(64) NOT NULL DEFAULT '',
  `realname_status` VARCHAR(16) NOT NULL DEFAULT 'none',
  -- ★ 只存掩码与哈希。明文身份证号不入库（01 §5.2.6）
  `realname_masked` VARCHAR(64) NULL,
  `realname_hash`   CHAR(64)    NULL COMMENT 'sha256(id_card_no)',
  `is_minor`        TINYINT(1)  NOT NULL DEFAULT 0,
  `banned`          TINYINT(1)  NOT NULL DEFAULT 0,
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uk_user_uid` (`uid`),
  KEY `idx_user_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户';

CREATE TABLE IF NOT EXISTS `user_currency` (
  `user_id`         VARCHAR(32) NOT NULL,
  `diamond`         BIGINT      NOT NULL DEFAULT 0,
  `ticket`          INT         NOT NULL DEFAULT 0,
  `dust`            BIGINT      NOT NULL DEFAULT 0,
  `free_today`      TINYINT     NOT NULL DEFAULT 0 COMMENT '今日剩余免费单抽',
  `free_date`       CHAR(10)    NOT NULL COMMENT 'YYYY-MM-DD，跨天时重置 free_today',
  `updated_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`user_id`),
  -- 余额不允许为负：应用层已判，这里再兜一层（悲观保底，防写 SQL 时手滑）
  CONSTRAINT `ck_currency_nonneg` CHECK (`diamond` >= 0 AND `ticket` >= 0 AND `dust` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='钱包（热路径行）';

CREATE TABLE IF NOT EXISTS `user_pity_state` (
  `user_id`              VARCHAR(32) NOT NULL,
  `pity_group`           VARCHAR(32) NOT NULL,
  `total_draw_count`     INT         NOT NULL DEFAULT 0,
  `used_count`           INT         NOT NULL DEFAULT 0 COMMENT '对齐 card_pool.total_limit',
  `since_last_ssr`       INT         NOT NULL DEFAULT 0,
  -- ★ 间隔保底计数：跨单抽/十连持久化，是"每 10 抽必出 SR"的唯一依据
  `since_last_sr_above`  INT         NOT NULL DEFAULT 0,
  `soft_pity_counter`    INT         NOT NULL DEFAULT 0,
  `up_miss_count`        INT         NOT NULL DEFAULT 0 COMMENT '只对 5 星生效',
  `last_ssr_card_id`     VARCHAR(32) NULL,
  `closed`               TINYINT(1)  NOT NULL DEFAULT 0,
  `total_limit`          INT         NOT NULL DEFAULT 0,
  `updated_at`           BIGINT      NOT NULL,
  PRIMARY KEY (`user_id`, `pity_group`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='保底状态（按 pity_group 共享）';

-- -----------------------------------------------------------------------------
-- 三、抽卡流水 [分片 by user_id]
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `draw_batch` (
  `batch_id`         VARCHAR(32) NOT NULL,
  `user_id`          VARCHAR(32) NOT NULL,
  `pool_id`          VARCHAR(32) NOT NULL,
  -- ★ 幂等唯一键：同一用户同一 request_id 只允许一条，MQ 重投也不会产生重复流水
  `request_id`       VARCHAR(64) NOT NULL,
  `times`            TINYINT     NOT NULL,
  `pay_type`         TINYINT     NOT NULL COMMENT '1 免费 2 券 3 钻石',
  `cost_amount`      INT         NOT NULL DEFAULT 0,
  -- ★ 可复现四要素
  `seed`             BIGINT UNSIGNED NOT NULL,
  `algorithm_version` VARCHAR(32) NOT NULL,
  `pool_version`     INT         NOT NULL,
  `rarity_seq`       VARCHAR(64) NOT NULL COMMENT '如 3,4,3,3,5,... 审计逐抽比对',
  `rarity_summary`   VARCHAR(32) NOT NULL DEFAULT '',
  `pity_snapshot`    JSON        NOT NULL COMMENT '本批之前的保底状态，重放初始态',
  `created_at`       BIGINT      NOT NULL,
  PRIMARY KEY (`batch_id`),
  UNIQUE KEY `uk_batch_idem` (`user_id`, `request_id`),
  KEY `idx_batch_user_time` (`user_id`, `created_at` DESC),
  KEY `idx_batch_pool_time` (`pool_id`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='抽卡批次（幂等 + 可重放）';

CREATE TABLE IF NOT EXISTS `draw_record` (
  `record_id`        VARCHAR(32) NOT NULL,
  `user_id`          VARCHAR(32) NOT NULL,
  `batch_id`         VARCHAR(32) NOT NULL,
  `seq`              TINYINT     NOT NULL COMMENT '1..10，揭示顺序，前端不得重排',
  `pool_id`          VARCHAR(32) NOT NULL,
  `pool_name`        VARCHAR(64) NOT NULL,
  `card_id`          VARCHAR(32) NOT NULL,
  `card_name`        VARCHAR(64) NOT NULL,
  `rarity`           TINYINT     NOT NULL,
  `is_up`            TINYINT(1)  NOT NULL DEFAULT 0,
  `is_new`           TINYINT(1)  NOT NULL DEFAULT 0,
  `is_pity_triggered` TINYINT(1) NOT NULL DEFAULT 0,
  `pity_type`        TINYINT     NOT NULL DEFAULT 0 COMMENT '0 无 1 软 2 硬 3 大保底 4 间隔',
  `draw_index`       INT         NOT NULL COMMENT '该用户累计第几抽（跨池连续）',
  `seed`             BIGINT UNSIGNED NOT NULL,
  `pity_snapshot`    JSON        NOT NULL,
  `algorithm_version` VARCHAR(32) NOT NULL,
  `pool_version`     INT         NOT NULL,
  `created_at`       BIGINT      NOT NULL,
  PRIMARY KEY (`record_id`),
  UNIQUE KEY `uk_record_batch_seq` (`batch_id`, `seq`),
  KEY `idx_record_user_time` (`user_id`, `created_at` DESC),
  KEY `idx_record_user_rarity` (`user_id`, `rarity`),
  KEY `idx_record_card` (`card_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='逐抽记录（后台流水查询走 ES，本表是权威源）';

CREATE TABLE IF NOT EXISTS `user_card` (
  `user_id`          VARCHAR(32) NOT NULL,
  `card_id`          VARCHAR(32) NOT NULL,
  `count`            INT         NOT NULL DEFAULT 1,
  `is_new`           TINYINT(1)  NOT NULL DEFAULT 1,
  `first_obtained_at` BIGINT     NOT NULL,
  `last_obtained_at`  BIGINT     NOT NULL,
  PRIMARY KEY (`user_id`, `card_id`),
  KEY `idx_user_card_new` (`user_id`, `is_new`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='已获得卡牌（图鉴）';

CREATE TABLE IF NOT EXISTS `user_currency_log` (
  `id`              BIGINT      NOT NULL AUTO_INCREMENT,
  `user_id`         VARCHAR(32) NOT NULL,
  `currency`        TINYINT     NOT NULL COMMENT '1 钻石 2 券 3 星尘',
  `biz_type`        VARCHAR(32) NOT NULL,
  `change_amount`   BIGINT      NOT NULL COMMENT '有符号：扣减为负',
  `balance_after`   BIGINT      NOT NULL,
  `ref_id`          VARCHAR(64) NULL,
  `remark`          VARCHAR(255) NOT NULL DEFAULT '',
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`id`),
  -- ★ 幂等键：MQ 至少一次投递下，(用户, 币种, 业务类型, 业务单号) 必须唯一。
  --   ref_id 为 NULL 的行（如运营补发）不受唯一约束限制 —— MySQL 允许多个 NULL。
  UNIQUE KEY `uk_log_idem` (`user_id`, `currency`, `biz_type`, `ref_id`),
  KEY `idx_log_user_time` (`user_id`, `created_at` DESC),
  KEY `idx_log_user_currency` (`user_id`, `currency`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='货币流水（对账依据，只追加）';

CREATE TABLE IF NOT EXISTS `coupon` (
  `coupon_id`       VARCHAR(32) NOT NULL,
  `user_id`         VARCHAR(32) NOT NULL,
  `name`            VARCHAR(64) NOT NULL,
  `type`            TINYINT     NOT NULL DEFAULT 1,
  `amount`          INT         NOT NULL,
  `expire_at`       BIGINT      NULL,
  `status`          VARCHAR(16) NOT NULL DEFAULT 'valid',
  `source`          VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (`coupon_id`),
  KEY `idx_coupon_user` (`user_id`, `status`, `expire_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='券包（type 恒为 1：抽卡券）';

CREATE TABLE IF NOT EXISTS `user_item` (
  `item_id`         VARCHAR(32) NOT NULL,
  `user_id`         VARCHAR(32) NOT NULL,
  `item_type`       TINYINT     NOT NULL COMMENT '1 券 2 徽章 3 自选卡 4 头像框 5 券包',
  `item_ref_id`     VARCHAR(64) NOT NULL,
  `name`            VARCHAR(64) NOT NULL,
  `count`           INT         NOT NULL DEFAULT 1,
  `expire_at`       BIGINT      NULL,
  `icon_url`        VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`item_id`),
  KEY `idx_item_user_type` (`user_id`, `item_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='背包';

-- -----------------------------------------------------------------------------
-- 四、任务 / 商店 [分片 by user_id]
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `task_def` (
  `id`              VARCHAR(32) NOT NULL,
  `code`            VARCHAR(64) NOT NULL,
  `group_name`      VARCHAR(16) NOT NULL COMMENT 'daily / growth',
  `name`            VARCHAR(64) NOT NULL,
  `desc`            TEXT,
  `reward_type`     TINYINT     NOT NULL COMMENT '1 券 2 星尘 3 钻石',
  `reward_amount`   INT         NOT NULL,
  `trigger_type`    TINYINT     NOT NULL,
  `target_value`    INT         NOT NULL DEFAULT 1,
  `action`          VARCHAR(32) NOT NULL DEFAULT 'claim',
  `reset_cycle`     TINYINT     NOT NULL DEFAULT 1,
  `sort_weight`     INT         NOT NULL DEFAULT 0,
  `enabled`         TINYINT(1)  NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_task_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务定义（[全局] 配置表）';

CREATE TABLE IF NOT EXISTS `user_task_progress` (
  `user_id`         VARCHAR(32) NOT NULL,
  `task_id`         VARCHAR(32) NOT NULL,
  -- ★ 周期键：daily=YYYY-MM-DD，growth=fixed。它和 (user,task) 一起构成唯一键，
  --   所以"每天自动重置"不需要定时任务，换一天就是换一行
  `period_key`      VARCHAR(32) NOT NULL,
  `progress`        INT         NOT NULL DEFAULT 0,
  `completed_at`    BIGINT      NULL,
  `claimed_at`      BIGINT      NULL,
  PRIMARY KEY (`user_id`, `task_id`, `period_key`),
  KEY `idx_task_claimable` (`user_id`, `claimed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务进度（未领取=completed_at 非空且 claimed_at 为空）';

CREATE TABLE IF NOT EXISTS `shop_item` (
  `id`              VARCHAR(32) NOT NULL,
  `code`            VARCHAR(64) NOT NULL,
  `name`            VARCHAR(64) NOT NULL,
  `desc`            TEXT,
  `type`            TINYINT     NOT NULL,
  `amount`          INT         NOT NULL,
  `price_dust`      INT         NOT NULL,
  `stock_type`      TINYINT     NOT NULL COMMENT '1 不限 2 每账号限 N 3 未开放',
  `per_user_limit`  INT         NOT NULL DEFAULT 0,
  `enabled`         TINYINT(1)  NOT NULL DEFAULT 1,
  `sort_weight`     INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_shop_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商店商品（[全局] 配置表）';

CREATE TABLE IF NOT EXISTS `shop_order` (
  `order_no`        VARCHAR(32) NOT NULL,
  `user_id`         VARCHAR(32) NOT NULL,
  `item_id`         VARCHAR(32) NOT NULL,
  `quantity`        INT         NOT NULL DEFAULT 1,
  `price_dust_total` INT        NOT NULL,
  `request_id`      VARCHAR(64) NOT NULL,
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`order_no`),
  -- 兑换幂等：同用户同 request_id 只有一条
  UNIQUE KEY `uk_order_idem` (`user_id`, `request_id`),
  KEY `idx_order_user_item` (`user_id`, `item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='兑换订单（幂等）';

-- 限量卡库存（B12/B13）。只有 is_limited 的卡才有行，所以表很小。
CREATE TABLE IF NOT EXISTS `card_stock` (
  `pool_id`         VARCHAR(32) NOT NULL,
  `card_id`         VARCHAR(32) NOT NULL,
  `total_stock`     INT         NOT NULL DEFAULT 0,
  `issued`          INT         NOT NULL DEFAULT 0,
  `version`         INT         NOT NULL DEFAULT 0 COMMENT '乐观锁，防并发超发',
  PRIMARY KEY (`pool_id`, `card_id`),
  CONSTRAINT `ck_stock_nonneg` CHECK (`total_stock` >= 0 AND `issued` >= 0 AND `issued` <= `total_stock`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='限量库存（[全局]，Redis 汇总余量）';

-- -----------------------------------------------------------------------------
-- 五、内容 / 合规 / 运营域
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `announcement` (
  `id`              VARCHAR(32) NOT NULL,
  `type`            TINYINT     NOT NULL,
  `title`           VARCHAR(128) NOT NULL,
  `summary`         VARCHAR(255) NOT NULL DEFAULT '',
  -- ★ 结构化正文块数组（禁止裸 HTML 透传给小程序 rich-text）
  `body`            JSON        NOT NULL,
  `pin`             TINYINT(1)  NOT NULL DEFAULT 0,
  `publish_at`      BIGINT      NOT NULL,
  `expire_at`       BIGINT      NULL,
  `version`         VARCHAR(32) NOT NULL DEFAULT '',
  `status`          TINYINT     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_ann_status_time` (`status`, `publish_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公告';

CREATE TABLE IF NOT EXISTS `user_announcement_read` (
  `user_id`         VARCHAR(32) NOT NULL,
  `announcement_id` VARCHAR(32) NOT NULL,
  `read_at`         BIGINT      NOT NULL,
  PRIMARY KEY (`user_id`, `announcement_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='公告已读（分片 by user_id）';

CREATE TABLE IF NOT EXISTS `faq` (
  `id`              VARCHAR(32) NOT NULL,
  `q`               VARCHAR(255) NOT NULL,
  `a`               TEXT        NOT NULL,
  `order_no`        INT         NOT NULL DEFAULT 0,
  `category`        VARCHAR(32) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_faq_order` (`order_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='FAQ';

-- -----------------------------------------------------------------------------
-- 六、后台域
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `admin_user` (
  `admin_id`        VARCHAR(32) NOT NULL,
  `username`        VARCHAR(64) NOT NULL,
  -- scrypt$salt$hash，绝不存明文
  `password_hash`   VARCHAR(255) NOT NULL,
  `nickname`        VARCHAR(64) NOT NULL DEFAULT '',
  `role`            VARCHAR(32) NOT NULL,
  `enabled`         TINYINT(1)  NOT NULL DEFAULT 1,
  `last_login_at`   BIGINT      NULL,
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`admin_id`),
  UNIQUE KEY `uk_admin_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='后台账号';

CREATE TABLE IF NOT EXISTS `admin_role` (
  `role`            VARCHAR(32) NOT NULL,
  `name`            VARCHAR(64) NOT NULL,
  `permissions`     JSON        NOT NULL,
  `builtin`         TINYINT(1)  NOT NULL DEFAULT 0,
  PRIMARY KEY (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='后台角色';

CREATE TABLE IF NOT EXISTS `audit_log` (
  `log_id`          VARCHAR(32) NOT NULL,
  `operator`        VARCHAR(64) NOT NULL,
  `action`          VARCHAR(64) NOT NULL,
  `target_type`     VARCHAR(32) NOT NULL,
  `target_id`       VARCHAR(64) NOT NULL DEFAULT '',
  `before`          JSON        NULL,
  `after`           JSON        NULL,
  `reason`          VARCHAR(255) NOT NULL DEFAULT '',
  `ip`              VARCHAR(64) NOT NULL DEFAULT '',
  `created_at`      BIGINT      NOT NULL,
  PRIMARY KEY (`log_id`),
  KEY `idx_audit_time` (`created_at` DESC),
  KEY `idx_audit_target` (`target_type`, `target_id`),
  KEY `idx_audit_operator` (`operator`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审计日志（只追加，不可改不可删）';

-- -----------------------------------------------------------------------------
-- 七、会话（登出黑名单）
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `user_session` (
  `token_id`        VARCHAR(64) NOT NULL COMMENT 'JWT jti',
  `user_id`         VARCHAR(32) NOT NULL,
  `typ`             VARCHAR(16) NOT NULL COMMENT 'access / refresh',
  `expires_at`      BIGINT      NOT NULL,
  `revoked`         TINYINT(1)  NOT NULL DEFAULT 0,
  PRIMARY KEY (`token_id`),
  KEY `idx_session_user` (`user_id`, `revoked`),
  KEY `idx_session_expire` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='会话（生产上黑名单放 Redis，此表做持久备份）';
