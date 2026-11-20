import { CARDS, findCard } from '@aichar/game-config'

export const armorLayers = ['back', 'wing', 'front'] as const

export const atlasPath = '/pages/pool/atlas'
const armorGroups = [
  {
    name: '黄金十二宫',
    ids: [
      'c5_07',
      'c5_11',
      'c5_08',
      'c5_12',
      'c5_02',
      'c5_04',
      'c5_13',
      'c5_06',
      'c5_01',
      'c5_14',
      'c5_05',
      'c5_15',
    ],
  },
  { name: '青铜五小强', ids: ['c4_01', 'c4_02', 'c4_03', 'c4_04', 'c4_05'] },
]
const layeredCards = new Set(armorGroups.flatMap((group) => group.ids))
const otherSeries = new Map<string, string[]>()
for (const card of CARDS) {
  if (layeredCards.has(card.id)) continue
  const ids = otherSeries.get(card.series) ?? []
  ids.push(card.id)
  otherSeries.set(card.series, ids)
}
export const atlasGroups = [
  ...armorGroups,
  ...Array.from(otherSeries, ([name, ids]) => ({ name, ids })),
]

export function isAtlasCard(cardId: string) {
  return !!findCard(cardId)
}

export function poolCardPath(cardId: string) {
  const path = '/pages/collection/detail?cardId=' + encodeURIComponent(cardId)
  return isAtlasCard(cardId) ? path + '&from=atlas' : path
}

// These spells, crystals and chains pass in front of the armor in the illustration.
const effectsInFront = new Set([
  'c5_05',
  'c5_07',
  'c5_08',
  'c5_14',
  'c5_15',
  'c4_01',
  'c4_03',
  'c4_04',
])
export function armorLayerOrder(cardId: string, layer: (typeof armorLayers)[number]) {
  if (layer === 'wing' && effectsInFront.has(cardId)) return 3
  return armorLayers.indexOf(layer)
}

export function hasArmorLayers(cardId: string, image: string): boolean {
  return (
    layeredCards.has(cardId) &&
    image.split('?')[0]?.endsWith('/static/cards/' + cardId + '.jpg') === true
  )
}
