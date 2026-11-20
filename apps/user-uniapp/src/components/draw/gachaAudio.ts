import { mediaUrl } from '@aichar/platform'
import { ref } from 'vue'
import { useSettingsStore } from '@/stores/settings'

const clips = ['temple-charge', 'temple-charge-opening', 'meteor-ascent-opening', 'saint-arrival'] as const
type Clip = typeof clips[number]
const asset = (clip: Clip) => '/static/summon/audio/' + clip + '.mp3'
export const needsSoundGesture = ref(false)

let generation = 0
let release: (() => void) | undefined

export function stopDrawSound(): void {
  generation++
  release?.()
  release = undefined
}

// #ifdef H5
let context: AudioContext | undefined
const buffers = new Map<Clip, Promise<AudioBuffer>>()

function webContext(): AudioContext | undefined {
  if (!context) {
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    context = new Ctor()
    const ctx = context
    ctx.onstatechange = () => { needsSoundGesture.value = ctx.state !== 'running' }
    needsSoundGesture.value = ctx.state !== 'running'
  }
  return context
}

function loadClip(ctx: AudioContext, clip: Clip): Promise<AudioBuffer> {
  let buffer = buffers.get(clip)
  if (!buffer) {
    buffer = fetch(new URL(asset(clip).slice(1), document.baseURI)).then(async response => {
      if (!response.ok) throw new Error('Audio asset ' + response.status)
      return ctx.decodeAudioData(await response.arrayBuffer())
    }).catch(error => {
      buffers.delete(clip)
      throw error
    })
    buffers.set(clip, buffer)
  }
  return buffer
}

async function playWeb(clip: Clip, id: number, gain: number): Promise<void> {
  const ctx = webContext()
  if (!ctx || ctx.state !== 'running' || document.hidden) return
  const due = ctx.currentTime
  const buffer = await loadClip(ctx, clip)
  const offset = ctx.currentTime - due
  if (id !== generation || document.hidden || ctx.state !== 'running' || offset >= buffer.duration) return
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const level = ctx.createGain()
  const now = ctx.currentTime
  level.gain.setValueAtTime(0, now)
  level.gain.linearRampToValueAtTime(gain, now + .004)
  source.connect(level)
  level.connect(ctx.destination)
  release = () => {
    level.gain.cancelScheduledValues(ctx.currentTime)
    level.gain.setTargetAtTime(0, ctx.currentTime, .006)
    source.stop(ctx.currentTime + .028)
  }
  source.onended = () => {
    source.disconnect()
    level.disconnect()
    if (generation === id) release = undefined
  }
  // Even on a cold cache the arrival needs its initial drum attack.
  source.start(now, clip === 'saint-arrival' ? 0 : offset)
}
// #endif

// Prime from the draw/replay tap, before navigation or an awaited HTTP request.
export function prepareDrawSound(): void {
  if (!useSettingsStore().drawSound) return
  // #ifdef H5
  try {
    const ctx = webContext()
    if (!ctx) return
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    for (const clip of clips) void loadClip(ctx, clip).catch(() => {})
  } catch { /* Audio is optional on restricted webviews. */ }
  // #endif
}

export function playDrawSound(clip: Clip, gain = 1): void {
  stopDrawSound()
  if (!useSettingsStore().drawSound) return
  const id = generation
  // #ifdef H5
  void playWeb(clip, id, gain).catch(() => {})
  // #endif
  // #ifndef H5
  try {
    const player = uni.createInnerAudioContext()
    release = () => player.destroy()
    const ended = () => { if (generation === id) stopDrawSound() }
    player.onEnded(ended)
    player.onError(ended)
    player.volume = gain
    player.src = mediaUrl(asset(clip))
    player.play()
  } catch { stopDrawSound() }
  // #endif
}
