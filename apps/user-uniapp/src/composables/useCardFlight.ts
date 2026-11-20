import { nextTick, onBeforeUnmount, ref, type ComponentPublicInstance } from 'vue'

export interface CardBox {
  left: number
  top: number
  width: number
  height: number
}
export interface CardOrigin {
  key: string
  cardId: string
  image: string
  source: CardBox
  hero?: CardBox
}
let lastOrigin: CardOrigin | undefined
let serial = 0
export function rememberCard(cardId: string, image: string, source: CardBox): CardOrigin {
  return (lastOrigin = { key: String(++serial), cardId, image, source })
}
export function findOrigin(key: string | undefined, cardId: string) {
  if (lastOrigin?.key === key && lastOrigin?.cardId === cardId) return lastOrigin
}
export function cardBox(
  page: ComponentPublicInstance,
  selector: string,
): Promise<CardBox | undefined> {
  return new Promise((resolve) => {
    uni
      .createSelectorQuery()
      .in(page)
      .select(selector)
      .boundingClientRect((value) => {
        const box = Array.isArray(value) ? value[0] : value
        const { left, top, width = 0, height = 0 } = box ?? {}
        resolve(
          left != null && top != null && width > 0 && height > 0
            ? { left, top, width, height }
            : undefined,
        )
      })
      .exec()
  })
}

// Each page owns its overlay. Measuring the destination again on return preserves the
// exact duplicate card and accommodates scroll or orientation changes.
export function useCardFlight() {
  const flight = ref<{ image: string; box: CardBox; returning: boolean; moving: boolean }>()
  let frameTimer: ReturnType<typeof setTimeout>, finishTimer: ReturnType<typeof setTimeout>
  function clear() {
    clearTimeout(frameTimer)
    clearTimeout(finishTimer)
    flight.value = undefined
  }
  function play(image: string, from: CardBox, to: CardBox, returning = false) {
    clear()
    flight.value = { image, box: from, returning, moving: false }
    void nextTick(() => {
      if (!flight.value) return
      frameTimer = setTimeout(() => {
        flight.value = { image, box: to, returning, moving: true }
        finishTimer = setTimeout(clear, 610)
      }, 32)
    })
  }
  onBeforeUnmount(clear)
  return { flight, play, clear }
}
