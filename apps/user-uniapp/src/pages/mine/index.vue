<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="我的" :back="false" right-slot="设置" @right="go('/pages/mine/settings')" />
    <aichar-pc-nav current="mine" @change="onPCNav" />

    <view class="page-body has-tabbar">
      <view class="page-content">
        <aichar-async-state :state="asyncState" :error="errorText" empty-text="暂无账号信息" @retry="load">
          <view v-if="profile" class="mine">
            <!-- ① 区域一：圣域通行证一体卡（顶部身份名片 + 底部四格资产坞，消除零散小块堆叠） -->
            <view class="mine__passport surface">
              <image class="mine__sky" :src="mediaUrl('/static/observatory/wide.webp')" mode="aspectFill" aria-hidden="true" />
              <text class="mine__heading">我的圣域</text>
              <view class="mine__passport-top">
                <view class="mine__avatar-wrap">
                  <view class="mine__avatar">
                    <text class="mine__avatar-text">{{ avatarText }}</text>
                  </view>
                  <view class="mine__avatar-ring" />
                </view>

                <view class="mine__identity grow">
                  <view class="mine__name-row">
                    <text class="mine__nickname">{{ profile.nickname }}</text>
                    <aichar-tag v-if="profile.badge" :text="profile.badge" tone="up" size="sm" />
                  </view>
                  <view class="mine__tags-row">
                    <view class="mine__meta-pill">
                      <text class="mine__meta-pill-text num">UID {{ profile.uid }}</text>
                    </view>
                    <view class="mine__meta-pill">
                      <text class="mine__meta-pill-text">{{ realnameLabel(profile.realnameStatus) }}</text>
                    </view>
                    <text class="mine__phone dim">{{ profile.phoneMasked || '未绑定手机号' }}</text>
                  </view>
                </view>

                <view class="mine__quick-btns">
                  <view class="mine__icon-btn" role="button" @tap="go('/pages/mine/themes')" @click="go('/pages/mine/themes')">
                    <text class="mine__icon-btn-sym">◐</text>
                    <text class="mine__icon-btn-txt">主题</text>
                  </view>
                  <view class="mine__icon-btn" role="button" @tap="go('/pages/mine/settings')" @click="go('/pages/mine/settings')">
                    <text class="mine__icon-btn-sym">⚙</text>
                    <text class="mine__icon-btn-txt">设置</text>
                  </view>
                </view>
              </view>

              <!-- 一体化四栏资产坞 -->
              <view class="mine__wallet-dock">
                <view class="mine__wallet-item" role="button" @tap="go('/pages/resource/wallet')" @click="go('/pages/resource/wallet')">
                  <text class="mine__wallet-val num mine__wallet-val--accent">{{ diamond }}</text>
                  <text class="mine__wallet-lbl">◆ 钻石</text>
                </view>
                <view class="mine__wallet-sep" />
                <view class="mine__wallet-item" role="button" @tap="go('/pages/resource/tickets')" @click="go('/pages/resource/tickets')">
                  <text class="mine__wallet-val num">{{ ticket }}</text>
                  <text class="mine__wallet-lbl">◫ 抽卡券</text>
                </view>
                <view class="mine__wallet-sep" />
                <view class="mine__wallet-item" role="button" @tap="go('/pages/resource/shop')" @click="go('/pages/resource/shop')">
                  <text class="mine__wallet-val num">{{ dust }}</text>
                  <text class="mine__wallet-lbl">✦ 星尘</text>
                </view>
                <view class="mine__wallet-sep" />
                <view class="mine__wallet-item" role="button" @tap="go('/pages/resource/tasks')" @click="go('/pages/resource/tasks')">
                  <text class="mine__wallet-val num mine__wallet-val--free">{{ freeToday }}</text>
                  <text class="mine__wallet-lbl">✓ 今日免费</text>
                </view>
              </view>
            </view>

            <!-- ② 区域二：核心高频金刚区（4 宫格图标宫格，一步直达最高频操作） -->
            <view class="mine__shortcuts surface">
              <view
                v-for="item in quickShortcuts"
                :key="item.path"
                class="mine__shortcut"
                role="button"
                @tap="go(item.path, item.tab === true)"
                @click="go(item.path, item.tab === true)"
              >
                <view class="mine__shortcut-orb" :class="`mine__shortcut-orb--${item.tone}`">
                  <text class="mine__shortcut-ico">{{ item.icon }}</text>
                </view>
                <text class="mine__shortcut-title">{{ item.label }}</text>
                <text class="mine__shortcut-sub">{{ item.sub }}</text>
              </view>
            </view>

            <!-- ③ 区域三：桌面双栏 / 移动流式主工作区（左：欧气战绩与保底仪表盘；右：精简分组服务列表） -->
            <view class="mine__main-grid">
              <!-- 左列：抽卡战绩 + 保底进度合并仪表盘 -->
              <view class="mine__dashboard surface">
                <view class="mine__card-head">
                  <view class="mine__card-title-wrap">
                    <view class="mine__card-bar" />
                    <text class="mine__card-title">抽卡战绩与保底进度</text>
                  </view>
                  <view class="mine__card-more" role="button" @tap="go('/pages/history/stats')" @click="go('/pages/history/stats')">
                    <text class="mine__card-more-text">详细统计 ›</text>
                  </view>
                </view>

                <view class="mine__kpi-row">
                  <view class="mine__kpi">
                    <text class="mine__kpi-lbl">累计抽数</text>
                    <text class="mine__kpi-val num">{{ drawStats.totalDraws }}</text>
                  </view>
                  <view class="mine__kpi mine__kpi--ssr">
                    <text class="mine__kpi-lbl">5★ 获得</text>
                    <text class="mine__kpi-val mine__kpi-val--ssr num">{{ drawStats.ssrCount }}</text>
                  </view>
                  <view class="mine__kpi">
                    <text class="mine__kpi-lbl">5★ 出货率</text>
                    <text class="mine__kpi-val num">{{ ssrRateText }}</text>
                  </view>
                  <view class="mine__kpi">
                    <text class="mine__kpi-lbl">SSR 平均垫抽</text>
                    <text class="mine__kpi-val num">{{ avgPityText }}</text>
                  </view>
                </view>

                <view v-if="pityList.length > 0" class="mine__pity">
                  <aichar-pity-bar
                    v-for="pity in visiblePity"
                    :key="pity.pityGroup"
                    :pity="pity"
                    :pool-name="poolName(pity.poolId)"
                  />
                  <aichar-button
                    v-if="pityList.length > visiblePity.length"
                    type="ghost"
                    size="sm"
                    :block="true"
                    @click="pityExpanded = true"
                  >
                    展开全部 {{ pityList.length }} 个保底组
                  </aichar-button>
                </view>
                <view v-else class="mine__pity-empty">
                  <text class="t-xs dim">暂无进行中的卡池保底进度</text>
                </view>
              </view>

              <!-- 右列：精简为 2 组清晰的服务菜单（彻底告别 4 组 16 行的重复堆砌） -->
              <view class="mine__menus">
                <view v-for="group in entryGroups" :key="group.title" class="mine__menu-card surface">
                  <view class="mine__card-head mine__card-head--menu">
                    <view class="mine__card-title-wrap">
                      <view class="mine__card-bar" />
                      <text class="mine__card-title">{{ group.title }}</text>
                    </view>
                  </view>
                  <view class="mine__menu-list">
                    <MineRow
                      v-for="entry in group.items"
                      :key="entry.path"
                      :label="entry.label"
                      :meta="entry.meta"
                      :icon="entry.icon"
                      @click="go(entry.path, entry.tab === true)"
                    />
                  </view>
                </view>
              </view>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <aichar-tab-bar current="mine" @change="onTab" />
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 26 · 我的（02 §1.7 mine/index，tabBar 第 4 项；02 §5.2 矩阵：U30 + U11/U16 + U32）
 *
 * 科学布局重构：
 * 1. 区域一（圣域通行证一体卡）：将头像/昵称/UID/实名状态与 4 项核心资产（钻石/券/星尘/免费抽）合为一张高质感通行证卡。
 * 2. 区域二（高频金刚区 4 宫格）：任务福利、兑换商店、圣衣图鉴、抽卡记录一步直达。
 * 3. 区域三（战绩与保底合并仪表盘）：将累计抽数/5★数/平均垫抽与保底进度条合并在一张卡片内，减少标题割裂。
 * 4. 区域四（双组精简菜单）：去除与上方重复的入口，收纳为「资产与外观」「公示与支持」两组舒展列表。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform, mediaUrl } from '@aichar/platform'
import { allSettled } from '@aichar/shared'
import type { PityProgress, PoolSummary, UserProfile } from '@/api'
import { fetchPityList, fetchPools, fetchProfile } from '@/api'
import MineRow from '@/components/mine/MineRow.vue'
import { useTheme } from '@/composables/useTheme'
import { useUserStore } from '@/stores/user'

interface QuickShortcut {
  label: string
  sub: string
  path: string
  icon: string
  tone: 'gold' | 'accent' | 'purple' | 'info'
  tab?: boolean
}

interface MineEntry {
  label: string
  path: string
  meta?: string
  icon?: string
  tab?: boolean
}

interface EntryGroup {
  title: string
  items: MineEntry[]
}

const PITY_PREVIEW = 2

const REALNAME_LABEL: Record<UserProfile['realnameStatus'], string> = {
  none: '未实名',
  pending: '实名审核中',
  verified: '已实名',
}

const platform = getPlatform()
const user = useUserStore()
const { rootClass } = useTheme()

const profile = ref<UserProfile | null>(null)
const pityList = ref<PityProgress[]>([])
const poolNames = ref<Record<string, string>>({})
const errorText = ref<string>('')
const pityExpanded = ref<boolean>(false)

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  if (!profile.value) return 'loading'
  return 'ready'
})

const diamond = computed<number>(() => user.wallet?.diamond ?? profile.value?.currency.diamond ?? 0)
const ticket = computed<number>(() => user.wallet?.ticket ?? profile.value?.currency.ticket ?? 0)
const dust = computed<number>(() => user.wallet?.dust ?? profile.value?.currency.dust ?? 0)
const freeToday = computed<number>(() => user.wallet?.freeToday ?? 0)

const drawStats = computed(() => ({
  totalDraws: user.wallet?.drawStats.totalDraws ?? 0,
  ssrCount: user.wallet?.drawStats.ssrCount ?? 0,
  avgPity: user.wallet?.drawStats.avgPity ?? 0,
}))

const avgPityText = computed<string>(() => drawStats.value.avgPity.toFixed(1))

/**
 * 5★ 出货率 = 5★ 次数 / 累计抽数。
 * 口径来自服务端已下发的两个计数字段，前端只是除法展示（不重算概率/保底）。
 * 没有抽过卡时给"—"而不是 0.0%，避免把"没有数据"说成"出货率为 0"。
 */
const ssrRateText = computed<string>(() => {
  const { totalDraws, ssrCount } = drawStats.value
  if (totalDraws <= 0) return '—'
  return `${((ssrCount / totalDraws) * 100).toFixed(1)}%`
})

const visiblePity = computed<PityProgress[]>(() =>
  pityExpanded.value ? pityList.value : pityList.value.slice(0, PITY_PREVIEW),
)

const avatarText = computed<string>(() => {
  const nickname = profile.value?.nickname ?? ''
  return nickname ? (Array.from(nickname)[0] ?? '') : '我'
})

const quickShortcuts: QuickShortcut[] = [
  { label: '任务福利', sub: '领免费抽与钻', path: '/pages/resource/tasks', icon: '✦', tone: 'gold' },
  { label: '星尘商店', sub: '星尘换抽卡券', path: '/pages/resource/shop', icon: '⛁', tone: 'accent' },
  { label: '圣衣图鉴', sub: '全系列收录率', path: '/pages/collection/index', icon: '▣', tone: 'purple', tab: true },
  { label: '抽卡记录', sub: '出货与保底单', path: '/pages/history/index', icon: '⌸', tone: 'info' },
]

const entryGroups: EntryGroup[] = [
  {
    title: '资产与外观',
    items: [
      { label: '圣衣背包', path: '/pages/collection/bag', icon: '▢', meta: '重复卡牌转化', tab: true },
      { label: '抽卡券包', path: '/pages/resource/tickets', icon: '◫', meta: '查看有效期明细' },
      { label: '货币流水', path: '/pages/resource/ledger', icon: '≡', meta: '钻石与星尘变动' },
      { label: '主题外观', path: '/pages/mine/themes', icon: '◐', meta: '7 套圣域主题' },
    ],
  },
  {
    title: '公示与支持',
    items: [
      { label: '公告与活动', path: '/pages/resource/news', icon: '!', meta: '卡池日程资讯' },
      { label: '概率公示', path: '/pages/compliance/odds', icon: '%', meta: '综合概率与规则' },
      { label: '实名认证', path: '/pages/compliance/realname', icon: '☰', meta: '防沉迷与实名' },
      { label: '合规与防沉迷', path: '/pages/compliance/compliance', icon: '§', meta: '理性参与说明' },
      { label: '帮助与客服', path: '/pages/compliance/help', icon: '?', meta: '常见问题与工单' },
    ],
  },
]

function realnameLabel(status: UserProfile['realnameStatus']): string {
  return REALNAME_LABEL[status] ?? '未实名'
}

function poolName(poolId: string): string {
  return poolNames.value[poolId] ?? ''
}

function flattenPools(groups: PoolSummary[][]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const group of groups) for (const pool of group) map[pool.id] = pool.name
  return map
}

async function load(): Promise<void> {
  errorText.value = ''
  try {
    profile.value = await fetchProfile()
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载个人信息失败'
    return
  }

  const [walletResult, pityResult, poolsResult] = await allSettled([
    user.refreshWallet(),
    fetchPityList(),
    fetchPools(),
  ])
  pityList.value = pityResult.status === 'fulfilled' ? pityResult.value.list : []
  if (poolsResult.status === 'fulfilled') {
    const pools = poolsResult.value
    poolNames.value = flattenPools([pools.on, pools.upcoming, pools.ended, pools.closed])
  }
  if (walletResult.status === 'rejected') {
    platform.toast.show('资产数据获取失败，显示的是最近一次快照', { tone: 'info' })
  }
}

function go(path: string, isTab = false): void {
  if (isTab) platform.router.switchTab(path)
  else platform.router.to(path)
}

function onTab(id: string): void {
  if (id === 'mine') return
  if (id === 'pool') platform.router.switchTab('/pages/pool/index')
  else if (id === 'collection') platform.router.switchTab('/pages/collection/index')
  else if (id === 'bag') platform.router.switchTab('/pages/collection/bag')
}

function onPCNav(id: string): void {
  const map: Record<string, string> = {
    pool: '/pages/pool/index',
    collection: '/pages/collection/index',
    bag: '/pages/collection/bag',
    history: '/pages/history/index',
    shop: '/pages/resource/shop',
    news: '/pages/resource/news',
    odds: '/pages/compliance/odds',
    mine: '/pages/mine/index',
  }
  const target = map[id]
  if (target) platform.router.to(target)
}

onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.mine {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding-bottom: var(--space-4);
}

/* ===== ① 圣域通行证一体卡（顶部身份 + 底部四格资产坞） ===== */
.mine__passport {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 0;
  border-radius: var(--radius-xl);
  border: var(--border-hairline) solid var(--line-2);
  background:
    radial-gradient(80% 70% at 15% 0%, var(--rarity-5-soft), transparent 70%),
    var(--grad-banner);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.mine__sky {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: .36;
  pointer-events: none;
}
.mine__heading {
  position: relative;
  margin: var(--space-5) var(--space-5) 0;
  color: var(--accent-3);
  font: 700 clamp(30px, 5vw, 50px)/1.2 "Songti SC", SimSun, serif;
}

.mine__passport-top {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3-5);
  padding: var(--space-5) var(--space-4) var(--space-4);
}

.mine__avatar-wrap {
  position: relative;
  flex: none;
}

.mine__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 62px;
  height: 62px;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  box-shadow: var(--glow);
}

.mine__avatar-ring {
  position: absolute;
  inset: -4px;
  border-radius: var(--radius-pill);
  border: var(--border-hairline) dashed var(--rarity-5);
  opacity: 0.65;
  pointer-events: none;
}

.mine__avatar-text {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
}

.mine__identity {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  min-width: 0;
}

.mine__name-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.mine__nickname {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  line-height: var(--lh-tight);
}

.mine__tags-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1-5);
}

.mine__meta-pill {
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line-2);
}

.mine__meta-pill-text {
  font-size: var(--fx-2xs);
  font-weight: var(--fw-semibold);
  color: var(--text-2);
}

.mine__phone {
  font-size: var(--fx-xs);
}

.mine__quick-btns {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1-5);
  flex: none;
}

.mine__icon-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-0);
  min-width: 44px;
  height: 44px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-md);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.mine__icon-btn:active {
  transform: scale(0.95);
}

.mine__icon-btn-sym {
  font-size: var(--fx-sm);
  color: var(--accent);
  line-height: 1;
}

.mine__icon-btn-txt {
  font-size: var(--fx-2xs);
  color: var(--text-2);
  white-space: nowrap;
}

/* 通行证底部：一体化四栏资产坞 */
.mine__wallet-dock {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  padding: var(--space-3) var(--space-2);
  background: var(--bg-1);
  border-top: var(--border-hairline) solid var(--line);
}

.mine__wallet-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-0-5);
  padding: var(--space-1) 0;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.mine__wallet-item:active {
  transform: scale(0.96);
}

.mine__wallet-sep {
  width: 1px;
  height: 28px;
  background: var(--line);
  flex: none;
}

.mine__wallet-val {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  line-height: 1.15;
}

.mine__wallet-val--accent {
  color: var(--rarity-5);
}

.mine__wallet-val--free {
  color: var(--accent);
}

.mine__wallet-lbl {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

/* ===== ② 高频金刚区（4 宫格） ===== */
.mine__shortcuts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2);
  padding: var(--space-3-5) var(--space-2-5);
  border-radius: var(--radius-xl);
}

.mine__shortcut {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-1);
  padding: var(--space-1-5) var(--space-1);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.mine__shortcut:active {
  transform: scale(0.96);
  background: var(--bg-hover);
}

.mine__shortcut-orb {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-lg);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 2px;
  border: var(--border-hairline) solid var(--line-2);
}

.mine__shortcut-orb--gold {
  background: var(--rarity-5-soft);
  border-color: var(--rarity-5);
}

.mine__shortcut-orb--accent {
  background: var(--accent-soft);
  border-color: var(--line-2);
}

.mine__shortcut-orb--purple {
  background: var(--rarity-4-soft);
  border-color: var(--rarity-4);
}

.mine__shortcut-orb--info {
  background: var(--info-soft);
  border-color: var(--line-2);
}

.mine__shortcut-ico {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.mine__shortcut-orb--gold .mine__shortcut-ico {
  color: var(--rarity-5);
}

.mine__shortcut-orb--accent .mine__shortcut-ico {
  color: var(--accent);
}

.mine__shortcut-orb--purple .mine__shortcut-ico {
  color: var(--rarity-4);
}

.mine__shortcut-title {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
  white-space: nowrap;
}

.mine__shortcut-sub {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

/* ===== ③ 战绩与保底合并仪表盘 + 分组服务菜单 ===== */
.mine__main-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.mine__dashboard {
  display: flex;
  flex-direction: column;
  gap: var(--space-3-5);
  padding: var(--space-4);
  border-radius: var(--radius-xl);
}

.mine__card-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.mine__card-head--menu {
  padding: var(--space-3-5) var(--space-4) var(--space-2);
  border-bottom: var(--border-hairline) solid var(--line);
}

.mine__card-title-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
}

.mine__card-bar {
  width: 4px;
  height: 15px;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
}

.mine__card-title {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.mine__card-more {
  padding: var(--space-0-5) var(--space-2-5);
  border-radius: var(--radius-pill);
  background: var(--bg-input);
  border: var(--border-hairline) solid var(--line);
  cursor: pointer;
}

.mine__card-more-text {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--accent);
  white-space: nowrap;
}

/* 统计区：2×2 网格（不再是一条三格里挤四组数字），每格是同一种"小仪表" */
.mine__kpi-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
}

.mine__kpi {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--bg-1);
  border: var(--border-hairline) solid var(--line);
}

.mine__kpi--ssr {
  background: linear-gradient(180deg, var(--rarity-5-soft) 0%, var(--bg-1) 85%);
  border-color: var(--rarity-5);
}

.mine__kpi-lbl {
  font-size: var(--fx-2xs);
  color: var(--text-3);
  white-space: nowrap;
}

.mine__kpi-val {
  font-size: var(--fx-xl);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.mine__kpi-val--ssr {
  color: var(--rarity-5);
}

.mine__pity {
  display: flex;
  flex-direction: column;
  gap: var(--space-2-5);
}

.mine__pity-empty {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: var(--bg-1);
  text-align: center;
}

.mine__menus {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.mine__menu-card {
  display: flex;
  flex-direction: column;
  padding: 0;
  border-radius: var(--radius-xl);
  overflow: hidden;
}

.mine__menu-list {
  display: flex;
  flex-direction: column;
}

/* 桌面端：上方通行证 + 金刚区，下方左右双栏（左：战绩与保底仪表盘；右：双组菜单卡片） */
@include bp.up(md) {
  .mine {
    gap: var(--space-5);
  }

  .mine__passport-top {
    padding: var(--space-6) var(--space-6) var(--space-5);
  }

  .mine__wallet-dock {
    padding: var(--space-3-5) var(--space-4);
  }

  .mine__main-grid {
    display: grid;
    grid-template-columns: 1.05fr 0.95fr;
    gap: var(--space-5);
    align-items: start;
  }
}

/* 窄屏：主题/设置两个快捷入口隐藏 —— 顶部导航有"设置"、下方菜单有"主题外观"，
   保留它们只会把昵称/徽章/UID 挤成逐字换行 */
@include bp.down(sm) {
  .mine__passport-top {
    flex-wrap: wrap;
    row-gap: var(--space-2);
  }

  .mine__quick-btns {
    display: none;
  }
}

@media (hover: hover) {
  .mine__shortcut:hover {
    background: var(--bg-hover);
    transform: translateY(-2px);
  }

  .mine__icon-btn:hover {
    border-color: var(--accent);
  }
}
/* 触控端：页面内所有按钮（展开保底组等）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
