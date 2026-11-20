<template>
  <section class="workspace">
    <div class="workspace-head">
      <div>
        <h1 class="workspace-head__title">操作审计日志</h1>
        <p class="workspace-head__desc">
          所有配置修改、卡池发布与库存调整均自动留痕，支持按操作人与动作检索并比对前后值。
        </p>
      </div>
    </div>

    <el-card class="surface-card" shadow="never">
      <el-form inline @submit.prevent="search">
        <el-form-item label="操作人">
          <el-input v-model="operator" clearable placeholder="admin" data-testid="audit-operator" />
        </el-form-item>
        <el-form-item label="动作前缀">
          <el-input v-model="action" clearable placeholder="publish / update / replay" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" native-type="submit" :loading="busy" data-testid="audit-search">
            查询审计
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-alert v-if="error" :title="error" type="error" :closable="false" role="alert" />

    <el-card class="surface-card" shadow="never">
      <el-table :data="rows" stripe data-testid="audit-results">
        <el-table-column label="时间" min-width="170">
          <template #default="{ row }">
            <span class="num">{{ date(row.createdAt) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="operator" label="操作人" width="110" />
        <el-table-column label="动作" min-width="140">
          <template #default="{ row }">
            <el-tag :type="actionTagType(row.action)" size="small" effect="light">
              {{ row.action }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="targetId" label="目标对象" min-width="150">
          <template #default="{ row }">
            <code>{{ row.targetId }}</code>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="变更原因" min-width="180" />
        <el-table-column label="详情" width="120" fixed="right">
          <template #default="{ row }">
            <el-button size="small" plain @click="selected = row">查看前后值</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="next" class="load-more-wrap" style="margin-top: 14px">
        <el-button :loading="busy" @click="load(true)">加载更多</el-button>
      </div>
    </el-card>

    <el-dialog
      :model-value="!!selected"
      title="审计变更前后对比"
      width="min(840px, 95vw)"
      @close="selected = undefined"
    >
      <template v-if="selected">
        <p class="muted" style="margin: 0 0 12px">
          操作人：<strong>{{ selected.operator }}</strong> · 动作：<code>{{ selected.action }}</code>
          · 目标：<code>{{ selected.targetId }}</code>
        </p>
        <div class="diff-grid">
          <div class="diff-pane">
            <h3 class="diff-pane__title">变更前（Before）</h3>
            <pre>{{ formatJson(selected.before) }}</pre>
          </div>
          <div class="diff-pane">
            <h3 class="diff-pane__title">变更后（After）</h3>
            <pre>{{ formatJson(selected.after) }}</pre>
          </div>
        </div>
      </template>
      <template #footer>
        <el-button @click="selected = undefined">关闭</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, date, type Audit, type Page } from '../api'

const operator = ref('')
const action = ref('')
const rows = ref<Audit[]>([])
const next = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const selected = ref<Audit>()
let filter = { operator: '', action: '' }

function actionTagType(act: string): 'success' | 'warning' | 'info' | 'primary' {
  if (act.startsWith('publish:ONLINE')) return 'success'
  if (act.startsWith('publish')) return 'warning'
  if (act.startsWith('create')) return 'primary'
  return 'info'
}

function formatJson(raw: string): string {
  if (!raw) return '（无）'
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

async function search() {
  if (busy.value) return
  filter = { operator: operator.value.trim(), action: action.value.trim() }
  await load()
}

async function load(more = false) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const q = new URLSearchParams({
      ...filter,
      size: '30',
      ...(more && next.value ? { cursor: next.value } : {}),
    })
    const data = await api<Page<Audit>>(`/audit-logs?${q}`)
    rows.value = more ? [...rows.value, ...data.list] : data.list
    next.value = data.nextCursor
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

onMounted(() => load())
</script>
