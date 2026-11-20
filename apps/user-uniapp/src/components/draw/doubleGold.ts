import { requireCard } from '@aichar/game-config'
import type { CardDetail, DrawnCard } from '@aichar/shared/schema'
import { previewCard } from '../previewCard'

export const doubleGoldBatch = 'showcase-double-gold'
export const doubleGoldPath = '/pages/draw/result?batchId=' + doubleGoldBatch
export const doubleGoldTitle = '双金十连体验'
// This is an authored replay, ordered by reveal position, independent of account draws.
const sequence = [
  'c5_01',
  'c3_01',
  'c2_01',
  'c4_01',
  'c3_02',
  'c5_02',
  'c2_02',
  'c3_03',
  'c4_02',
  'c2_03',
]

export function doubleGoldCards(): DrawnCard[] {
  return sequence.map((id, i) => ({
    ...requireCard(id),
    cardId: id,
    seq: i + 1,
    isUp: false,
    isNew: false,
    isPityTriggered: false,
    pityType: 0,
  }))
}

export function showcaseCardKey(id: string) {
  return doubleGoldBatch + '-' + id
}

export function showcaseDetail(key: string): { detail: CardDetail; position: number } | undefined {
  const index = sequence.findIndex((id) => showcaseCardKey(id) === key)
  if (index < 0) return
  return {
    position: index + 1,
    detail: previewCard(sequence[index]!, '演出体验'),
  }
}
