<template>
  <section class="workspace">
    <div class="workspace-head">
      <div>
        <h1 class="workspace-head__title">抽卡流水与重放审计</h1>
        <p class="workspace-head__desc">
          按用户 ID 或请求号精确检索；重放验证读取批次初始快照与 seed 重新演算，不扣款不发卡。
        </p>
      </div>
      <span class="muted" role="status">已显示 {{ rows.length }} 条 / 共 {{ total }} 条</span>
    </div>

    <el-card class="surface-card" shadow="never">
      <el-form inline @submit.prevent="search">
        <el-form-item label="用户 ID">
          <el-input v-model="userId" clearable placeholder="u_10001" data-testid="record-user" />
        </el-form-item>
        <el-form-item label="请求号">
          <el-input
            v-model="requestId"
            clearable
            placeholder="requestId"
            data-testid="record-request"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" native-type="submit" :loading="busy" data-testid="record-search">
            查询流水
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-alert v-if="error" :title="error" type="error" :closable="false" role="alert" />

    <el-card class="surface-card" shadow="never">
      <el-table :data="rows" stripe data-testid="record-results">
        <el-table-column prop="userId" label="用户" min-width="100">
          <template #default="{ row }">
            <code>{{ row.userId }}</code>
          </template>
        </el-table-column>
        <el-table-column prop="requestId" label="请求号" min-width="150" />
        <el-table-column prop="poolName" label="卡池" min-width="140" />
        <el-table-column prop="cardName" label="卡牌" min-width="110" />
        <el-table-column label="星级" width="95">
          <template #default="{ row }">
            <el-tag :type="rarityTagType(row.rarity)" size="small" effect="light">
              {{ rarityLabel(row.rarity) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="ruleVersion" label="规则版本" min-width="140" />
        <el-table-column label="池版本" width="80">
          <template #default="{ row }">
            <span class="num">v{{ row.poolVersion }}</span>
          </template>
        </el-table-column>
        <el-table-column label="保底状态（批次开始快照）" min-width="240">
          <template #default="{ row }">
            <div class="action-row">
              <el-tag :type="row.isPityTriggered ? 'warning' : 'info'" size="small" effect="plain">
                {{ row.isPityTriggered ? '触发保底' : '常规出货' }}
              </el-tag>
              <span class="muted num">第 {{ row.drawIndex }} 抽</span>
            </div>
            <div v-if="row.pitySnapshot" class="muted num" style="margin-top: 2px">
              SSR 垫 {{ row.pitySnapshot.sinceLastSsr }} · SR 垫
              {{ row.pitySnapshot.sinceLastSrAbove }} · UP 歪 {{ row.pitySnapshot.upMissCount }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button size="small" type="primary" plain :disabled="busy" @click="replay(row.recordId)">
              重放校验
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="next" class="load-more-wrap" style="margin-top: 14px">
        <el-button :loading="busy" @click="load(true)">加载更多</el-button>
      </div>
    </el-card>

    <el-dialog v-model="showReplay" title="历史批次确定性重放" width="min(720px, 95vw)">
      <el-alert
        v-if="replayConsistent !== null"
        :title="replayConsistent ? '确定性重放校验一致：seed + 快照复现结果与历史完全吻合' : '发现差异，请核对规则与池快照'"
        :type="replayConsistent ? 'success' : 'error'"
        :closable="false"
      />
      <pre data-testid="replay-result">{{ replayResult }}</pre>
      <template #footer>
        <el-button @click="showReplay = false">关闭</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type Page, type DrawRecord } from '../api'

const userId = ref('')
const requestId = ref('')
const rows = ref<DrawRecord[]>([])
const total = ref(0)
const next = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const showReplay = ref(false)
const replayConsistent = ref<boolean | null>(null)
const replayResult = ref('')
let filter = { userId: '', requestId: '' }

function rarityTagType(rarity: number): 'warning' | 'danger' | 'primary' | 'info' {
  if (rarity >= 5) return 'warning'
  if (rarity === 4) return 'danger'
  if (rarity === 3) return 'primary'
  return 'info'
}

function rarityLabel(rarity: number): string {
  if (rarity >= 5) return '5★ SSR'
  if (rarity === 4) return '4★ SR'
  if (rarity === 3) return '3★ R'
  return '2★ N'
}

async function search() {
  if (busy.value) return
  filter = { userId: userId.value.trim(), requestId: requestId.value.trim() }
  await load(false)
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
    const data = await api<Page<DrawRecord>>(`/draw/records?${q}`)
    rows.value = more ? [...rows.value, ...data.list] : data.list
    next.value = data.nextCursor
    total.value = data.total ?? rows.value.length
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

async function replay(id: string) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await api<{ consistent: boolean }>(
      `/draw/records/${encodeURIComponent(id)}/replay`,
    )
    replayConsistent.value = result.consistent
    replayResult.value = `${result.consistent ? '校验一致' : '发现差异，请检查快照'}\n${JSON.stringify(result, null, 2)}`
    showReplay.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

onMounted(() => load())
</script>
