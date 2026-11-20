import { requireCard } from '@aichar/game-config'
import type { CardDetail } from '@aichar/shared/schema'

export function previewCard(cardId: string, reason: string): CardDetail {
  const card = requireCard(cardId)
  return {
    card: { ...card, cardId: card.id, count: 0, firstObtainedAt: 0 },
    owned: false,
    count: 0,
    firstObtainedAt: null,
    sources: [],
    convertPreview: { diamond: 0, dust: 0, convertibleCount: 0, disabledReason: reason },
  }
}
