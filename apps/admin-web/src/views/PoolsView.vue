<template>
  <section class="workspace">
    <div class="workspace-head">
      <div>
        <h1 class="workspace-head__title">卡池配置与发布</h1>
        <p class="workspace-head__desc">
          编辑后保存草稿，再进入「规则模拟」验证概率并执行发布；发布采用乐观锁版本校验。
        </p>
      </div>
      <el-button type="primary" plain :loading="busy" @click="load">刷新列表</el-button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-card__label">卡池总数</div>
        <div class="kpi-card__value">{{ pools.length }}</div>
        <div class="kpi-card__sub">含限定 / 常驻 / 新手</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">已上线运行</div>
        <div class="kpi-card__value">{{ onlineCount }}</div>
        <div class="kpi-card__sub">对玩家可见并开放抽取</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">草稿 / 已下线</div>
        <div class="kpi-card__value">{{ pools.length - onlineCount }}</div>
        <div class="kpi-card__sub">可安全编辑配置与排期</div>
      </div>
    </div>

    <el-alert v-if="error" :title="error" type="error" :closable="false" role="alert" />
    <el-alert v-if="notice" :title="notice" type="success" :closable="false" role="status" />

    <el-card class="surface-card" shadow="never">
      <div class="filter-bar" style="margin-bottom: 14px">
        <el-input
          v-model="keyword"
          class="filter-input"
          clearable
          placeholder="搜索卡池名称或编码…"
        />
        <el-select v-model="statusFilter" clearable placeholder="全部状态" style="width: 150px">
          <el-option label="已上线" :value="2" />
          <el-option label="草稿" :value="0" />
          <el-option label="已下线" :value="3" />
        </el-select>
      </div>

      <el-table :data="filteredPools" stripe>
        <el-table-column prop="name" label="卡池名称" min-width="170" />
        <el-table-column prop="code" label="编码" min-width="120">
          <template #default="{ row }">
            <code>{{ row.code }}</code>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="statusTagType(row.status)" size="small" effect="light">
              {{ statusName(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="版本" width="80">
          <template #default="{ row }">
            <el-tag type="info" size="small" effect="plain">v{{ row.version }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="ruleVersion" label="保底规则" min-width="160" />
        <el-table-column prop="costSingle" label="单抽" width="80" align="right">
          <template #default="{ row }">
            <span class="num">{{ row.costSingle }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="costTen" label="十连" width="90" align="right">
          <template #default="{ row }">
            <span class="num">{{ row.costTen }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" min-width="190" fixed="right">
          <template #default="{ row }">
            <div class="action-row">
              <el-button
                size="small"
                :disabled="busy"
                :data-testid="`pool-edit-${row.id}`"
                @click="edit(row)"
              >
                编辑
              </el-button>
              <el-button
                size="small"
                type="primary"
                plain
                :disabled="busy"
                :data-testid="`pool-publish-${row.id}`"
                @click="prepare(row)"
              >
                发布管理
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog
      v-model="editing"
      title="编辑卡池草稿"
      width="min(600px, 95vw)"
      :close-on-click-modal="false"
      :show-close="!busy"
      :close-on-press-escape="!busy"
    >
      <el-form v-if="draft" label-width="120px" @submit.prevent="save">
        <el-alert
          :title="`卡池 ${draft.code} · 当前版本 v${draft.version}。在线卡池需先下线或转草稿后方可修改。`"
          type="info"
          :closable="false"
        />
        <el-form-item label="卡池名称">
          <el-input v-model="draft.name" data-testid="pool-name" />
        </el-form-item>
        <el-form-item label="单抽价格">
          <el-input-number
            v-model="draft.costSingle"
            data-testid="pool-cost-single"
            :min="0"
            :precision="0"
            @change="syncPrice"
          />
        </el-form-item>
        <el-form-item label="十连价格">
          <el-input-number
            v-model="draft.costTen"
            data-testid="pool-cost-ten"
            disabled
            :min="0"
            :precision="0"
          />
        </el-form-item>
        <el-form-item label="规则版本">
          <el-input v-model="draft.ruleVersion" />
        </el-form-item>
        <el-form-item label="宣传标语">
          <el-input v-model="draft.tagline" />
        </el-form-item>
        <el-form-item label="规则说明">
          <el-input v-model="draft.desc" type="textarea" :rows="3" />
        </el-form-item>
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <div class="toolbar">
          <el-button :disabled="busy" data-testid="pool-edit-cancel" @click="editing = false">
            取消
          </el-button>
          <el-button native-type="submit" type="primary" :loading="busy" data-testid="pool-save">
            保存草稿
          </el-button>
        </div>
      </el-form>
    </el-dialog>

    <el-dialog
      v-model="publishing"
      title="确认配置状态变更"
      width="min(600px, 95vw)"
      :close-on-click-modal="false"
      :show-close="!busy"
      :close-on-press-escape="!busy"
    >
      <el-form v-if="selected" label-position="top" @submit.prevent="publish">
        <p style="margin-top: 0">
          <strong>{{ selected.name }}</strong> ·
          <el-tag size="small" type="info">v{{ selected.version }}</el-tag> ·
          <el-tag size="small" :type="statusTagType(selected.status)">
            {{ statusName(selected.status) }}
          </el-tag>
        </p>
        <el-form-item label="目标状态">
          <el-select v-model="action" data-testid="pool-action" style="width: 100%">
            <el-option label="转为草稿（DRAFT）" value="DRAFT" />
            <el-option label="上线发布（ONLINE）" value="ONLINE" />
            <el-option label="下线停抽（OFFLINE）" value="OFFLINE" />
          </el-select>
        </el-form-item>
        <el-form-item label="变更原因（写入操作审计）">
          <el-input
            v-model="reason"
            data-testid="pool-reason"
            type="textarea"
            :rows="3"
            placeholder="例如：开放限时 UP 卡池 / 调整规则版本前下线"
          />
        </el-form-item>
        <el-alert
          title="上线会影响后续抽卡，下线会阻止新抽卡；既有资产与历史记录不会重置。"
          type="warning"
          :closable="false"
        />
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <div class="toolbar">
          <el-button
            :disabled="busy"
            data-testid="pool-publish-cancel"
            @click="publishing = false"
          >
            取消
          </el-button>
          <el-button
            native-type="submit"
            type="primary"
            :loading="busy"
            :disabled="!reason.trim()"
            data-testid="pool-confirm"
          >
            确认变更
          </el-button>
        </div>
      </el-form>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { api, statusName, type Pool, type Page } from '../api'

const pools = ref<Pool[]>([])
const draft = ref<Pool>()
const selected = ref<Pool>()
const keyword = ref('')
const statusFilter = ref<number | undefined>()
const busy = ref(false)
const editing = ref(false)
const publishing = ref(false)
const error = ref('')
const notice = ref('')
const reason = ref('')
const action = ref('ONLINE')

const onlineCount = computed(() => pools.value.filter((p) => p.status === 2).length)

const filteredPools = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return pools.value.filter((p) => {
    if (statusFilter.value !== undefined && p.status !== statusFilter.value) return false
    if (!kw) return true
    return p.name.toLowerCase().includes(kw) || p.code.toLowerCase().includes(kw)
  })
})

function statusTagType(status: number): 'success' | 'info' | 'warning' {
  if (status === 2) return 'success'
  if (status === 0) return 'info'
  return 'warning'
}

onBeforeRouteLeave(
  () =>
    !busy.value &&
    (!(editing.value || publishing.value) || window.confirm('离开将丢弃未提交的内容，继续吗？')),
)

async function load() {
  busy.value = true
  error.value = ''
  try {
    pools.value = (await api<Page<Pool>>('/pools?size=100')).list
  } catch (e) {
    error.value = String(e instanceof Error ? e.message : e)
  } finally {
    busy.value = false
  }
}

function syncPrice() {
  if (draft.value) draft.value.costTen = draft.value.costSingle * 10
}

function edit(pool: Pool) {
  draft.value = JSON.parse(JSON.stringify(pool)) as Pool
  editing.value = true
  error.value = ''
  notice.value = ''
}

function prepare(pool: Pool) {
  selected.value = pool
  reason.value = ''
  action.value = pool.status === 2 ? 'OFFLINE' : 'ONLINE'
  publishing.value = true
  error.value = ''
  notice.value = ''
}

async function save() {
  if (busy.value || !draft.value) return
  busy.value = true
  error.value = ''
  try {
    await api(`/pools/${draft.value.id}`, 'PUT', draft.value)
    editing.value = false
    notice.value = '草稿已保存；请模拟并发布后再验证用户端。'
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
  if (!editing.value) await load()
}

async function publish() {
  if (busy.value || !selected.value || !reason.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    await api(`/pools/${selected.value.id}/publish`, 'POST', {
      version: selected.value.version,
      action: action.value,
      reason: reason.value.trim(),
    })
    publishing.value = false
    notice.value = '状态变更已提交，请核对最新版本和审计。'
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
  if (!publishing.value) await load()
}

onMounted(load)
</script>
