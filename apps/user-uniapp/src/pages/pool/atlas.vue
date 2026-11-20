<template>
  <AlbumStage
    :inventory="cards"
    :failure="failure"
    :signed-in="user.isLoggedIn"
    :sample-count="trial"
    :initial-focus="focus"
    @refresh="refresh"
  >
    <aichar-nav-bar title="圣衣收藏册" :back="true" @back="back" />
  </AlbumStage>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { getPlatform } from '@aichar/platform'
// #ifdef H5
import { useRoute } from 'vue-router'
// #endif
import AlbumStage from '@/components/AlbumStage.vue'
import { readRoutePath } from '@/composables/useRouteQuery'
import { useAlbumInventory } from '@/composables/useAlbumInventory'
import { useUserStore } from '@/stores/user'

const platform = getPlatform()
const user = useUserStore()
const trial = ref<number | null>(null)
const focus = ref('c5_01')
const { cards, failure, refresh } = useAlbumInventory(() => trial.value === null)

function applyQuery(query?: Record<string, unknown>) {
  trial.value = ['0', '1', '2'].includes(String(query?.trial)) ? Number(query?.trial) : null
  focus.value = String(query?.focus || 'c5_01')
}
onLoad(applyQuery)
// #ifdef H5
const route = useRoute()
watch(
  () => route.fullPath,
  () => {
    if (route.path === '/pages/pool/atlas') applyQuery(route.query)
  },
  { immediate: true, flush: 'post' },
)
function syncHash() {
  if (readRoutePath() === '/pages/pool/atlas')
    applyQuery(Object.fromEntries(new URLSearchParams(window.location.hash.split('?')[1] || '')))
}
onMounted(() => window.addEventListener('hashchange', syncHash))
onBeforeUnmount(() => window.removeEventListener('hashchange', syncHash))
// #endif
function back() {
  if (getCurrentPages().length > 1) platform.router.back()
  else platform.router.switchTab('/pages/pool/index')
}
</script>
