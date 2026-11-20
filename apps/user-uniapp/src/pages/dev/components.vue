<template>
  <view class="page-root" :class="rootClass">
    <!-- 移动端导航（桌面自动隐藏，改由 PCNav 承载） -->
    <aichar-nav-bar title="组件预览 · 14 个基座" :back="false" right-slot="7 主题" @right="onToast('切换主题在下方')" />

    <!-- 桌面导航（仅 ≥1024 渲染） -->
    <aichar-pc-nav current="pool" @change="onPCNav" />

    <view class="page-body has-tabbar">
      <view class="page-content">
        <!-- ================= 0. 运行时信息（证明 platform 层探测生效） ================= -->
        <view class="page-section">
          <aichar-section-title title="运行时探测" sub="业务代码零 条件编译，全部来自 @aichar/platform" />
          <view class="surface info-card">
            <view class="row-between hairline-b info-row">
              <text class="t-sm dim">平台</text>
              <text class="t-sm num">{{ runtime.platform }}</text>
            </view>
            <view class="row-between hairline-b info-row">
              <text class="t-sm dim">系统</text>
              <text class="t-sm num">{{ runtime.os }}</text>
            </view>
            <view class="row-between hairline-b info-row">
              <text class="t-sm dim">断点 / 内容宽</text>
              <text class="t-sm num">{{ runtime.breakpoint }} · {{ runtime.contentWidth }}px</text>
            </view>
            <view class="row-between info-row">
              <text class="t-sm dim">支付能力</text>
              <text class="t-sm num">
                免费={{ runtime.pay.free }} 券={{ runtime.pay.ticket }} 钻石={{ runtime.pay.diamond }}
              </text>
            </view>
          </view>
        </view>

        <!-- ================= 1. 主题切换 ================= -->
        <view class="page-section">
          <aichar-section-title title="主题切换" :sub="`当前：${themeLabel}（${themeId}）`" />
          <view class="row wrap">
            <aichar-chip
              v-for="item in themes"
              :key="item.id"
              :label="item.label"
              :active="item.id === themeId"
              @click="setTheme(item.id)"
            />
          </view>
          <view class="row wrap">
            <aichar-button type="ghost" size="sm" :label="reduceMotion ? '减少动效：开' : '减少动效：关'" @click="toggleMotion" />
            <aichar-button type="ghost" size="sm" label="恢复默认主题" @click="setTheme('goldcloth')" />
          </view>
          <text class="t-xs">
            说明：切换只改变根 view 的 class（theme-xxx），组件样式全部走 CSS 变量，没有任何 .theme-x .btn 覆盖规则。
          </text>
        </view>

        <!-- ================= 2. Button ================= -->
        <view class="page-section">
          <aichar-section-title title="Button" sub="type × size × block / disabled / loading" />
          <view class="row wrap">
            <aichar-button type="primary" size="sm" label="主按钮 sm" @click="onToast('primary sm')" />
            <aichar-button type="primary" size="md" label="主按钮 md" @click="onToast('primary md')" />
            <aichar-button type="primary" size="lg" label="主按钮 lg" @click="onToast('primary lg')" />
          </view>
          <view class="row wrap">
            <aichar-button type="ghost" size="md" label="次按钮" @click="onToast('ghost')" />
            <aichar-button type="danger" size="md" label="危险按钮" @click="onToast('danger')" />
            <aichar-button type="ghost" size="md" icon="◇" label="带图标" @click="onToast('icon')" />
          </view>
          <view class="row wrap">
            <aichar-button type="primary" size="md" :disabled="true" label="禁用" />
            <aichar-button type="primary" size="md" :loading="true" label="加载中" />
            <aichar-button type="ghost" size="md" :haptic="false" label="关闭震动" @click="onToast('no haptic')" />
          </view>
          <aichar-button type="primary" size="md" :block="true" label="整行按钮（block）" @click="onToast('block')" />
        </view>

        <!-- ================= 3. Tag ================= -->
        <view class="page-section">
          <aichar-section-title title="Tag" sub="new / up / limited / info × sm / md" />
          <view class="row wrap">
            <aichar-tag text="NEW" tone="new" size="sm" />
            <aichar-tag text="UP" tone="up" size="sm" />
            <aichar-tag text="限定" tone="limited" size="sm" />
            <aichar-tag text="信息" tone="info" size="sm" />
          </view>
          <view class="row wrap">
            <aichar-tag text="NEW" tone="new" size="md" />
            <aichar-tag text="UP" tone="up" size="md" />
            <aichar-tag text="限定" tone="limited" size="md" />
            <aichar-tag text="信息" tone="info" size="md" />
          </view>
        </view>

        <!-- ================= 4. Chip ================= -->
        <view class="page-section">
          <aichar-section-title title="Chip" sub="钱包条与筛选条共用；只认 label/value/active" />
          <view class="row wrap">
            <aichar-chip label="钻石" :value="12800" icon="◆" />
            <aichar-chip label="抽卡券" :value="12" icon="▤" />
            <aichar-chip label="免费" :value="1" icon="✧" />
          </view>
          <view class="row wrap">
            <aichar-chip
              v-for="f in filters"
              :key="f"
              :label="f"
              :active="activeFilter === f"
              @click="activeFilter = f"
            />
            <aichar-chip label="禁选项" :disabled="true" @click="onToast('不应出现')" />
          </view>
        </view>

        <!-- ================= 5. SectionTitle ================= -->
        <view class="page-section">
          <aichar-section-title title="SectionTitle" sub="标题 + 副标题 + 更多（原型里出现 22 次）" more="更多 ›" @more="onToast('点了更多')" />
          <aichar-section-title title="只有标题" />
        </view>

        <!-- ================= 6. EmptyState ================= -->
        <view class="page-section">
          <aichar-section-title title="EmptyState" sub="空态必须给下一步动作" />
          <view class="surface">
            <aichar-empty-state icon="◇" text="还没有抽过卡" action-text="去卡池看看" @action="onToast('跳转卡池')" />
          </view>
        </view>

        <!-- ================= 7. AsyncState ================= -->
        <view class="page-section">
          <aichar-section-title title="AsyncState" sub="loading / empty / error / ready 四态齐全" />
          <view class="row wrap">
            <aichar-chip
              v-for="s in asyncStates"
              :key="s"
              :label="s"
              :active="asyncState === s"
              @click="asyncState = s"
            />
          </view>
          <view class="surface">
            <aichar-async-state
              :state="asyncState"
              error="网络开小差了（演示用）"
              empty-text="这个卡池没有可展示的卡片"
              empty-action-text="刷新试试"
              @retry="onRetry"
            >
              <view class="ready-box">
                <text class="t-base">ready 态：这里放真实内容（插槽）</text>
                <text class="t-xs">页面不允许只写成功态，四态必须都在。</text>
              </view>
            </aichar-async-state>
          </view>
        </view>

        <!-- ================= 8. SafeArea ================= -->
        <view class="page-section">
          <aichar-section-title title="SafeArea" sub="安全区统一在 platform/layout 里算，页面不手写" />
          <view class="surface safe-demo">
            <text class="t-xs">safeTop = {{ runtime.safeTop }}px / safeBottom = {{ runtime.safeBottom }}px</text>
            <aichar-safe-area :top="true" :bottom="true">
              <view class="safe-inner">
                <text class="t-sm">这段内容被 SafeArea 包住（top + bottom）</text>
              </view>
            </aichar-safe-area>
          </view>
        </view>

        <!-- ================= 9. ScrollContainer ================= -->
        <view class="page-section">
          <aichar-section-title title="ScrollContainer" sub="小程序用 scroll-view；H5/App 用普通滚动容器" />
          <view class="surface scroll-demo">
            <aichar-scroll-container height="180px" :refresher="true" :load-more="true" @refresh="onRefresh" @loadmore="onLoadMore">
              <view v-for="n in scrollItems" :key="n" class="scroll-item hairline-b">
                <text class="t-sm">列表项 {{ n }}</text>
                <text class="t-xs dim">下拉刷新 / 触底加载</text>
              </view>
            </aichar-scroll-container>
          </view>
          <text class="t-xs">刷新 {{ refreshCount }} 次 · 加载更多 {{ loadMoreCount }} 次</text>
        </view>

        <!-- ================= 10. Toast ================= -->
        <view class="page-section">
          <aichar-section-title title="Toast" sub="受控用法 + 全局 platform.toast.show()" />
          <view class="row wrap">
            <aichar-button type="ghost" size="sm" label="info" @click="onToast('普通提示')" />
            <aichar-button type="ghost" size="sm" label="success" @click="onToast('操作成功', 'success')" />
            <aichar-button type="ghost" size="sm" label="error" @click="onToast('操作失败', 'error')" />
            <aichar-button type="ghost" size="sm" label="受控 Toast" @click="controlledMsg = '这是受控 Toast（1.6s）'" />
          </view>
          <aichar-toast :message="controlledMsg" :duration="1600" @close="controlledMsg = ''" />
        </view>

        <!-- ================= 11. Modal ================= -->
        <view class="page-section">
          <aichar-section-title title="Modal" sub="center / bottom；H5 支持 Esc，小程序 catchtouchmove" />
          <view class="row wrap">
            <aichar-button type="ghost" size="sm" label="居中弹窗" @click="openModal('center')" />
            <aichar-button type="ghost" size="sm" label="底部弹层" @click="openModal('bottom')" />
          </view>
          <aichar-modal v-model:visible="modalVisible" :position="modalPosition" @close="modalVisible = false">
            <view class="col modal-body">
              <text class="t-lg">这是一个 {{ modalPosition }} 弹窗</text>
              <text class="t-sm">点遮罩关闭；position="bottom" 时贴底展示。</text>
              <aichar-button type="primary" size="md" :block="true" label="知道了" @click="modalVisible = false" />
            </view>
          </aichar-modal>
        </view>

        <!-- ================= 12. ConfirmModal ================= -->
        <view class="page-section">
          <aichar-section-title
            title="ConfirmModal"
            sub="带 payType 的按钮按支付能力矩阵过滤（不渲染 = DOM 不存在）"
          />
          <view class="row wrap">
            <aichar-button type="primary" size="md" label="打开支付确认弹窗" @click="confirmVisible = true" />
          </view>
          <aichar-confirm-modal
            v-model:visible="confirmVisible"
            title="抽取 10 次"
            desc="消耗抽卡券 ×10，确认后立即扣除。"
            cost-text="本次消耗：抽卡券 ×10"
            :actions="confirmActions"
            @action="onConfirmAction"
            @close="confirmVisible = false"
          />
        </view>

        <!-- ================= 13. 支付能力矩阵（纯函数，mock/服务端复用同一份） ================= -->
        <view class="page-section">
          <aichar-section-title title="支付能力矩阵" sub="resolvePayCapabilities 的唯一实现" />
          <view class="surface">
            <view v-for="row in payMatrix" :key="row.key" class="row-between hairline-b info-row">
              <text class="t-sm dim">{{ row.label }}</text>
              <text class="t-sm num">
                免费={{ row.cap.free }} 券={{ row.cap.ticket }} 钻石={{ row.cap.diamond }}
              </text>
            </view>
          </view>
          <text class="t-xs">iOS 小程序必须 diamond=false：微信规则禁止 iOS 端虚拟支付，按钮不渲染、服务端再拦一次 30011。</text>
        </view>

        <!-- ================= 14. TabBar（H5/App 自绘；小程序原生不渲染） ================= -->
        <view class="page-section">
          <aichar-section-title title="TabBar" sub="4 项：卡池 / 图鉴 / 背包 / 我的（本页底部即真实渲染）" />
          <view class="row wrap">
            <aichar-chip
              v-for="tab in tabItems"
              :key="tab.id"
              :label="tab.label"
              :value="tab.id"
              :active="tab.id === tabCurrent"
              @click="onTabChange(tab.id)"
            />
          </view>
          <text class="t-xs">当前 tab：{{ tabCurrent }}（TabBar 是 position:fixed，贴着页面底部展示）</text>
        </view>

        <!-- ================= C1. RarityBadge ================= -->
        <view class="page-section">
          <aichar-section-title title="RarityBadge" sub="dots / label 两个变体，颜色只来自 --rarity-*" />
          <view class="row wrap">
            <aichar-rarity-badge :rarity="3" variant="dots" />
            <aichar-rarity-badge :rarity="4" variant="dots" :show-text="true" />
            <aichar-rarity-badge :rarity="5" variant="dots" :show-text="true" />
          </view>
          <view class="row wrap">
            <aichar-rarity-badge :rarity="3" variant="label" />
            <aichar-rarity-badge :rarity="4" variant="label" />
            <aichar-rarity-badge :rarity="5" variant="label" />
          </view>
        </view>

        <!-- ================= C2. CardPlaceholder（7 种纹样） ================= -->
        <view class="page-section">
          <aichar-section-title title="CardPlaceholder" sub="抽象几何 · 7 种 style · 零网络请求 · 无题材轮廓" />
          <view class="row wrap">
            <view v-for="styleName in cardStyles" :key="styleName" class="demo-cell">
              <aichar-card-placeholder :card-style="styleName" color="" :rarity="4" size="sm" :caption="styleName.slice(0, 1)" />
              <text class="t-xs dim">{{ styleName }}</text>
            </view>
          </view>
          <view class="row wrap">
            <aichar-card-placeholder :card-style="'gold'" color="" :rarity="3" size="sm" />
            <aichar-card-placeholder :card-style="'gold'" color="" :rarity="4" size="md" />
            <aichar-card-placeholder :card-style="'gold'" color="" :rarity="5" size="lg" />
          </view>
        </view>

        <!-- ================= C3. CardArt（有图/无图降级） ================= -->
        <view class="page-section">
          <aichar-section-title title="CardArt" sub="image 为空 → 回退 Placeholder；error 一次即永久降级" />
          <view class="row wrap">
            <aichar-card-art :image="''" :card-style="'sea'" color="" :rarity="5" size="md" :show-new="true" alt="无图示例" />
            <aichar-card-art
              image="https://invalid.example/not-found.png"
              :card-style="'sea'"
              color=""
              :rarity="4"
              size="md"
              alt="加载失败示例"
            />
          </view>
          <text class="t-xs">两个样例都应为占位卡面（第二个走的是"加载失败降级"，不会重试）。</text>
        </view>

        <!-- ================= C4. CardFace（已获得 / 剪影） ================= -->
        <view class="page-section">
          <aichar-section-title title="CardFace" sub="owned=true 正常态；owned=false 剪影（未获得）" />
          <view class="row wrap">
            <aichar-card-face :card="demoCard" :owned="true" :count="3" :new-flag="true" size="sm" />
            <aichar-card-face :card="demoCard" :owned="false" size="sm" />
            <aichar-card-face :card="demoUpCard" :owned="true" size="md" />
          </view>
        </view>

        <!-- ================= C5. PityBar ================= -->
        <view class="page-section">
          <aichar-section-title title="PityBar" sub="5 星硬保底 + 每 10 抽必出 SR + 下次 5 星必为 UP" />
          <aichar-pity-bar :pity="demoPityNormal" pool-name="演示池" />
          <aichar-pity-bar :pity="demoPityUpReady" pool-name="演示池（大保底就绪）" />
        </view>
        <!-- 组件清单自检：A+B 组 14 个 + C 组 5 个，本页全部渲染过 -->
        <view class="page-section">
          <aichar-section-title
            title="组件清单"
            :sub="`A+B 组 ${componentCount} 个 · C 组 ${cardComponentCount} 个`"
          />
          <view class="row wrap">
            <aichar-tag v-for="name in componentNames" :key="name" :text="name" tone="info" size="sm" />
            <aichar-tag v-for="name in cardComponentNames" :key="name" :text="name" tone="limited" size="sm" />
          </view>
        </view>
      </view>
    </view>

    <!-- 底部 tab（移动端；小程序原生 tabBar 时不渲染） -->
    <aichar-tab-bar :current="tabCurrent" @change="onTabChange" />
  </view>
</template>

<script setup lang="ts">
/**
 * 组件预览页（S2 验收物，02 §2 + §6）
 *
 * 目标：14 个基座组件在 **7 套主题** 下都能肉眼验收，且能证明三件事——
 *  1. 主题切换只换根 view class，没有任何组件级主题覆盖
 *  2. 平台差异全部来自 @aichar/platform（页面里零 条件编译、零 uni.xxx）
 *  3. 支付能力矩阵（iOS 小程序无钻石）在这里可见、可验证
 *
 * 路由：`pages/dev/components`（H5 打开 /#/pages/dev/components）
 * 该页只在开发期使用，09 §6 的生产路由清单里不含它（已在 pages.json 注释说明）。
 */
import { computed, reactive, ref } from 'vue'
import {
  BASE_COMPONENTS,
  CARD_COMPONENTS,
  type ConfirmAction,
} from '@aichar/ui'
import { getPlatform, getPayCapabilities } from '@aichar/platform'
import { PAY_TYPE } from '@aichar/shared/types'
import { resolvePayCapabilities } from '@aichar/shared/domain'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { themeId, themeLabel, rootClass, themes, reduceMotion, setTheme, setReduceMotion } = useTheme()

const componentNames = BASE_COMPONENTS
const componentCount = BASE_COMPONENTS.length
const cardComponentNames = CARD_COMPONENTS
const cardComponentCount = CARD_COMPONENTS.length

// ---------------------------------------------------------------------------
// C 组演示数据（仅预览页使用：这是"组件的形状样例"，不是业务数据；
// 业务页面的卡池/卡牌/保底一律来自 api-mock，见 pages/pool/*）
// ---------------------------------------------------------------------------
const cardStyles = ['silver', 'bronze', 'gold', 'sea', 'god', 'goddess', 'hades'] as const

const demoCard = {
  cardId: 'demo_c4',
  name: '演示卡牌',
  title: '四星 · 演示',
  rarity: 4 as const,
  style: 'silver' as const,
  color: '',
  image: '',
  isUp: false,
}

const demoUpCard = {
  cardId: 'demo_c5',
  name: '演示 UP',
  title: '五星 · 演示',
  rarity: 5 as const,
  style: 'gold' as const,
  color: '',
  image: '',
  isUp: true,
}

/** 常规态：已垫 32 抽、间隔保底计数 3 */
const demoPityNormal = {
  sinceLastSsr: 32,
  hardAt: 90,
  softActive: false,
  upReady: false,
  usedCount: 32,
  totalLimit: 0,
  closed: false,
  sinceLastSrAbove: 3,
  srInterval: 10,
  srIntervalMinRarity: 4,
}

/** 大保底就绪 + 软保底区间：76 抽、间隔保底计数 9（下一抽必出 SR） */
const demoPityUpReady = {
  sinceLastSsr: 76,
  hardAt: 90,
  softActive: true,
  upReady: true,
  usedCount: 120,
  totalLimit: 200,
  closed: false,
  sinceLastSrAbove: 9,
  srInterval: 10,
  srIntervalMinRarity: 4,
}

// ---------------------------------------------------------------------------
// 运行时信息（一次性快照；改成 computed 也可以，这里只是展示用）
// ---------------------------------------------------------------------------
const runtime = reactive({
  platform: platform.capabilities.name,
  os: platform.capabilities.os,
  breakpoint: platform.layout.get().breakpoint,
  contentWidth: platform.layout.get().contentWidth,
  safeTop: platform.layout.get().safeTop,
  safeBottom: platform.layout.get().safeBottom,
  pay: getPayCapabilities(),
})

// ---------------------------------------------------------------------------
// 通用交互
// ---------------------------------------------------------------------------
function onToast(message: string, tone: 'info' | 'success' | 'error' = 'info'): void {
  platform.toast.show(message, { tone })
}

function toggleMotion(): void {
  setReduceMotion(!reduceMotion.value)
  onToast(reduceMotion.value ? '已开启减少动效' : '已关闭减少动效')
}

// ---------------------------------------------------------------------------
// Chip 筛选
// ---------------------------------------------------------------------------
const filters = ['全部', '限定', '常驻', '新手', '已结束']
const activeFilter = ref<string>('全部')

// ---------------------------------------------------------------------------
// AsyncState
// ---------------------------------------------------------------------------
type AsyncStateName = 'loading' | 'empty' | 'error' | 'ready'
const asyncStates: AsyncStateName[] = ['loading', 'empty', 'error', 'ready']
const asyncState = ref<AsyncStateName>('ready')

function onRetry(): void {
  asyncState.value = 'loading'
  onToast('已触发 retry')
  // 演示用：600ms 后回到 ready，让"重试成功"这条链路可感知
  setTimeout(() => {
    asyncState.value = 'ready'
  }, 600)
}

// ---------------------------------------------------------------------------
// ScrollContainer
// ---------------------------------------------------------------------------
const scrollItems = ref<number[]>(Array.from({ length: 12 }, (_, index) => index + 1))
const refreshCount = ref<number>(0)
const loadMoreCount = ref<number>(0)

function onRefresh(): void {
  refreshCount.value += 1
  onToast(`第 ${refreshCount.value} 次刷新`)
}

function onLoadMore(): void {
  loadMoreCount.value += 1
  const start = scrollItems.value.length + 1
  scrollItems.value = [...scrollItems.value, start, start + 1, start + 2]
}

// ---------------------------------------------------------------------------
// Toast（受控）
// ---------------------------------------------------------------------------
const controlledMsg = ref<string>('')

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
const modalVisible = ref<boolean>(false)
const modalPosition = ref<'center' | 'bottom'>('center')

function openModal(position: 'center' | 'bottom'): void {
  modalPosition.value = position
  modalVisible.value = true
}

// ---------------------------------------------------------------------------
// ConfirmModal：三个 action 分别对应免费 / 券 / 钻石
// 当前端能力不允许的那个按钮会被组件 v-if 掉（不会渲染成禁用态）
// ---------------------------------------------------------------------------
const confirmVisible = ref<boolean>(false)

const confirmActions = computed<ConfirmAction[]>(() => [
  { key: 'free', label: '用免费次数抽 1 次', type: 'primary', payType: PAY_TYPE.FREE },
  { key: 'ticket', label: '用抽卡券抽 10 次', type: 'primary', payType: PAY_TYPE.TICKET },
  { key: 'diamond', label: '用钻石抽 10 次', type: 'ghost', payType: PAY_TYPE.DIAMOND, reason: '消耗 1600 钻石' },
])

function onConfirmAction(key: string): void {
  confirmVisible.value = false
  onToast(`选择了支付方式：${key}`)
}

// ---------------------------------------------------------------------------
// 支付能力矩阵（4 种组合，纯函数直出）
// ---------------------------------------------------------------------------
const payMatrix = [
  { key: 'h5', label: 'H5（桌面/移动浏览器）', cap: resolvePayCapabilities('h5', 'other') },
  { key: 'mp-android', label: '微信小程序 · Android', cap: resolvePayCapabilities('mp-weixin', 'android') },
  { key: 'mp-ios', label: '微信小程序 · iOS', cap: resolvePayCapabilities('mp-weixin', 'ios') },
  { key: 'app', label: 'App', cap: resolvePayCapabilities('app', 'ios') },
]

// ---------------------------------------------------------------------------
// 导航
// ---------------------------------------------------------------------------
const tabCurrent = ref<string>('pool')

/** 与 TabBar 组件的默认 items 保持一致（这里只是给 Chip 做镜像，方便点击） */
const tabItems = [
  { id: 'pool', label: '卡池' },
  { id: 'collection', label: '图鉴' },
  { id: 'bag', label: '背包' },
  { id: 'mine', label: '我的' },
]

function onTabChange(id: string): void {
  tabCurrent.value = id
  onToast(`切到 ${id}`)
}

function onPCNav(id: string): void {
  onToast(`PCNav → ${id}`)
}
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.demo-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.info-card {
  padding: 0 var(--space-3);
}

.info-row {
  padding: var(--space-3) 0;
}

.info-row:last-child {
  border-bottom: none;
}

.ready-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-4);
}

.modal-body {
  padding: var(--space-4);
}

.safe-demo {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
}

.safe-inner {
  padding: var(--space-3);
  background: var(--bg-2);
  border-radius: var(--radius-sm);
}

.scroll-demo {
  overflow: hidden;
}

.scroll-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
}

@include bp.up(md) {
  .demo-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.info-card {
    padding: 0 var(--space-4);
  }
}
</style>
