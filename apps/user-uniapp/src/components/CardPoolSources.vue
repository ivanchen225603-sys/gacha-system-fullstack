<template>
  <view class="sources">
    <text class="sources__heading">获取途径</text>
    <text v-if="loading" class="sources__note">正在查找开放卡池…</text>
    <button v-else-if="failed" class="sources__row" @click="load">卡池信息加载失败 · 重试</button>
    <text v-else-if="!options.length" class="sources__note">当前开放的卡池未收录此角色</text>
    <button v-for="pool in options" :key="pool.code" class="sources__row" @click="open(pool.code)">
      <text>{{ pool.name }}</text><text class="sources__kind">{{ pool.label }} ›</text>
    </button>
  </view>
</template>
<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue'
import { getPlatform } from '@aichar/platform'
import { fetchPools, fetchPoolCards } from '@/api'
const props = defineProps<{ cardId: string; rarity: number }>()
const options = ref<Array<{ code: string; name: string; label: string }>>([])
const loading = ref(true),
  failed = ref(false)
let version = 0
async function load() {
  const key = ++version
  const { cardId, rarity } = props
  options.value = []
  failed.value = false
  loading.value = true
  try {
    const pools = await fetchPools()
    const rows = await Promise.all(
      pools.on.map(async (pool) => {
        let cursor: string | undefined
        do {
          const page = await fetchPoolCards(pool.code, { rarity, size: 50, cursor })
          const item = page.list.find((card) => card.cardId === cardId)
          if (item)
            return {
              code: pool.code,
              name: pool.name,
              label: item.isUp ? '概率提升' : pool.type === 1 ? '常驻可得' : '池内可得',
            }
          cursor = page.hasMore ? (page.nextCursor ?? undefined) : undefined
        } while (cursor && key === version)
      }),
    )
    if (key === version) options.value = rows.filter((row): row is NonNullable<typeof row> => !!row)
  } catch {
    if (key === version) failed.value = true
  } finally {
    if (key === version) loading.value = false
  }
}
watch(() => props.cardId, load, { immediate: true })
onBeforeUnmount(() => {
  version++
})
function open(code: string) {
  getPlatform().router.to('/pages/pool/detail?code=' + encodeURIComponent(code))
}
</script>
<style scoped>
.sources {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}
.sources__heading {
  font-size: 15px;
  font-weight: 650;
  color: var(--text-1);
}
.sources__note,
.sources__kind {
  font-size: 12px;
  color: var(--text-2);
}
.sources__row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  justify-content: space-between;
  align-items: center;
  margin: 0;
  padding: 10px 12px;
  min-height: 44px;
  text-align: left;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-1);
  background: var(--bg-2);
}
.sources__row::after {
  border: 0;
}
</style>
