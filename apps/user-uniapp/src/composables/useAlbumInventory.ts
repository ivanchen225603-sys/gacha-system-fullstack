import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { fetchMyCards, type MyCardItem } from '@/api'
import { useUserStore } from '@/stores/user'
import { atlasGroups, isAtlasCard } from '@/components/archiveLayers'

// Personal progress must include every page, independently of the personal gallery's filters.
export function useAlbumInventory(enabled: () => boolean = () => true) {
  const user = useUserStore()
  const snapshot = ref<{ token: string; cards: Record<string, MyCardItem> }>()
  const failure = ref(false)
  const cards = computed(() =>
    user.accessToken && snapshot.value?.token === user.accessToken
      ? snapshot.value.cards
      : undefined,
  )
  const goldCount = computed(() => atlasGroups[0]!.ids.filter((id) => cards.value?.[id]).length)
  let version = 0
  async function refresh() {
    const token = user.accessToken
    const request = ++version
    failure.value = false
    if (!token || !enabled()) {
      snapshot.value = undefined
      return
    }
    try {
      const found: Record<string, MyCardItem> = {}
      let cursor: string | undefined
      do {
        const page = await fetchMyCards({ size: 50, cursor })
        if (request !== version || token !== user.accessToken) return
        for (const card of page.list)
          if (card.count > 0 && isAtlasCard(card.cardId)) found[card.cardId] = card
        cursor = page.hasMore ? (page.nextCursor ?? undefined) : undefined
      } while (cursor)
      snapshot.value = { token, cards: found }
    } catch {
      if (request === version && token === user.accessToken) {
        snapshot.value = undefined
        failure.value = true
      }
    }
  }
  onShow(refresh)
  return { cards, goldCount, failure, refresh }
}
