<template>
  <view
    class="pool-card"
    :class="[`pool-card--${pool.displayStatus}`, { 'is-dim': dimmed }]"
    hover-class="is-pressed"
    @tap.stop="onTap"
    @click.stop="onTap"
  >
    <!-- ① 主视觉：只有"池名 + 一句话定位"上封面，其余信息按层级下沉 -->
    <view class="pool-card__art">
      <image v-if="pool.coverUrl" class="pool-card__cover" :src="mediaUrl(pool.coverUrl)" mode="aspectFill" />
      <view v-else class="pool-card__cover pool-card__cover--empty">
        <view class="pool-card__emblem" aria-hidden="true">
          <view class="pool-card__emblem-ring" />
          <view class="pool-card__emblem-core" />
        </view>
      </view>
      <view class="pool-card__veil" />

      <view class="pool-card__art-top">
        <aichar-tag :text="pool.typeLabel" :tone="pool.hasFreeDraw ? 'limited' : 'info'" size="sm" />
        <view class="pool-card__status" :class="`is-${pool.displayStatus}`">
          <view class="pool-card__status-dot" aria-hidden="true" />
          <text class="pool-card__status-text">{{ statusLabel }}</text>
        </view>
      </view>

      <view class="pool-card__art-meta">
        <text class="pool-card__name">{{ pool.name }}</text>
        <text class="pool-card__tagline">{{ pool.tagline }}</text>
      </view>
    </view>

    <!-- ② 时间：层级 2。数字走 .num，刷新不抖 -->
    <view class="pool-card__time">
      <text class="pool-card__time-label">{{ timeLabel }}</text>
      <text class="num pool-card__time-value">{{ timeValue }}</text>
    </view>

    <!-- ③ UP 预览：层级 3 -->
    <view class="pool-card__ups">
      <view v-for="item in upPreview" :key="item.cardId" class="pool-card__up">
        <aichar-card-art
          :image="item.thumbUrl"
          :alt="item.name"
          :rarity="item.rarity"
          size="sm"
          :show-stars="false"
        />
        <view class="pool-card__up-info">
          <text class="pool-card__up-tag">UP</text>
          <text class="pool-card__up-name">{{ item.name }}</text>
        </view>
      </view>
      <text v-if="!upPreview.length" class="pool-card__ups-empty">本池为常驻池，无 UP 卡位</text>
    </view>

    <!-- ④ 保底 / 抽取上限说明：层级 4 -->
    <view class="pool-card__meta">
      <text v-if="pool.totalLimit > 0" class="pool-card__meta-item num">
        已抽 {{ pool.usedCount }}/{{ pool.totalLimit }} · 至多 {{ pool.totalLimit }} 次
      </text>
      <text v-else class="pool-card__meta-item">不限抽取次数</text>
      <text v-if="pool.shareWith" class="pool-card__meta-item">
        保底共享：{{ pool.shareWith }}
      </text>
    </view>

    <!-- ⑤ 动作区：免费单抽是可点击主 CTA，进池降级为文字动作，避免两个按钮抢焦点 -->
    <view class="pool-card__foot">
      <view
        v-if="freeActive"
        class="pool-card__free"
        role="button"
        :aria-label="`今日免费抽一次，进入${pool.name}`"
        @tap.stop="onFreeTap"
        @click.stop="onFreeTap"
      >
        <text class="pool-card__free-icon" aria-hidden="true">✧</text>
        <text class="pool-card__free-text">今日免费 1 次</text>
        <text class="pool-card__free-go" aria-hidden="true">›</text>
      </view>
      <text v-else-if="pool.hasFreeDraw" class="pool-card__free-used">今日免费已用完</text>
      <view class="pool-card__enter" role="button">
        <text class="pool-card__go">{{ actionText }}</text>
        <text class="pool-card__go-arrow" aria-hidden="true">›</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { mediaUrl } from '@aichar/platform'
/**
 * PoolCard：列表项展示封面 + UP 预览（数据全部来自 U02，含 coverUrl / upPreview）。
 *
 * 信息层级（spec §4.2）：**池名 > 剩余时间 > UP 预览 > 保底说明**。
 * 之所以把"剩余时间"从封面右上角的小胶囊挪到封面下方独立一行：
 *  - 胶囊里塞了状态 + 倒计时两件事，10px 字号在移动端读不出来；
 *  - 下沉成一行后倒计时可以用 `.num` 等宽，秒级刷新不会左右抖。
 *
 * "今日免费"从一个 tone=new 的小标签升级为可点击主 CTA：它决定"要不要现在点进去"，
 * 是这张卡唯一有转化价值的动作，所以给主按钮视觉、并单独 emit（页面可直接进抽卡页）。
 */
import { computed } from 'vue'

import { formatDateTime } from '@aichar/shared/format'
import type { PoolSummary } from '@/api'

const props = withDefaults(
  defineProps<{
    pool: PoolSummary
    /**
     * 今日剩余免费单抽次数（全局口径，来自钱包）。
     * 默认 0 表示"调用方不知道"，此时仍按卡池配置显示免费能力；
     * 传 `-1` 表示调用方明确不关心免费状态（纯展示场景）。
     */
    freeRemaining?: number
  }>(),
  { freeRemaining: -1 },
)

const emit = defineEmits<{ click: [code: string]; free: [code: string] }>()

const dimmed = computed<boolean>(
  () => props.pool.displayStatus === 'ended' || props.pool.displayStatus === 'closed',
)

const freeActive = computed<boolean>(
  () =>
    !dimmed.value &&
    props.pool.displayStatus === 'on' &&
    props.pool.hasFreeDraw &&
    props.freeRemaining !== 0,
)

const upPreview = computed(() => props.pool.upPreview.slice(0, 3))

const STATUS_TEXT: Record<PoolSummary['displayStatus'], string> = {
  on: '进行中',
  upcoming: '即将开放',
  ended: '已结束',
  closed: '已关闭',
}

const statusLabel = computed<string>(() => STATUS_TEXT[props.pool.displayStatus] ?? '')

/** 倒计时 / 开放窗口文案：只渲染服务端给的时间，不自己算时区 */
const timeInfo = computed<{ label: string; value: string }>(() => {
  const current = props.pool
  if (current.displayStatus === 'on') {
    if (current.remainSeconds > 0) return { label: '剩余', value: formatRemain(current.remainSeconds) }
    return { label: '时间', value: '长期开放' }
  }
  if (current.displayStatus === 'upcoming') {
    return { label: '开放', value: current.startAt ? formatDateTime(current.startAt) : '待公布' }
  }
  if (current.displayStatus === 'ended') {
    return { label: '结束', value: current.endAt ? formatDateTime(current.endAt) : '已结束' }
  }
  return { label: '状态', value: '已关闭' }
})

const timeLabel = computed<string>(() => timeInfo.value.label)
const timeValue = computed<string>(() => timeInfo.value.value)

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function formatRemain(seconds: number): string {
  const day = Math.floor(seconds / 86400)
  const hour = Math.floor((seconds % 86400) / 3600)
  const minute = Math.floor((seconds % 3600) / 60)
  if (day > 0) return `${day} 天 ${pad2(hour)}:${pad2(minute)}`
  return `${pad2(hour)}:${pad2(minute)}`
}

const actionText = computed<string>(() => (dimmed.value ? '查看详情' : '进入卡池'))

let lastTapAt = 0

function onTap(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('click', props.pool.code)
}

function onFreeTap(): void {
  const at = Date.now()
  if (at - lastTapAt < 200) return
  lastTapAt = at
  emit('free', props.pool.code)
}
</script>

<style scoped lang="scss">
@use '../styles/breakpoints.scss' as bp;

.pool-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-xl);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  user-select: none;
  transition: transform var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
}

.pool-card--on {
  border-color: var(--line-2);
}

@media (hover: hover) {
  .pool-card:hover {
    transform: translateY(-4px);
    border-color: var(--accent);
    box-shadow: var(--glow);
  }
}

.pool-card.is-pressed,
.pool-card:active {
  transform: scale(0.99);
}

.pool-card.is-dim {
  opacity: var(--opacity-inactive);
}

/* ① 主视觉 —— 固定高度，封面缺失也用同一高度：三列卡片不会因为"有无封面"参差 */
.pool-card__art {
  position: relative;
  flex: none;
  height: 156px;
  overflow: hidden;
  background: var(--grad-banner);
}

.pool-card__cover {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pool-card__cover--empty {
  position: relative;
  background: var(--grad-banner);
}

/* 封面装饰星盘：让无外链图片时的卡池横幅依然具备浓厚的抽卡圣域氛围感 */
.pool-card__emblem {
  position: absolute;
  right: -18px;
  top: -22px;
  width: 148px;
  height: 148px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0.42;
}

.pool-card__emblem-ring {
  position: absolute;
  inset: 0;
  border: 1px dashed var(--accent);
  border-radius: 50%;
}

.pool-card__emblem-core {
  width: 64px;
  height: 64px;
  transform: rotate(45deg);
  border: 1.5px solid var(--rarity-5);
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  box-shadow: var(--glow);
}

.pool-card__veil {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: var(--grad-art-veil);
  pointer-events: none;
}

.pool-card__art-top {
  position: absolute;
  top: var(--space-3);
  left: var(--space-4);
  right: var(--space-4);
  z-index: 2;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.pool-card__status {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1);
  padding: 2px var(--space-2);
  border-radius: var(--radius-pill);
  /* 必须用"实心主题面"而不是 --bg-glass：浅色主题下 glass 是白底、
     而封面上的文字是 --text-on-art（白），会变成白字白底看不见 */
  background: var(--bg-card-solid);
  border: var(--border-hairline) solid var(--line-2);
}

.pool-card__status.is-on {
  border-color: var(--line-2);
}

.pool-card__status-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--text-3);
}

.pool-card__status.is-on .pool-card__status-dot {
  background: var(--accent);
}

.pool-card__status.is-closed .pool-card__status-dot,
.pool-card__status.is-ended .pool-card__status-dot {
  background: var(--text-3);
  opacity: var(--opacity-inactive);
}

.pool-card__status-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  letter-spacing: 0.04em;
  color: var(--text-1);
}

.pool-card__art-meta {
  position: absolute;
  left: var(--space-4);
  right: var(--space-4);
  bottom: var(--space-3);
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-0-5);
}

.pool-card__name {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-on-art);
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: var(--shadow-art-text);
}

.pool-card__tagline {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--fx-xs);
  line-height: var(--lh-tight);
  color: var(--text-on-art-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ② 时间行 —— 层级 2，紧贴封面下方，形成"池名 → 剩余时间"的阅读顺序 */
.pool-card__time {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border-bottom: var(--border-hairline) solid var(--line);
  background: var(--bg-input);
}

.pool-card__time-label {
  flex: none;
  font-size: var(--fx-2xs);
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.pool-card__time-value {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

/* ③ ④ 内容区：flex:1 吃掉等高卡片里的剩余空间，保证三列底栏对齐 */
.pool-card__ups,
.pool-card__meta {
  padding: 0 var(--space-4);
}

.pool-card__ups {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding-top: var(--space-3);
  /* 与 UP 行同高：无 UP 的卡（常驻池）也能让下方保底说明与邻卡对齐 */
  min-height: 52px;
}

.pool-card__up {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  max-width: 100%;
  padding: 4px var(--space-2) 4px 4px;
  border-radius: var(--radius-md);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
}

.pool-card__up :deep(.aichar-art--sm) {
  width: 32px;
  height: auto;
  --art-w: 32px;
  --art-h: 44px;
}

.pool-card__up-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.pool-card__up-tag {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  line-height: 1;
  color: var(--rarity-5);
}

.pool-card__up-name {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pool-card__ups-empty {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.pool-card__meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  margin-top: var(--space-2);
  padding-bottom: var(--space-3);
}

.pool-card__meta-item {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-2);
}

/* ⑤ 动作区 */
.pool-card__foot {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-top: auto;
  padding: var(--space-2-5) var(--space-4);
  border-top: var(--border-hairline) solid var(--line);
  background: var(--bg-input);
}

/* 免费 CTA：主按钮质感（渐变 + 反白字），高度 44px 保证触控热区 */
.pool-card__free {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  background: var(--grad-btn);
  box-shadow: var(--glow);
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out), filter var(--dur-fast) var(--ease-out);
}

.pool-card__free.is-pressed,
.pool-card__free:active {
  transform: scale(0.98);
}

@media (hover: hover) {
  .pool-card__free:hover {
    filter: brightness(1.06);
  }
}

.pool-card__free-icon {
  font-size: var(--fx-sm);
  line-height: 1;
  color: var(--text-inv);
}

.pool-card__free-text {
  overflow: hidden;
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pool-card__free-go {
  font-size: var(--fx-md);
  line-height: 1;
  color: var(--text-inv);
}

.pool-card__free-used {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

/* 进入卡池：次级动作，最小 44px 热区；靠左推到底（免费 CTA 在左时） */
.pool-card__enter {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: var(--space-0-5);
  flex: none;
  min-height: 44px;
  margin-left: auto;
  padding: 0 var(--space-2-5);
  border-radius: var(--radius-md);
  border: var(--border-hairline) solid var(--line-2);
  background: var(--bg-card-solid);
}

.pool-card__go {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
  white-space: nowrap;
}

.pool-card__go-arrow {
  font-size: var(--fx-sm);
  line-height: 1;
  color: var(--accent);
}

@include bp.up(md) {
  .pool-card__art {
    height: 172px;
  }

  .pool-card__name {
    font-size: var(--fx-xl);
  }

  .pool-card__tagline {
    font-size: var(--fx-xs);
  }
}

@media (orientation: landscape) and (max-height: 700px) {
  .pool-card {
    display: grid;
    grid-template-columns: minmax(132px, 34%) minmax(0, 1fr);
    grid-template-rows: auto auto auto auto;
    gap: 0 var(--space-3);
    align-items: start;
  }

  .pool-card__art {
    grid-column: 1;
    grid-row: 1 / -1;
    height: 100%;
    min-height: 96px;
    max-height: 128px;
  }

  .pool-card__art-top {
    top: var(--space-1);
    left: var(--space-2);
    right: var(--space-2);
  }

  .pool-card__status {
    display: none;
  }

  .pool-card__art-meta {
    left: var(--space-2);
    right: var(--space-2);
    bottom: var(--space-1);
    gap: 0;
  }

  .pool-card__name {
    font-size: var(--fx-sm);
  }

  .pool-card__tagline {
    display: none;
  }

  .pool-card__time,
  .pool-card__ups,
  .pool-card__meta,
  .pool-card__foot {
    grid-column: 2;
    padding-left: 0;
    padding-right: var(--space-3);
  }

  .pool-card__time {
    border-bottom: none;
    background: transparent;
    padding-top: var(--space-1);
  }

  .pool-card__ups {
    padding-top: 0;
    gap: var(--space-1-5);
  }

  .pool-card__up :deep(.aichar-art--sm) {
    width: 28px;
    height: auto;
    --art-w: 28px;
    --art-h: 38px;
  }

  .pool-card__meta {
    margin-top: 0;
    padding-bottom: var(--space-1);
  }

  .pool-card__foot {
    margin-top: 0;
    padding-bottom: var(--space-2);
    border-top: none;
    background: transparent;
  }

  .pool-card__free,
  .pool-card__enter {
    min-height: 40px;
  }
}
</style>
