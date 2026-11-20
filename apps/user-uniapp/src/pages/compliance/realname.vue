<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="实名认证" :back="true" @back="back" />
    <aichar-pc-nav current="odds" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="state"
          :error="loadError"
          empty-text="暂无法获取实名状态"
          empty-action-text="重新加载"
          @retry="load"
        >
          <view class="rn" :class="{ 'rn--with-cta': state === 'ready' }">
            <!-- ① 刚提交成功：只展示服务端返回的脱敏信息，绝不回显完整证件号 -->
            <view v-if="result" class="rn__card rn__card--ok">
              <view class="rn__head">
                <view class="rn__head-main">
                  <view class="rn__head-dot rn__head-dot--ok" aria-hidden="true" />
                  <text class="rn__title">认证成功</text>
                </view>
                <aichar-tag text="已实名" tone="up" size="md" />
              </view>
              <view class="rn__rows">
                <view class="rn__row">
                  <text class="rn__label">姓名</text>
                  <text class="rn__value num">{{ result.maskedName }}</text>
                </view>
                <view class="rn__row">
                  <text class="rn__label">证件号</text>
                  <text class="rn__value num">{{ result.maskedIdCard }}</text>
                </view>
                <view class="rn__row">
                  <text class="rn__label">年龄判定</text>
                  <text class="rn__value">{{ result.isMinor ? '未成年人' : '成年用户' }}</text>
                </view>
                <view class="rn__row">
                  <text class="rn__label">完成时间</text>
                  <text class="rn__value num">{{ verifiedAtText }}</text>
                </view>
              </view>
              <text class="rn__note">
                页面只保留脱敏结果；如需变更实名信息，请通过客服提交工单。
              </text>
            </view>

            <!-- ② 已实名（本次未提交）：状态来自 U27，信息脱敏由服务端负责 -->
            <view v-else-if="verified" class="rn__card rn__card--ok">
              <view class="rn__head">
                <view class="rn__head-main">
                  <view class="rn__head-dot rn__head-dot--ok" aria-hidden="true" />
                  <text class="rn__title">已完成实名认证</text>
                </view>
                <aichar-tag text="已实名" tone="up" size="md" />
              </view>
              <view class="rn__rows">
                <view class="rn__row">
                  <text class="rn__label">年龄判定</text>
                  <text class="rn__value">{{ isMinor ? '未成年人' : '成年用户' }}</text>
                </view>
              </view>
              <text class="rn__note">
                实名信息已完成认证，无需重复提交。如需变更请通过客服提交工单，并附上账号信息。
              </text>
              <aichar-button type="ghost" size="lg" :block="true" label="返回上一页" @click="back" />
            </view>

            <!-- ③ 表单：姓名 + 证件号。校验口径与后端同源（PATTERNS），提交带幂等键 -->
            <view v-else class="rn__form">
              <view class="rn__intro">
                <text class="rn__intro-title">实名认证用于年龄判定</text>
                <text class="rn__intro-text">{{ introText }}</text>
              </view>

              <view class="rn__field">
                <text class="rn__field-label">姓名</text>
                <input
                  v-model="realName"
                  class="rn__input"
                  type="text"
                  :maxlength="32"
                  placeholder="请输入真实姓名"
                  placeholder-class="rn__placeholder"
                />
                <text v-if="nameError" class="rn__error">{{ nameError }}</text>
              </view>

              <view class="rn__field">
                <text class="rn__field-label">证件号</text>
                <input
                  v-model="idCardNo"
                  class="rn__input rn__input--mono"
                  type="idcard"
                  :maxlength="18"
                  placeholder="18 位身份证号"
                  placeholder-class="rn__placeholder"
                />
                <text v-if="idCardError" class="rn__error">{{ idCardError }}</text>
                <text v-else class="rn__tip">末位可为 X；提交后仅用于年龄判定，不用于其他用途。</text>
              </view>

              <text v-if="submitError" class="rn__error">{{ submitError }}</text>
              <text v-if="submitError" class="rn__tip">
                若提示已实名，说明该账号此前已完成认证，可直接返回合规页查看状态。
              </text>
            </view>
          </view>
        </aichar-async-state>
      </view>
    </view>

    <!-- 主操作吸底：表单态 = 提交；结果 / 已实名态 = 去合规页看限制 -->
    <StickyActions v-if="state === 'ready'">
      <aichar-button
        v-if="!result && !verified"
        type="primary"
        size="lg"
        :block="true"
        :loading="submitting"
        :disabled="submitting"
        :label="submitting ? '提交中…' : '提交认证'"
        @click="submit"
      />
      <aichar-button
        v-else
        type="primary"
        size="lg"
        :block="true"
        label="查看合规与适龄提示"
        @click="openCompliance"
      />
    </StickyActions>
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 25 · 实名认证（02 §1.7 compliance/realname）
 *
 * 数据链：U27 `fetchComplianceStatus()`（判断是否已实名）+ U28 `submitRealname()`（提交）。
 *
 * 三个必须守住的口径：
 *  1. **不回显完整证件号**：输入框之外任何地方都不渲染 `idCardNo`；提交成功后立即清空表单，
 *     只展示服务端返回的 `maskedName` / `maskedIdCard`；
 *  2. **重复提交有明确反馈**：提交中禁用按钮；若账号已实名则直接进入"已实名"态而不是再给表单；
 *     服务端拒绝时把错误文案展示出来并给出下一步提示，不静默失败；
 *  3. **校验同源**：证件号格式复用 `@aichar/shared/validate` 的 `PATTERNS.idCard`，
 *     与后端同一份正则，避免"前端放过、后端拒绝"。
 *
 * 布局：阅读型窄栏；主操作（提交 / 去合规页）吸底并留出安全区，
 * 输入框 48px 高、聚焦态有描边 + 焦点环（H5 键盘可达）。
 */
import { computed, onMounted, ref } from 'vue'

import { getPlatform } from '@aichar/platform'
import { PATTERNS } from '@aichar/shared/validate'
import { formatDateTime } from '@aichar/shared/format'
import type { ComplianceStatus, RealnameResult } from '@/api'
import { fetchComplianceStatus, submitRealname } from '@/api'
import StickyActions from '@/components/compliance/StickyActions.vue'
import { useTheme } from '@/composables/useTheme'

const platform = getPlatform()
const { rootClass } = useTheme()

/** 幂等键前缀计数：同一次会话内不重复（U28 用 requestId 去重，避免弱网重复提交） */
let sequence = 0
function nextRequestId(): string {
  sequence += 1
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `rn-${Date.now().toString(36)}-${sequence.toString(36)}-${rand}`
}

const status = ref<ComplianceStatus | null>(null)
const result = ref<RealnameResult | null>(null)
const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading')
const loadError = ref<string>('')

const realName = ref<string>('')
const idCardNo = ref<string>('')
const nameError = ref<string>('')
const idCardError = ref<string>('')
const submitError = ref<string>('')
const submitting = ref<boolean>(false)

const verified = computed<boolean>(() => status.value?.realnameStatus === 'verified')
const isMinor = computed<boolean>(() => status.value?.isMinor ?? false)
const verifiedAtText = computed<string>(() => formatDateTime(result.value?.verifiedAt))

/** 静态说明文案：写成常量而不是模板换行，避免中文段落里混进多余空格 */
const introText =
  '证件信息仅用于判定年龄段并应用相应的防沉迷限制，页面不会回显完整证件号。首版不提供真实货币充值，消费限制将在后续版本生效。'

async function load(): Promise<void> {
  loadError.value = ''
  state.value = 'loading'
  try {
    status.value = await fetchComplianceStatus()
    state.value = 'ready'
  } catch (err) {
    loadError.value = err instanceof Error && err.message ? err.message : '加载实名状态失败'
    state.value = 'error'
  }
}

function validateName(): boolean {
  const text = realName.value.trim()
  if (text.length === 0) {
    nameError.value = '请输入真实姓名'
    return false
  }
  if (text.length < 2) {
    nameError.value = '姓名至少 2 个字符'
    return false
  }
  if (text.length > 32) {
    nameError.value = '姓名过长，请核对后重试'
    return false
  }
  nameError.value = ''
  return true
}

function validateIdCard(): boolean {
  const text = idCardNo.value.trim().toUpperCase()
  if (text.length === 0) {
    idCardError.value = '请输入证件号'
    return false
  }
  if (!PATTERNS.idCard.test(text)) {
    idCardError.value = '请输入 18 位身份证号（末位可为 X）'
    return false
  }
  idCardError.value = ''
  return true
}

async function submit(): Promise<void> {
  if (submitting.value) return
  submitError.value = ''
  // 两个字段都要校验：只在校验姓名时返回会让用户以为证件号没问题
  const nameOk = validateName()
  const idOk = validateIdCard()
  if (!nameOk || !idOk) return

  submitting.value = true
  try {
    const response = await submitRealname({
      realName: realName.value.trim(),
      idCardNo: idCardNo.value.trim().toUpperCase(),
      requestId: nextRequestId(),
    })
    result.value = response
    status.value = status.value ? { ...status.value, realnameStatus: response.status, isMinor: response.isMinor } : status.value
    // 提交成功后立刻清空表单：页面上不再持有完整证件号
    realName.value = ''
    idCardNo.value = ''
  } catch (err) {
    submitError.value = err instanceof Error && err.message ? err.message : '提交实名认证失败，请稍后重试'
    platform.toast.show(submitError.value, { tone: 'error' })
  } finally {
    submitting.value = false
  }
}

function openCompliance(): void {
  platform.router.to('/pages/compliance/compliance')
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

onMounted(() => {
  void load()
})
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

.rn {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

/* 有吸底操作区时给内容留出高度，否则最后一行被盖住 */
.rn--with-cta {
  padding-bottom: calc(var(--space-8) + var(--space-6) + var(--layout-safe-bottom) + env(safe-area-inset-bottom, 0px));
}

@include bp.up(md) {
  .rn--with-cta {
    padding-bottom: 0;
  }
}

.rn__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.rn__card--ok {
  border-color: var(--line-2);
  background:
    radial-gradient(90% 110% at 100% 0%, var(--success-soft), transparent 60%),
    var(--bg-card);
}

.rn__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.rn__head-main {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.rn__head-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--accent);
}

.rn__head-dot--ok {
  background: var(--success);
  box-shadow: var(--glow);
}

.rn__title {
  font-size: var(--fx-lg);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.rn__rows {
  display: flex;
  flex-direction: column;
}

.rn__row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: calc(var(--space-7) + var(--space-2)); // 40px
  padding: var(--space-1) 0;
  border-bottom: var(--border-hairline) solid var(--line);
}

.rn__row:last-child {
  border-bottom: none;
}

.rn__label {
  flex: none;
  font-size: var(--fx-xs);
  color: var(--text-3);
}

.rn__value {
  flex: 1;
  min-width: 0;
  font-size: var(--fx-sm);
  font-weight: var(--fw-medium);
  color: var(--text-1);
  text-align: right;
  word-break: break-all;
}

.rn__note {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

/* ---- 表单 ---- */
.rn__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.rn__intro {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
  padding: var(--space-3-5) var(--space-4);
  border: var(--border-hairline) solid var(--line);
  border-left: 3px solid var(--accent-2);
  border-radius: var(--radius-md);
  background: var(--bg-1);
}

.rn__intro-title {
  font-size: var(--fx-base);
  font-weight: var(--fw-bold);
  color: var(--text-1);
}

.rn__intro-text {
  font-size: var(--fx-sm);
  line-height: var(--lh-loose);
  color: var(--text-2);
}

.rn__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1-5);
}

.rn__field-label {
  font-size: var(--fx-xs);
  font-weight: var(--fw-medium);
  color: var(--text-2);
}

/* 48px 高：移动端可点、H5 键盘聚焦时描边 + 焦点环 */
.rn__input {
  box-sizing: border-box;
  width: 100%;
  min-height: calc(var(--space-8) + var(--space-2)); // 48px
  padding: 0 var(--space-3-5);
  border: var(--border-hairline) solid var(--line-2);
  border-radius: var(--radius-sm);
  font-size: var(--fx-base);
  color: var(--text-1);
  background: var(--bg-input);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}

.rn__input--mono {
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
  letter-spacing: 0.04em;
}

.rn__input:focus,
.rn__input:focus-within {
  border-color: var(--accent);
  background: var(--bg-2);
  box-shadow: var(--focus-ring);
}

.rn__placeholder {
  color: var(--text-3);
}

.rn__tip {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--text-3);
}

.rn__error {
  font-size: var(--fx-xs);
  line-height: var(--lh-base);
  color: var(--danger);
}
</style>
