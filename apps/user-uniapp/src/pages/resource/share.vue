<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="分享" :back="true" @back="back" />
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          :empty-text="emptyText"
          empty-action-text="重新加载"
          @retry="load"
        >
          <view v-if="card" class="share">
            <!-- 分享卡本体：卡面 + 稀有度 + 用户信息 + 码位，这一块是"作品感"的落点 -->
            <view class="share__card">
              <view class="share__card-top">
                <view class="share__brand">
                  <text class="share__brand-mark" aria-hidden="true">✦</text>
                  <text class="share__brand-name">AICAR 圣域</text>
                </view>
                <text class="share__brand-tag">分享卡</text>
              </view>

              <view class="share__card-body">
                <aichar-card-art
                  :image="card.shareImageUrl"
                  :alt="card.title"
                  :rarity="rarity"
                  :card-style="cardStyle"
                  :color="cardColor"
                  size="lg"
                  :show-stars="false"
                />

                <view class="share__info">
                  <view class="share__tags">
                    <aichar-rarity-badge v-if="rarity" :rarity="rarity" variant="label" />
                    <text v-if="series" class="share__series">{{ series }}</text>
                  </view>

                  <text class="share__title">{{ card.title }}</text>
                  <text v-if="card.desc" class="share__desc">{{ card.desc }}</text>

                  <view v-if="nickname" class="share__user">
                    <view class="share__avatar" aria-hidden="true">
                      <text class="share__avatar-text">{{ userInitial }}</text>
                    </view>
                    <view class="share__user-main">
                      <text class="share__user-name">{{ nickname }}</text>
                      <text v-if="uid" class="share__user-uid num">UID {{ uid }}</text>
                    </view>
                  </view>
                </view>
              </view>

              <view class="share__card-foot">
                <view class="share__qr" aria-hidden="true">
                  <text class="share__qr-text">小程序码</text>
                </view>
                <view class="share__foot-main">
                  <text class="share__foot-title">扫码进入《AICAR 圣域》</text>
                  <text class="share__foot-note">小程序码接入后显示；当前可复制下方文案分享</text>
                </view>
              </view>
            </view>

            <!-- 分享文案：可选中/长按复制，是所有平台的最终兜底路径 -->
            <view class="share__text">
              <text class="share__text-label">分享文案</text>
              <text class="share__text-body" :selectable="true">{{ shareText }}</text>
            </view>

            <view class="share__actions">
              <aichar-button
                type="primary"
                block
                :loading="busy === 'share'"
                :disabled="busy !== ''"
                :label="canShare ? '分享给好友' : '复制文案（当前端不支持系统分享）'"
                @click="handleShare"
              />
              <aichar-button
                type="ghost"
                block
                :loading="busy === 'copy'"
                :disabled="busy !== ''"
                label="复制文案"
                @click="handleCopy"
              />
              <aichar-button type="ghost" block label="查看这张卡" @click="openCard" />
            </view>

            <!-- 能力位说明：iOS/浏览器不支持系统分享时，把降级路径说清楚，而不是只少一个按钮 -->
            <text v-if="!canShare" class="share__hint">
              当前端（{{ platformName }}）不支持系统分享，已提供"复制文案"路径；粘贴后即可发送给好友。
            </text>
            <text v-else class="share__hint">
              分享会调用系统分享面板；若取消或平台拒绝，会自动退回复制文案。
            </text>
          </view>
        </aichar-async-state>

        <!-- 缺参/卡片不存在时的实路出口：空态动作是"重试"，这里补一条明确去向 -->
        <view v-if="asyncState === 'empty' || asyncState === 'error'" class="share__fallback">
          <aichar-button type="ghost" block label="去图鉴看看" @click="openCollection" />
          <aichar-button type="ghost" block label="返回上一页" @click="back" />
        </view>
      </view>
    </view>
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 29 · 分享卡片（02 §1.7 resource/share，分包 resource）
 *
 * 数据链：U29 `fetchShareCard(cardId)` → `{ cardId, shareImageUrl, miniProgramCodeUrl, sharePath, title, desc }`
 *        cardId 来自路由参数（结果页/卡牌详情页跳转时带上）。
 *
 * ★ 分享卡要"像作品"才能被转发，所以卡片里额外补了两类**只读展示**信息：
 *   1. 稀有度 / 系列 / 卡面配色：U29 契约里没有，best-effort 取 U13；
 *   2. 用户身份（昵称 / UID）：优先用本地登录态，未登录态再 best-effort 取 U30。
 *   两者都是**可选增强**：任一失败就退化为"没有这一行"，绝不把页面拖成错误态。
 *
 * 三端分享的**唯一出口**是 `getPlatform().share`（平台适配器），页面不碰 uni 运行时 API 与 navigator：
 *  - 支持系统分享 → 唤起分享面板，返回 `shared`；
 *  - 不支持/被拒 → 适配器写剪贴板，返回 `copied`；
 *  - 剪贴板也不可用 → 返回 `unsupported`，此时页面把可选中文案交给用户手动复制。
 *
 * ★ 降级不靠"隐藏按钮"：按钮始终存在，能力位只改变按钮文案与提示语的措辞，
 *   并把 `share()` 的真实返回值翻译成 Toast —— 不谎报"已分享/已复制"。
 *
 * ★ `miniProgramCodeUrl` 本页未渲染：mock 返回空串，且裸 `<image :src>` 会被
 *   `aichar/no-direct-card-art` 拦（卡面/图片必须走统一外壳）。需要小程序码时给 ui 包补一个
 *   ImageBox 原子后再接，不在本页绕过规则 —— 所以这里只画一个标注清楚的码位占位块。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { fetchCardDetail, fetchProfile, fetchShareCard, type CardDetail, type ShareCard } from '@/api'
import { bindRouteQueryReload, readRouteQuery } from '@/composables/useRouteQuery'
import { useTheme } from '@/composables/useTheme'
import { useUserStore } from '@/stores/user'

type BusyAction = '' | 'share' | 'copy'

const platform = getPlatform()
const { rootClass } = useTheme()
const user = useUserStore()

const cardId = ref<string>('')
const card = ref<ShareCard | null>(null)
const cardDetail = ref<CardDetail | null>(null)
const profileNickname = ref<string>('')
const profileUid = ref<string>('')
const loading = ref<boolean>(true)
const errorText = ref<string>('')
const busy = ref<BusyAction>('')

/** 端名只用于"为什么不支持分享"的说明文案，不参与任何分支判断 */
const PLATFORM_LABEL: Record<string, string> = {
  h5: 'H5 浏览器',
  'mp-weixin': '微信小程序',
  app: 'App',
}

/** 能力位：只有 true 时才可能走系统分享面板 */
const canShare = computed<boolean>(() => platform.capabilities.canShare)
const platformName = computed<string>(() => PLATFORM_LABEL[platform.capabilities.name] ?? platform.capabilities.name)

/** 卡面增强信息（取不到就保持 undefined，由 CardArt 自己降级） */
const rarity = computed(() => cardDetail.value?.card.rarity)
const cardStyle = computed(() => cardDetail.value?.card.style)
const cardColor = computed<string>(() => cardDetail.value?.card.color ?? '')
const series = computed<string>(() => cardDetail.value?.card.series ?? '')

/** 分享卡上的用户身份：本地登录态优先，缺失时用 U30 补齐 */
const nickname = computed<string>(() => user.nickname || profileNickname.value)
const uid = computed<string>(() => user.uid || profileUid.value)
const userInitial = computed<string>(() => {
  const name = nickname.value
  return name ? (Array.from(name)[0] ?? '') : ''
})

/** 缺参优先判 empty（不是 error）：没带参数不是网络问题 */
const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (!cardId.value) return 'empty'
  if (errorText.value) return 'error'
  if (loading.value) return 'loading'
  return card.value ? 'ready' : 'empty'
})

const emptyText = computed<string>(() =>
  cardId.value ? '这张卡暂时无法生成分享卡片' : '缺少卡牌参数，请从卡牌详情或抽卡结果页进入',
)

/** 与平台适配器复制的内容保持一致：标题 + 描述 + 落地路径 */
const shareText = computed<string>(() => {
  const current = card.value
  if (!current) return ''
  return [current.title, current.desc, current.sharePath].filter((part) => Boolean(part)).join('\n')
})

/**
 * 可选增强（U13 稀有度 / U30 用户身份）。
 * 用 `.catch(() => null)` 把失败收敛成 null：分享卡本身加载成功后，
 * 增强信息缺失不该让整页变成错误态（用户此时只是想分享）。
 */
async function loadEnrichment(id: string): Promise<void> {
  const [detail, profile] = await Promise.all([
    fetchCardDetail(id).catch(() => null),
    fetchProfile().catch(() => null),
  ])
  cardDetail.value = detail
  if (profile) {
    profileNickname.value = profile.nickname
    profileUid.value = profile.uid
  }
}

async function load(): Promise<void> {
  cardId.value = readRouteQuery().cardId ?? ''
  errorText.value = ''
  cardDetail.value = null
  if (!cardId.value) {
    loading.value = false
    return
  }
  loading.value = true
  try {
    card.value = await fetchShareCard(cardId.value)
  } catch (err) {
    card.value = null
    errorText.value = err instanceof Error && err.message ? err.message : '加载分享卡片失败'
    loading.value = false
    return
  }
  await loadEnrichment(cardId.value)
  loading.value = false
}

/** 把适配器的真实结果翻译成反馈，不做乐观 toast */
function toastResult(result: 'shared' | 'copied' | 'unsupported'): void {
  if (result === 'shared') {
    platform.toast.show('已唤起系统分享', { tone: 'success' })
    return
  }
  if (result === 'copied') {
    platform.toast.show('文案已复制，粘贴后即可发给好友', { tone: 'success' })
    return
  }
  platform.toast.show('当前端不支持分享与复制，请长按上方文案手动复制', { tone: 'error' })
}

async function handleShare(): Promise<void> {
  const current = card.value
  if (!current || busy.value !== '') return
  busy.value = 'share'
  try {
    /*
     * 能力位为 false 时不去调"注定打不开"的系统分享面板，直接降解为复制；
     * 按钮文案已经写明"当前端不支持系统分享"，所以这里不再叠一条说明 toast
     * （Toast 是单条覆盖式的，前一条会被后一条立刻顶掉，用户反而看不清结果）。
     */
    if (!canShare.value) {
      toastResult(await platform.share.share({ title: current.title, path: current.sharePath }))
      return
    }
    toastResult(
      await platform.share.share({
        title: current.title,
        path: current.sharePath,
        imageUrl: current.shareImageUrl ? current.shareImageUrl : undefined,
      }),
    )
  } finally {
    busy.value = ''
  }
}

async function handleCopy(): Promise<void> {
  const current = card.value
  if (!current || busy.value !== '') return
  busy.value = 'copy'
  try {
    // 平台层没有独立的剪贴板适配器：`share()` 在"无系统分享/被拒"时会写剪贴板。
    // H5 上若浏览器支持 navigator.share，此按钮可能先弹分享面板 —— 因此这里按真实返回结果反馈，
    // toast 会明确是"已唤起分享"还是"已复制"，不假装一定复制成功。
    toastResult(await platform.share.share({ title: current.title, path: current.sharePath }))
  } finally {
    busy.value = ''
  }
}

function openCard(): void {
  const current = card.value
  platform.router.to(`/pages/collection/detail?cardId=${encodeURIComponent(current?.cardId ?? cardId.value)}`)
}

function openCollection(): void {
  platform.router.switchTab('/pages/collection/index')
}

function back(): void {
  platform.router.back()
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

bindRouteQueryReload(() => { void load() })
onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.share {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

/* 分享卡：整页唯一 H3 强调层（渐变底 + 主色描边），其余都是中性面板 */
.share__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3-5);
  background: var(--grad-banner);
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.share__card-top {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.share__brand {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-1-5);
  min-width: 0;
}

.share__brand-mark {
  font-size: var(--fx-sm);
  line-height: 1;
  color: var(--accent);
}

.share__brand-name {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  letter-spacing: 0.04em;
  color: var(--text-1);
}

.share__brand-tag {
  flex: none;
  padding: var(--space-0) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  border: var(--border-hairline) solid var(--line-2);
  font-size: var(--fx-2xs);
  font-weight: var(--fw-bold);
  color: var(--accent);
}

.share__card-body {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: var(--space-4);
}

.share__info {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-2);
}

.share__tags {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.share__series {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

.share__title {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  line-height: var(--lh-tight);
  color: var(--text-1);
}

.share__desc {
  font-size: var(--fx-sm);
  line-height: var(--lh-base);
  color: var(--text-2);
}

/* 用户身份条：头像 + 昵称 + UID，告诉转发对象"这是谁在分享" */
.share__user {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  margin-top: auto;
  padding-top: var(--space-2);
  border-top: var(--border-hairline) solid var(--line);
}

.share__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--grad-btn);
  box-shadow: var(--shadow-sm);
}

.share__avatar-text {
  font-size: var(--fx-sm);
  font-weight: var(--fw-bold);
  color: var(--text-inv);
}

.share__user-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-0);
  min-width: 0;
}

.share__user-name {
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.share__user-uid {
  font-size: var(--fx-2xs);
  color: var(--text-3);
}

/* 码位：暂时只有占位框（见文件头注释第 3 条），但把"这里会有什么"写清楚 */
.share__card-foot {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: var(--border-hairline) solid var(--line);
}

.share__qr {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  flex: none;
  border-radius: var(--radius-sm);
  background: var(--bg-input);
  border: var(--border-hairline) dashed var(--line-2);
}

.share__qr-text {
  font-size: var(--fx-2xs);
  line-height: var(--lh-tight);
  color: var(--text-3);
  text-align: center;
  white-space: nowrap;
}

.share__foot-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: var(--space-0);
}

.share__foot-title {
  font-size: var(--fx-xs);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.share__foot-note {
  font-size: var(--fx-2xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.share__text {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-md);
  background: var(--bg-card);
}

.share__text-label {
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.share__text-body {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-1);
  word-break: break-all;
  white-space: pre-line;
}

.share__actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.share__hint {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.share__fallback {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

/* 桌面：卡片内左右留白更充裕；移动端给文案更多横向空间（卡面缩小一档） */
@include bp.up(md) {
  .share__card {
    padding: var(--space-5);
    gap: var(--space-4);
  }
}

@include bp.down(sm) {
  .share__card-body :deep(.aichar-art--lg) {
    --art-w: 116px;
    --art-h: 158px;
  }
}
/* 触控端：页面内所有按钮（分享 / 复制 / 查看）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
