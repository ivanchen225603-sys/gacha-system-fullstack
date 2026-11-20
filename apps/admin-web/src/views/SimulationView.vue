<template>
  <section class="workspace">
    <div class="workspace-head">
      <div>
        <h1 class="workspace-head__title">规则实验室</h1>
        <p class="workspace-head__desc">
          使用后台当前草稿进行服务端确定性模拟，不扣余额、不发卡；用户端仅读取已发布快照。
        </p>
      </div>
    </div>

    <el-card class="surface-card" shadow="never">
      <el-form inline @submit.prevent="run">
        <el-form-item label="目标卡池">
          <el-select
            v-model="poolId"
            class="pool-select"
            :disabled="busy"
            @change="result = undefined"
          >
            <el-option
              v-for="pool in pools"
              :key="pool.id"
              :value="pool.id"
              :label="`${pool.name} · ${pool.ruleVersion}`"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="样本量">
          <el-input-number
            v-model="sampleSize"
            :min="10000"
            :max="1000000"
            :step="10000"
            :precision="0"
          />
        </el-form-item>
        <el-form-item label="随机种子">
          <el-input-number v-model="seed" :min="0" :max="2147483647" :precision="0" />
        </el-form-item>
        <el-form-item>
          <el-button
            native-type="submit"
            type="primary"
            :loading="busy"
            :disabled="!poolId"
            data-testid="simulation-run"
          >
            运行模拟
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-alert v-if="error" :title="error" type="error" :closable="false" role="alert" />

    <el-card v-if="rule" class="surface-card" shadow="never">
      <h2 class="section-title">保底概率爬升曲线</h2>
      <p class="muted" style="margin: 0 0 8px">
        规则 <code>{{ rule.ruleVersion }}</code> · 硬保底 <strong>{{ rule.hardAt }}</strong> 抽 ·
        软保底起始 <strong>{{ rule.softStartAt }}</strong> 抽 · 每
        <strong>{{ rule.srInterval }}</strong> 抽至少 SR
      </p>
      <svg
        class="pity-chart"
        viewBox="0 0 600 165"
        role="img"
        aria-label="SSR概率随连续未出SSR抽数增加的保底曲线"
      >
        <line class="pity-chart__grid" x1="36" y1="40" x2="580" y2="40" />
        <line class="pity-chart__grid" x1="36" y1="70" x2="580" y2="70" />
        <line class="pity-chart__grid" x1="36" y1="100" x2="580" y2="100" />
        <line class="pity-chart__axis" x1="36" y1="130" x2="580" y2="130" />
        <line class="pity-chart__axis" x1="36" y1="10" x2="36" y2="130" />
        <line class="pity-chart__soft" :x1="softX" y1="10" :x2="softX" y2="130" />
        <polygon class="pity-chart__area" :points="areaPoints" />
        <polyline class="pity-chart__line" :points="curve" />
        <text class="pity-chart__text" x="2" y="16">100%</text>
        <text class="pity-chart__text" x="8" y="74">50%</text>
        <text class="pity-chart__text" x="14" y="132">0%</text>
        <text class="pity-chart__text" x="36" y="153">第 1 抽</text>
        <text class="pity-chart__text" :x="Math.max(120, softX - 28)" y="153">
          软保底 {{ rule.softStartAt }}
        </text>
        <text class="pity-chart__text" x="536" y="153">{{ rule.hardAt }} 抽</text>
      </svg>
    </el-card>

    <el-card v-if="result" class="surface-card" shadow="never" data-testid="simulation-result">
      <h2 class="section-title">模拟抽样结果</h2>
      <div class="kpi-grid" style="margin-bottom: 14px">
        <div class="kpi-card">
          <div class="kpi-card__label">实测 SSR 综合率</div>
          <div class="kpi-card__value num">{{ percent(result.ssrRate) }}</div>
          <div class="kpi-card__sub">基线 {{ percent(result.expectedSsrRate) }}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-card__label">实测 SR 综合率</div>
          <div class="kpi-card__value num">{{ percent(result.srRate) }}</div>
          <div class="kpi-card__sub">基线 {{ percent(result.expectedSrRate) }}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-card__label">SSR 偏差</div>
          <div class="kpi-card__value num">{{ (result.deviation * 100).toFixed(4) }}%</div>
          <div class="kpi-card__sub">{{ result.passes ? '符合 ≤0.05% 口径' : '超出参考阈值' }}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-card__label">样本规模 / 耗时</div>
          <div class="kpi-card__value num">{{ result.sampleSize.toLocaleString() }}</div>
          <div class="kpi-card__sub">seed {{ result.seed }} · {{ result.elapsedMs }} ms</div>
        </div>
      </div>

      <div v-for="item in distribution" :key="item.label" class="distribution">
        <span class="distribution__label">{{ item.label }}</span>
        <el-progress
          :percentage="Number((item.rate * 100).toFixed(3))"
          :status="item.status"
          :format="() => percent(item.rate)"
        />
      </div>

      <el-alert
        style="margin-top: 12px"
        :title="
          result.passes
            ? '样本与参考估计偏差不超过 0.05 个百分点，概率分布健康。'
            : '样本与参考估计偏差较大，建议增大样本量或复核规则配置。'
        "
        :type="result.passes ? 'success' : 'warning'"
        :closable="false"
      />
    </el-card>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { api, percent, type Pool, type Page, type Rule, type Simulation } from '../api'

const pools = ref<Pool[]>([])
const rules = ref<Rule[]>([])
const poolId = ref('')
const sampleSize = ref(100000)
const seed = ref(42)
const busy = ref(false)
const error = ref('')
const result = ref<Simulation>()

const rule = computed(() =>
  rules.value.find(
    (r) => r.ruleVersion === pools.value.find((p) => p.id === poolId.value)?.ruleVersion,
  ),
)

const softX = computed(() => {
  const r = rule.value
  if (!r) return 36
  return 36 + ((r.softStartAt - 1) / Math.max(1, r.hardAt - 1)) * 544
})

const curvePoints = computed(() => {
  const r = rule.value
  if (!r) return []
  return Array.from({ length: r.hardAt }, (_, i) => {
    const draw = i + 1
    const rate =
      draw >= r.hardAt
        ? 1
        : Math.min(1, r.baseRate5 + Math.max(0, draw - r.softStartAt + 1) * r.stepPerDraw)
    return {
      x: 36 + (i / Math.max(1, r.hardAt - 1)) * 544,
      y: 130 - rate * 120,
    }
  })
})

const curve = computed(() => curvePoints.value.map((pt) => `${pt.x},${pt.y}`).join(' '))

const areaPoints = computed(() => {
  const pts = curvePoints.value
  if (pts.length === 0) return ''
  const first = pts[0]!
  const last = pts[pts.length - 1]!
  return `${first.x},130 ${curve.value} ${last.x},130`
})

const distribution = computed(() =>
  result.value
    ? [
        { label: '5★ SSR', rate: result.value.ssrRate, status: 'warning' as const },
        { label: '4★ SR', rate: result.value.srRate, status: '' as const },
        { label: '3★ R', rate: result.value.rRate, status: 'success' as const },
        {
          label: '2★ N / 其他',
          rate: Math.max(0, 1 - result.value.ssrRate - result.value.srRate - result.value.rRate),
          status: '' as const,
        },
      ]
    : [],
)

onBeforeRouteLeave(() => !busy.value)

async function run() {
  if (busy.value || !poolId.value) return
  busy.value = true
  error.value = ''
  result.value = undefined
  try {
    result.value = await api<Simulation>(`/pools/${poolId.value}/simulate`, 'POST', {
      sampleSize: sampleSize.value,
      seed: seed.value,
      times: 10,
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  busy.value = true
  try {
    const [p, r] = await Promise.all([
      api<Page<Pool>>('/pools?size=100'),
      api<{ list: Rule[] }>('/guarantee-rules'),
    ])
    pools.value = p.list
    rules.value = r.list
    poolId.value = p.list[0]?.id ?? ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
})
</script>
