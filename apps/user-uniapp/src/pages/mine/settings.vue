<template>
  <view class="page-root" :class="rootClass">
    <aichar-nav-bar title="设置" :back="true" @back="back" />
    <aichar-pc-nav current="mine" @change="onPCNav" />

    <view class="page-body">
      <view class="page-content is-narrow">
        <aichar-async-state
          :state="asyncState"
          :error="errorText"
          empty-text="暂无设置项"
          empty-action-text="重试"
          @retry="load"
        >
          <!-- ① 外观：主题走独立的预览页（切换只改根 class，不重载页面） -->
          <aichar-section-title title="外观" :sub="`当前主题：${themeLabel}`" />
          <view class="surface settings__group">
            <MineRow label="主题" :meta="themeLabel" icon="◐" @click="go('/pages/mine/themes')" />
            <SettingToggle
              label="减少动效"
              desc="关闭翻牌与过渡动画（无障碍 / 低性能设备）"
              icon="◑"
              :checked="form.reduceMotion"
              :saving="saving"
              @toggle="setField('reduceMotion', $event)"
            />
          </view>

          <!-- ② 提醒与反馈：字段严格对齐 UpdateSettingsRequestSchema -->
          <aichar-section-title title="提醒与反馈" />
          <view class="surface settings__group">
            <SettingToggle
              label="音效"
              desc="抽卡演出与按钮音效"
              icon="♪"
              :checked="form.sound"
              :saving="saving"
              @toggle="setField('sound', $event)"
            />
            <SettingToggle
              label="震动反馈"
              desc="点击与抽卡时的轻震动（不支持的端由 platform 自动忽略）"
              icon="≈"
              :checked="form.vibration"
              :saving="saving"
              @toggle="setField('vibration', $event)"
            />
            <SettingToggle
              label="跳过默认演出"
              desc="单抽直接展示结果，不做逐张翻牌"
              icon="»"
              :checked="form.skipDefault"
              :saving="saving"
              @toggle="setField('skipDefault', $event)"
            />
          </view>

          <!-- ③ 保存条：有改动才可点；保存中 loading；成功/失败都有明确反馈 -->
          <view class="settings__save">
            <aichar-button
              :type="dirty ? 'primary' : 'ghost'"
              size="lg"
              :block="true"
              :disabled="!dirty || saving"
              :loading="saving"
              :label="dirty ? '保存设置' : '设置已是最新'"
              @click="save"
            />
            <text v-if="saveHint" class="t-xs dim settings__save-hint">{{ saveHint }}</text>
            <text v-else-if="dirty" class="t-xs dim settings__save-hint">修改后需点「保存设置」才会同步到账号</text>
          </view>

          <!-- ④ 相关入口：把"设置"页做成偏好 + 帮助的聚合点，避免死链 -->
          <aichar-section-title title="其他" />
          <view class="surface settings__group">
            <MineRow label="账号信息" :meta="accountMeta" icon="☰" @click="go('/pages/mine/index')" />
            <MineRow label="帮助与客服" icon="?" @click="go('/pages/compliance/help')" />
            <MineRow label="合规说明" icon="§" @click="go('/pages/compliance/compliance')" />
            <MineRow label="概率公示" icon="%" @click="go('/pages/compliance/odds')" />
            <MineRow label="实名认证" icon="◈" @click="go('/pages/compliance/realname')" />
            <MineRow label="退出登录" icon="↩" tone="danger" @click="signOut" />
            <MineRow
              v-if="useMock"
              label="重置模拟数据"
              meta="清空抽卡记录、背包与登录态"
              icon="↺"
              @click="resetMockData"
            />
          </view>
        </aichar-async-state>
      </view>
    </view>
    <aichar-toast />
  </view>
</template>

<script setup lang="ts">
/**
 * 页 27 · 设置（02 §1.7 mine/settings；02 §5.2 矩阵：U30 + U31）
 *
 * 数据链：
 *  U30 `fetchProfile`   → 已有设置（`profile.settings`，随资料一次取回，省一次请求）
 *  U31 `updateSettings` → 只提交**变更过的字段**（schema 的 refine 要求至少一个字段；
 *                        全量覆盖语义下"少传即不改"，因此并发改设置不会互相覆盖）
 *
 * 四个刻意决定：
 *  1. **设置页不写 theme**：主题由 `mine/themes` 页通过 settings store + U31 变更，
 *     这里只显示当前主题并跳转。否则两处都能改主题，保存时会把用户在主题页的选择回滚。
 *  2. **本地 form 与 original 分离**：`dirty` 由两者比较得出，按钮文案与可用性都跟着它走，
 *     不会出现"什么都没改也能点保存"。
 *  3. **开关只改本地，保存才发请求**：一次请求写完多个字段，失败只提示、不回滚用户操作，
 *     用户可以改回去再存（批量保存比"每点一下发一次请求"更抗弱网）。
 *  4. **减少动效保存成功后同步到本地 store**：动效真正生效靠根 view 的 class，
 *     服务端只做持久化；两者同步才不会出现"保存成功但页面还在动"。
 */
import { computed, onMounted, reactive, ref } from 'vue'

import { USE_MOCK, getPlatform } from '@aichar/platform'
import { resetMock } from '@aichar/api-mock'
import type { UpdateSettingsRequest, UserProfile, UserSettings } from '@aichar/shared/schema'
import { fetchProfile, updateSettings } from '@/api'
import MineRow from '@/components/mine/MineRow.vue'
import SettingToggle from '@/components/mine/SettingToggle.vue'
import { useTheme } from '@/composables/useTheme'
import { useSettingsStore } from '@/stores/settings'
import { useUserStore } from '@/stores/user'

/** 本页可编辑的四个开关（theme 刻意不在其中，见文件头注释第 1 条） */
type ToggleKey = 'reduceMotion' | 'sound' | 'vibration' | 'skipDefault'

interface FormModel {
  reduceMotion: boolean
  sound: boolean
  vibration: boolean
  skipDefault: boolean
}

/** 接口设置 → 表单模型；字段缺省时给出保守默认值（开启音效/震动，关闭动效裁剪） */
function pick(model: UserSettings | null): FormModel {
  return {
    reduceMotion: model?.reduceMotion ?? false,
    sound: model?.sound ?? true,
    vibration: model?.vibration ?? true,
    skipDefault: model?.skipDefault ?? false,
  }
}

const platform = getPlatform()
const { rootClass, themeLabel } = useTheme()
const settingsStore = useSettingsStore()
const user = useUserStore()
const useMock = USE_MOCK

const profile = ref<UserProfile | null>(null)
const form = reactive<FormModel>(pick(null))
const original = ref<FormModel>(pick(null))
const errorText = ref<string>('')
const saving = ref<boolean>(false)
const saveHint = ref<string>('')

const asyncState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (errorText.value) return 'error'
  return profile.value ? 'ready' : 'loading'
})

/** 有任意一项与"服务端最新值"不同即视为脏 */
const dirty = computed<boolean>(() => {
  const base = original.value
  return (
    form.reduceMotion !== base.reduceMotion ||
    form.sound !== base.sound ||
    form.vibration !== base.vibration ||
    form.skipDefault !== base.skipDefault
  )
})

const accountMeta = computed<string>(() => {
  const current = profile.value
  if (!current) return ''
  return `${current.nickname} · UID ${current.uid}`
})

async function load(): Promise<void> {
  errorText.value = ''
  try {
    const next = await fetchProfile()
    profile.value = next
    const model = pick(next.settings)
    Object.assign(form, model)
    original.value = { ...model }
    saveHint.value = ''
  } catch (err) {
    errorText.value = err instanceof Error && err.message ? err.message : '加载设置失败'
  }
}

/** 开关只改本地模型（同时清掉上次的"已保存"提示，避免误以为这次也存了） */
function setField(key: ToggleKey, value: boolean): void {
  if (saving.value) return
  form[key] = value
  saveHint.value = ''
}

/** 保存：把差异拼成 U31 的 body；成功后以服务端返回值覆盖本地，保证"看到的就是服务端的" */
async function save(): Promise<void> {
  if (!dirty.value || saving.value) return
  const base = original.value
  const payload: UpdateSettingsRequest = {}
  if (form.reduceMotion !== base.reduceMotion) payload.reduceMotion = form.reduceMotion
  if (form.sound !== base.sound) payload.sound = form.sound
  if (form.vibration !== base.vibration) payload.vibration = form.vibration
  if (form.skipDefault !== base.skipDefault) payload.skipDefault = form.skipDefault
  if (Object.keys(payload).length === 0) return

  saving.value = true
  saveHint.value = ''
  try {
    const result = await updateSettings(payload)
    const model = pick(result.settings)
    Object.assign(form, model)
    original.value = { ...model }
    applyLocal(result.settings)
    saveHint.value = '已保存到账号'
    platform.toast.show('设置已保存', { tone: 'success' })
  } catch (err) {
    // 失败保留用户的选择：让他能直接再点一次重试，而不是重新拨一遍开关
    platform.toast.show(err instanceof Error && err.message ? err.message : '保存失败，请重试', {
      tone: 'error',
    })
  } finally {
    saving.value = false
  }
}

/** 服务端值 → 本地生效（"减少动效"立即作用到根 view 的 class 上） */
function applyLocal(next: UserSettings): void {
  settingsStore.setDrawSound(next.sound)
  if (next.reduceMotion !== settingsStore.reduceMotion) settingsStore.setReduceMotion(next.reduceMotion)
}

function back(): void {
  platform.router.back()
}

function go(path: string): void {
  if (path === '/pages/mine/index') {
    platform.router.switchTab(path)
    return
  }
  platform.router.to(path)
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

async function signOut(): Promise<void> {
  await user.logout()
  platform.toast.show('已退出登录', { tone: 'info' })
  platform.router.replace('/pages/login/index')
}

function resetMockData(): void {
  const message = '将清空抽卡记录、背包、钱包与登录态，并重新载入初始模拟数据。确定吗？'
  const run = (): void => {
    resetMock()
    void user.logout()
    platform.toast.show('模拟数据已重置', { tone: 'success' })
    const jump = (): void => {
      platform.router.replace('/pages/splash/index')
    }
    const uni = (globalThis as unknown as { uni?: { reLaunch?: (opts: { url: string }) => void } }).uni
    if (uni?.reLaunch) {
      uni.reLaunch({ url: '/pages/splash/index' })
      return
    }
    jump()
    const location = (globalThis as unknown as { location?: { reload?: () => void } }).location
    location?.reload?.()
  }
  const uni = (globalThis as unknown as {
    uni?: { showModal?: (opts: Record<string, unknown>) => void }
  }).uni
  if (uni?.showModal) {
    uni.showModal({
      title: '重置模拟数据',
      content: message,
      confirmText: '重置',
      cancelText: '取消',
      success: (res: { confirm?: boolean }) => {
        if (res.confirm) run()
      },
    })
    return
  }
  const ask = (globalThis as unknown as { confirm?: (msg: string) => boolean }).confirm
  if (ask && !ask(message)) return
  run()
}

onMounted(() => {
  void load()
})

defineExpose({ signOut, load, save })
</script>

<style scoped lang="scss">
@use '../../styles/breakpoints.scss' as bp;

/* 分区容器：行内的 hover 底色与分隔线统一被圆角裁切，不再是"方形色块顶出圆角" */
.settings__group {
  overflow: hidden;
}

.settings__save {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-5);
}

.settings__save-hint {
  text-align: center;
}

/* 触控端：页面内所有按钮（保存 / 重试）热区 ≥44px */
@include bp.down(md) {
  .page-root :deep(.aichar-btn) {
    min-height: 44px;
  }
}
</style>
