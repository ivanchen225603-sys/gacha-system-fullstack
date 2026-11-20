import { revealTiming, paintFrame } from './summonFrames.js'

const textures = { sky: 'summon/sky.jpg', relic: 'summon/relic.png', cloth: 'summon/cloth.png', shell: 'summon/shell.png' }
const loadTimeout = 7000
const playbackGrace = 1200

function impactAt(scene) {
  return scene === 'gold' ? revealTiming.goldHit : revealTiming.openingHit
}

function durationOf(scene) {
  return impactAt(scene) + (scene === 'open' ? 1.36 : revealTiming.settle)
}

export function maxFilmTime(scene) {
  return loadTimeout + Math.ceil(durationOf(scene) * 1000) + playbackGrace + 500
}

// Images must be created by the same canvas on WeChat. The webview uses Image.
export function playFilm(host, scene, lion, cue, complete) {
  let active = true
  let painted = false
  const images = {}
  const gold = scene !== 'open'
  const hit = impactAt(scene)
  const duration = durationOf(scene)
  let request,
    deadline,
    started,
    burst = false,
    impact = false,
    portrait = false,
    caption = false
  const stop = () => {
    active = false
    clearTimeout(deadline)
    if (request != null) host.cancel(request)
  }
  const finish = () => {
    if (!active) return
    stop()
    complete()
  }
  function frame() {
    if (!active) return
    request = undefined
    if (host.detached?.()) {
      stop()
      return
    }
    try {
      drawFrame()
    } catch {
      finish()
    }
  }
  function drawFrame() {
    const now = Date.now()
    if (started === undefined) started = now
    const ms = now - started
    const { width, height } = host.size()
    if (width > 0 && height > 0) {
      const ctx = host.canvas.getContext('2d')
      if (!ctx) {
        finish()
        return
      }
      const scale = Math.min(host.dpr || 1, 1.55)
      const w = Math.round(width * scale),
        h = Math.round(height * scale)
      if (host.canvas.width !== w || host.canvas.height !== h) {
        host.canvas.width = w
        host.canvas.height = h
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      paintFrame(ctx, width, height, ms / 1000, scene, images, lion)
      if (!painted) {
        painted = true
        cue('ready')
      }
    }
    const time = ms / 1000
    if (painted && !burst && scene !== 'gold' && time >= revealTiming.openingBurst && time < hit) {
      burst = true
      cue('burst')
    }
    if (painted && !impact && time >= hit) {
      impact = true
      cue('impact')
    }
    if (painted && gold && !portrait && time >= hit + revealTiming.portrait) {
      portrait = true
      cue('portrait')
    }
    if (!caption && time >= hit + (gold ? revealTiming.name : .66)) {
      caption = true
      cue('caption')
    }
    if (time >= duration) finish()
    else request = host.request(frame)
  }
  deadline = setTimeout(finish, loadTimeout)
  Promise.all(
    Object.entries(scene === 'gold' ? { sky: textures.sky } : { ...textures, hall: 'observatory/gallery.webp' }).map(
      ([key, file]) =>
        new Promise((resolve, reject) => {
          const img = host.image()
          img.onload = () => {
            images[key] = img
            resolve()
          }
          img.onerror = key === 'hall' ? () => resolve() : reject
          img.src = host.asset(file)
        }),
    ),
  )
    .then(() => {
      if (!active) return
      clearTimeout(deadline)
      deadline = setTimeout(finish, Math.ceil(duration * 1000) + playbackGrace)
      request = host.request(frame)
    })
    .catch(finish)
  return stop
}

export function webviewFilm(element, scene, lion, cue, complete) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none'
  element.appendChild(canvas)
  const stop = playFilm(
    {
      canvas,
      size: () => element.getBoundingClientRect(),
      dpr: window.devicePixelRatio,
      request: (callback) => window.requestAnimationFrame(callback),
      cancel: (id) => window.cancelAnimationFrame(id),
      detached: () => !canvas.isConnected,
      image: () => new Image(),
      asset: (file) => new URL('static/' + file, document.baseURI).href,
    },
    scene,
    lion,
    cue,
    complete,
  )
  return () => {
    stop()
    canvas.remove()
  }
}
