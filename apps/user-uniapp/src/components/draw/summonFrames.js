// The canvas is transparent above the actual card. All coordinates are CSS pixels.
const pi = Math.PI
// Seconds from scene start, then seconds from the gold impact.
export const revealTiming = { openingBurst: 1.95, openingHit: 4.45, goldHit: 0.82, portrait: 0.78, name: 1.22, settle: 1.68 }
const clamp01 = (value) => Math.min(1, Math.max(0, value))
function smooth(value) {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}
function rand(i) {
  const k = Math.sin(i * 19.713 + 8.13) * 40931.73
  return k - Math.floor(k)
}
const stars = Array.from({ length: 155 }, (_, i) => [rand(i + 11), rand(i + 891), rand(i + 453)])
const chunks = Array.from({ length: 18 }, (_, i) => {
  const a = (i * pi) / 9,
    b = ((i + 1) * pi) / 9
  return [a, b, 0.8 + rand(i + 5) * 0.8, rand(i + 44) - 0.5]
})

function halo(ctx, x, y, r, rgb, power) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, 'rgba(' + rgb + ',' + power + ')')
  g.addColorStop(0.25, 'rgba(' + rgb + ',' + power * 0.45 + ')')
  g.addColorStop(1, 'rgba(' + rgb + ',0)')
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, r * 2, r * 2)
}
function sparkle(c, x, y, r, col) {
  c.fillStyle = col
  c.beginPath()
  c.moveTo(x - r, y)
  c.quadraticCurveTo(x, y, x, y - r * 1.35)
  c.quadraticCurveTo(x, y, x + r, y)
  c.quadraticCurveTo(x, y, x, y + r * 1.35)
  c.quadraticCurveTo(x, y, x - r, y)
  c.fill()
}
function trail(c, x, y, span, r, hue, t) {
  c.save()
  c.translate(x, y)
  c.rotate(-0.58)
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 13; i++) {
    const a = i / 12 - 0.5,
      end = span * (0.65 + 0.5 * rand(i + 14)),
      wide = r * (1.1 + 2 * Math.abs(a)),
      curl = Math.sin(t * 6 + i) * r * 0.5
    const g = c.createLinearGradient(-r, 0, end, 0)
    g.addColorStop(0, 'hsla(' + hue + ',96%,73%,.86)')
    g.addColorStop(0.34, 'hsla(' + (hue + 6) + ',100%,62%,.32)')
    g.addColorStop(1, 'hsla(' + hue + ',100%,60%,0)')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(-r * 0.75, 0)
    c.quadraticCurveTo(span * 0.21, a * wide * 3 + curl, end, a * wide * 3.8)
    c.quadraticCurveTo(span * 0.28, a * wide * 1.8 + curl - r * 0.42, -r * 0.75, 0)
    c.fill()
  }
  halo(c, 0, 0, r * 6, hue < 100 ? '255,153,50' : '145,95,255', 0.7)
  sparkle(c, 0, 0, r * 1.8, '#fffaec')
  c.restore()
}
function space(c, w, h, t, speed, sky) {
  c.drawImage(sky, 0, 0, w, h)
  c.lineCap = 'round'
  for (const [u, v, z] of stars) {
    const x = ((u + 2 - t * (0.003 + speed * 0.09) * z) % 1) * w,
      y = ((v + t * (0.003 + speed * 0.12) * z) % 1) * h
    const r = 0.4 + z * 1.15
    c.fillStyle = 'rgba(202,219,255,' + (0.26 + 0.65 * z) + ')'
    if (speed > 0.03) {
      c.strokeStyle = c.fillStyle
      c.lineWidth = r
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + speed * z * w * 0.055, y - speed * z * h * 0.032)
      c.stroke()
    } else if (z > 0.96) {
      sparkle(c, x, y, r * 2.1, '#c1d6fa')
    } else c.fillRect(x, y, r, r)
  }
}
// Draw the disk in two passes, so one arc crosses in front of the stone.
function sealDisk(c, radius, t, front) {
  const release = smooth((t - 1.02) / 0.48)
  c.save()
  c.translate(0, radius * .15)
  c.rotate(-.23)
  c.scale(1 + .48 * release, .29 + .08 * release)
  c.globalCompositeOperation = 'lighter'
  const start = front ? 0 : pi
  const g = c.createLinearGradient(-radius, 0, radius, 0)
  g.addColorStop(0, 'rgba(98,67,200,.08)')
  g.addColorStop(.23, 'rgba(144,91,255,.58)')
  g.addColorStop(.54, 'rgba(251,221,255,.82)')
  g.addColorStop(.80, 'rgba(255,151,100,.64)')
  g.addColorStop(1, 'rgba(236,127,94,.12)')
  c.strokeStyle = g
  for (let band = 0; band < 7; band++) {
    const r = radius * (.78 + band * .043)
    c.lineWidth = radius * (band === 3 ? .035 : .009)
    c.beginPath()
    c.arc(0, 0, r, start, start + pi)
    c.stroke()
  }
  for (let i = 0; i < 36; i++) {
    const a = (rand(i + 32) * 2 * pi + t * (.45 + rand(i + 88))) % (2 * pi)
    if ((a < pi) !== front) continue
    const r = radius * (.79 + .27 * rand(i + 44))
    c.fillStyle = i % 3 ? '#ffd8a1' : '#b6a5ff'
    c.beginPath()
    c.arc(Math.cos(a) * r, Math.sin(a) * r, radius * (.002 + .005 * rand(i)), 0, 2 * pi)
    c.fill()
  }
  c.restore()
}
function stone(c, w, h, t, assets) {
  const opacity = c.globalAlpha,
    size = Math.min(w * 0.83, h * 0.76, 550),
    x = w * 0.5,
    y = h * 0.49,
    burst = clamp01((t - 1.07) / 0.72),
    q = 1 - Math.pow(1 - burst, 2),
    zoom = 0.70 + 0.19 * smooth(t / 1.1) + 0.16 * q
  c.save()
  c.translate(x, y)
  c.scale(zoom, zoom)
  sealDisk(c, size * .96, t, false)
  halo(c, 0, 0, size * 0.78, '115,76,214', 0.26 + 0.28 * smooth(t))
  c.save()
  c.rotate(t * 0.09 - 0.12)
  c.strokeStyle = 'rgba(205,176,114,.38)'
  c.lineWidth = 1
  for (const rr of [0.55, 0.574]) {
    c.beginPath()
    c.arc(0, 0, size * rr, 0.2, pi * 1.84)
    c.stroke()
  }
  for (let i = 0; i < 48; i++) {
    const a = (i * pi) / 24,
      l = i % 4 === 0 ? 0.022 : 0.009
    c.beginPath()
    c.moveTo(Math.cos(a) * size * 0.55, Math.sin(a) * size * 0.55)
    c.lineTo(Math.cos(a) * size * (0.55 + l), Math.sin(a) * size * (0.55 + l))
    c.stroke()
  }
  c.restore()
  const { relic, cloth, shell: shellSkin } = assets
  if (relic) {
    if (burst === 0 || !cloth) c.drawImage(relic, -size / 2, -size / 2, size, size)
    else {
      c.save()
      c.scale(1 + q * 0.11, 1 + q * 0.11)
      c.drawImage(cloth, -size / 2, -size / 2, size, size)
      c.restore()
      for (const [a, b, v, rot] of chunks) {
        const m = (a + b) / 2
        c.save()
        c.translate(
          Math.cos(m) * q * v * size * 0.62,
          Math.sin(m) * q * v * size * 0.62 + burst * burst * size * 0.13,
        )
        c.rotate(rot * q * 0.75)
        c.globalAlpha = opacity * (1 - burst * 0.85)
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(Math.cos(a) * size, Math.sin(a) * size)
        c.lineTo(Math.cos(b) * size, Math.sin(b) * size)
        c.closePath()
        c.clip()
        c.drawImage(shellSkin, -size / 2, -size / 2, size, size)
        c.restore()
      }
    }
  }
  if (t > .24 && t < 1.25) {
    const split = smooth((t - .24) / .81)
    c.save()
    c.globalAlpha *= 1 - smooth((t - 1.07) / .18)
    c.lineJoin = 'round'
    for (let i = 0; i < 4; i++) {
      const angle = i * pi * .5 + .3
      c.beginPath()
      c.moveTo(0, size * .015)
      for (let j = 1; j <= 8; j++) {
        const r = size * .045 * j * split
        const a = angle + (rand(i * 9 + j) - .5) * .51
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r + size * .015)
      }
      c.strokeStyle = 'rgba(174,111,255,.48)'
      c.lineWidth = size * .013 * split
      c.stroke()
      c.strokeStyle = '#fff1cd'
      c.lineWidth = size * .0038 * split
      c.stroke()
    }
    c.restore()
  }
  sealDisk(c, size * .96, t, true)
  const flash = Math.exp(-Math.pow((t - 1.13) / 0.12, 2))
  halo(c, 0, -size * 0.03, size * 0.64, '197,147,255', flash * 0.8)
  const gather = smooth(t / 1.07)
  for (let i = 0; i < 46; i++) {
    const a = rand(i + 300) * pi * 2,
      r = (0.12 + rand(i + 520) * 0.42 + (1 - gather) * .37 + q * (0.2 + rand(i + 15))) * size
    const power = burst ? 1 - burst * 0.75 : smooth((t - 0.4) / 0.65) * 0.48
    c.globalAlpha = opacity * power
    sparkle(c, Math.cos(a) * r, Math.sin(a) * r, (0.6 + rand(i + 97) * 2.4) * (1 + q), '#ffe6a5')
  }
  c.restore()
}
function goldShot(c, w, h, t, artRect, lion) {
  const d = Math.min(w, h),
    x = artRect.x + artRect.w * (lion ? 0.3 : 0.53),
    y = artRect.y + artRect.h * (lion ? 0.67 : 0.27)
  const charge = smooth(t / 0.58),
    hit = revealTiming.goldHit,
    age = t - hit
  if (t < hit) {
    const approach = 1 - smooth(t / .64)
    const tail = 1 - smooth((t - .40) / .34)
    if (tail > .005) trail(c, x + approach * d * .62, y - approach * d * .41,
      Math.hypot(w, h) * .72 * tail, d * .025, 273, t)
    halo(c, x, y, d * (0.52 - 0.42 * charge), '156,65,255', 0.5 * (1 - charge))
    c.save()
    c.translate(x, y)
    c.rotate(-0.2)
    for (let i = 0; i < 36; i++) {
      const a = rand(70 + i) * pi * 2,
        rr = d * (0.024 + (0.23 + 0.4 * rand(i + 24)) * (1 - charge))
      c.strokeStyle = 'rgba(217,164,255,' + (0.12 + 0.68 * (1 - charge)) + ')'
      c.lineWidth = 1 + rand(i + 22)
      c.beginPath()
      c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
      c.lineTo(
        Math.cos(a) * (rr + d * 0.035 * (1 - charge)),
        Math.sin(a) * (rr + d * 0.035 * (1 - charge)),
      )
      c.stroke()
    }
    sparkle(c, 0, 0, d * (0.013 + 0.057 * (1 - charge)), '#deb4ff')
    c.restore()
    return
  }
  const hot = Math.exp(-age * 6),
    front = 1 - Math.exp(-age * 5.7),
    fade = 1 - smooth((age - 0.5) / 0.68)
  c.save()
  c.translate(x, y)
  c.rotate(-0.15)
  c.globalCompositeOperation = 'lighter'
  halo(c, 0, 0, d * (0.18 + 0.62 * front), '255,153,42', 0.75 * hot)
  const blade = Math.exp(-Math.pow((age - 0.115) / 0.14, 2))
  c.save()
  c.scale(1, 0.09)
  halo(c, 0, 0, d * 1.1, '255,137,24', blade * 0.95)
  c.restore()
  for (let j = 0; j < 10; j++) {
    const ang = (j * pi) / 5 + 0.11 + (rand(j + 45) - 0.5) * 0.24,
      tip = d * (0.13 + 0.94 * front) * (0.56 + rand(j + 55) * 0.48),
      base = Math.max(0, tip - d * (0.11 + 0.3 * blade)),
      spread = d * (0.003 + 0.021 * blade)
    c.save()
    c.rotate(ang)
    const beam = c.createLinearGradient(base, 0, tip, 0)
    beam.addColorStop(0, 'rgba(236,98,12,0)')
    beam.addColorStop(0.57, 'rgba(255,139,21,' + 0.68 * blade + ')')
    beam.addColorStop(1, 'rgba(255,222,127,' + 0.95 * blade + ')')
    c.fillStyle = beam
    c.beginPath()
    c.moveTo(base, 0)
    c.lineTo(tip - (tip - base) * 0.23, -spread)
    c.lineTo(tip, 0)
    c.lineTo(tip - (tip - base) * 0.12, spread * 0.45)
    c.fill()
    c.restore()
  }
  for (let i = 0; i < 42; i++) {
    const a = rand(i + 115) * 2 * pi,
      s = 0.4 + 0.48 * rand(i + 248),
      r = d * (0.015 + front * s),
      length = d * (0.09 + 0.27 * rand(i + 812)) * Math.exp(-2.4 * age)
    c.save()
    c.rotate(a)
    const g = c.createLinearGradient(r - length, 0, r, 0)
    g.addColorStop(0, 'rgba(205,99,25,0)')
    g.addColorStop(0.8, 'rgba(252,171,58,' + 0.56 * fade + ')')
    g.addColorStop(1, 'rgba(255,238,174,' + 0.87 * fade + ')')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(r - length, 0)
    c.lineTo(r - length * 0.18, -(0.5 + d * 0.005 * hot))
    c.lineTo(r, 0)
    c.lineTo(r - length * 0.32, 1 + d * 0.002 * hot)
    c.fill()
    c.restore()
  }
  for (let i = 0; i < 2; i++) {
    const phase = Math.max(0, age - i * 0.09),
      rr = d * (0.035 + (1 - Math.exp(-phase * 5.0)) * (0.67 + i * 0.16))
    c.strokeStyle = 'rgba(255,212,127,' + 0.85 * Math.exp(-phase * 3.4) * fade + ')'
    c.lineWidth = 0.8 + d * 0.013 * Math.exp(-phase * 12)
    c.beginPath()
    c.ellipse(0, 0, rr, rr * (i ? 0.6 : 0.94), i * 0.6, -pi * 0.82, pi * 1.12)
    c.stroke()
  }
  if (lion) {
    for (let branch = 0; branch < 4; branch++) {
      c.save()
      c.rotate(-1.35 + branch * 0.82)
      const reach = d * (0.12 + 0.75 * front)
      c.beginPath()
      c.moveTo(0, 0)
      for (let j = 1; j <= 9; j++)
        c.lineTo((reach * j) / 9, (rand(branch * 40 + j * 4) - 0.5) * d * 0.13 * front)
      c.lineJoin = 'round'
      c.strokeStyle = 'rgba(255,158,37,' + 0.76 * fade + ')'
      c.lineWidth = 6 * hot + 1.5
      c.stroke()
      c.strokeStyle = 'rgba(255,248,184,' + 0.94 * fade + ')'
      c.lineWidth = 1.45
      c.stroke()
      c.restore()
    }
  } else {
    const travel = smooth(age / 0.24),
      ax = -d * 0.44 + travel * d * 1.39,
      alpha = 1 - smooth((age - 0.1) / 0.26)
    c.fillStyle = 'rgba(255,230,157,' + alpha + ')'
    c.beginPath()
    c.moveTo(ax - d * 0.65, 0)
    c.lineTo(ax - d * 0.03, -d * 0.005)
    c.lineTo(ax - d * 0.065, -d * 0.018)
    c.lineTo(ax, 0)
    c.lineTo(ax - d * 0.065, d * 0.018)
    c.lineTo(ax - d * 0.03, d * 0.005)
    c.fill()
  }
  sparkle(c, 0, 0, d * 0.16 * hot, '#fff1c6')
  c.restore()
  if (age > 0.07) {
    const k = smooth((age - 0.07) / 0.66),
      reach = Math.hypot(w, h) * 1.35 * k
    if (reach < 0.1) return
    c.save()
    c.globalCompositeOperation = 'destination-out'
    const faceX = lion ? artRect.x + artRect.w * 0.58 : x,
      faceY = lion ? artRect.y + artRect.h * 0.33 : y
    const g = c.createRadialGradient(faceX, faceY, 0, faceX, faceY, reach)
    g.addColorStop(0, '#000')
    g.addColorStop(0.81, '#000')
    g.addColorStop(1, 'transparent')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.restore()
  }
  const unveil = age - revealTiming.portrait
  if (unveil >= 0 && unveil < 0.85) {
    // The fan opens outside the portrait so the face stays legible on the downbeat.
    const spread = 1 - Math.exp(-6 * unveil)
    const light = (1 - smooth(unveil / 0.85)) * Math.min(1, unveil / 0.045)
    const cx = artRect.x + artRect.w * 0.5, cy = artRect.y + artRect.h * 0.47
    c.save()
    c.translate(cx, cy)
    for (let i = 0; i < 16; i++) {
      const a = (i + (lion ? 0.58 : 0.14)) * pi / 8
      const inner = artRect.w * (0.38 + 0.19 * rand(i + 15))
      const outer = inner + d * (0.14 + 0.36 * rand(i + 94)) * (0.18 + spread)
      c.save()
      c.rotate(a)
      const g = c.createLinearGradient(inner, 0, outer, 0)
      g.addColorStop(0, 'rgba(255,238,185,0)')
      g.addColorStop(0.31, 'rgba(255,218,142,' + light * 0.42 + ')')
      g.addColorStop(1, 'rgba(255,165,74,0)')
      c.fillStyle = g
      c.beginPath()
      c.moveTo(inner, 0)
      c.lineTo(outer, -d * 0.021)
      c.lineTo(outer + d * 0.05, d * 0.014)
      c.fill()
      c.globalAlpha = light
      sparkle(c, outer, 0, 1.2 + rand(i + 19) * 2.2, '#ffe7aa')
      c.restore()
    }
    c.restore()
  }
}
function paintOpening(c, w, h, t, rect, assets, gold) {
  // The cracks get a longer lead-in; the fragments keep their snap after release.
  const sealTime = t < revealTiming.openingBurst
    ? t * 1.07 / revealTiming.openingBurst
    : 1.07 + (t - revealTiming.openingBurst)
  const launch = revealTiming.openingBurst + .25,
    contact = revealTiming.openingHit,
    clear = contact + .90
  const pw = rect.w,
    ph = rect.h,
    ax = rect.x + pw,
    ay = rect.y
  const len = Math.hypot(pw, ph) || 1,
    d = Math.min(w, h)
  const lift = Math.min(pw * 0.39, (ay * 0.82 * pw) / Math.max(1, ph), (w - ax) * 0.88)
  function position(s) {
    if (s < contact) {
      const progress = clamp01((s - launch) / (contact - launch)),
        u = progress * (.62 + .38 * progress),
        v = 1 - u
      const p0 = [w * 0.5, h * 0.49],
        p1 = [w * .88, h * -.06],
        p2 = [ax + lift, ay - (lift * ph) / Math.max(1, pw)]
      return {
        x: v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * ax,
        y: v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * ay,
      }
    }
    const u = (s - contact) / (clear - contact)
    const entry = (((3 * lift * 1.38) / Math.max(1, pw)) * (clear - contact)) / (contact - launch),
      exit = 0.78
    const q =
      u < 1
        ? ((entry + exit - 2) * u + (3 - 2 * entry - exit)) * u * u + entry * u
        : 1 + 0.21 * (1 - Math.exp((-(u - 1) * exit) / 0.21))
    return { x: ax - pw * q, y: ay + ph * q, q }
  }
  const head = position(t),
    q = head.q ?? -0.1
  const veil = 1 - smooth((t - clear) / 0.43)
  if (veil > 0) {
    c.save()
    c.globalAlpha = veil
    const dive = smooth((t - launch) / (contact - launch))
    const zoom = 1 + dive * .37
    c.translate(w * .67 * (1 - zoom), h * .22 * (1 - zoom))
    c.scale(zoom, zoom)
    space(c, w, h, t, 0.82 * dive, assets.sky)
    c.restore()
  }
  if (assets.hall && sealTime < 1.84) {
    const hall = assets.hall
    const lift = smooth((sealTime - .85) / .99)
    const scale = Math.max(h / hall.height, w / (hall.width * 1.55)) * (1 + lift * .19)
    const dh = hall.height * scale
    const dw = Math.max(w, hall.width * scale)
    // Keep the brass dais under the floating seal, including in short landscape windows.
    const top = Math.min(0, Math.max(h - dh, h * .84 - dh * .69)) + h * lift * .16
    c.save()
    c.globalAlpha = 1 - smooth((sealTime - 1.09) / .75)
    c.drawImage(hall, (w - dw) / 2, top, dw, dh)
    halo(c, w * .5, h * .65, d * .45, '162,114,254', .34)
    c.restore()
  }
  // Cut through the star field along the meteor path. The actual card is already behind it.
  if (q >= 0) {
    c.save()
    c.beginPath()
    c.rect(ax - pw - 1, ay - 1, pw + 2, ph + 2)
    c.clip()
    const grad = c.createLinearGradient(ax, ay, ax - pw, ay + ph)
    const cut = clamp01(q)
    grad.addColorStop(0, '#fff')
    grad.addColorStop(clamp01(cut - 0.035), '#fff')
    grad.addColorStop(clamp01(cut + 0.035), 'transparent')
    grad.addColorStop(1, 'transparent')
    c.globalCompositeOperation = 'destination-out'
    c.fillStyle = q >= 1 ? '#fff' : grad
    c.fillRect(ax - pw - 1, ay - 1, pw + 2, ph + 2)
    c.restore()
  }
  if (sealTime < 1.98) {
    c.save()
    c.globalAlpha = 1 - smooth((sealTime - 1.48) / 0.5)
    stone(c, w, h, sealTime, assets)
    c.restore()
  }
  if (t >= launch - 0.13) {
    const energy = smooth((t - launch + 0.13) / 0.34) * (1 - smooth((t - clear + 0.04) / 0.49))
    const mix = smooth((t - contact + 0.12) / 0.72),
      ignition = smooth((t - contact + .48) / .42),
      hue = gold ? 263 + 139 * ignition : 263 - 50 * mix
    c.save()
    c.globalCompositeOperation = 'lighter'
    // The comet tail follows the local tangent all the way into the card.
    const flight = smooth((t - launch) / .38) * (1 - smooth((t - contact) / .32))
    if (flight > .005) {
      const behind = position(t - .035)
      c.save()
      c.translate(head.x, head.y)
      c.rotate(Math.atan2(behind.y - head.y, behind.x - head.x) + .58)
      c.globalAlpha = flight
      trail(c, 0, 0, Math.min(w, h * 1.5) * .65, d * .026, hue % 360, t)
      c.restore()
    }
    if (q >= 0 && q <= 1.05) {
      c.save()
      c.beginPath()
      c.rect(ax - pw, ay, pw, ph)
      c.clip()
      const dx = -pw / len,
        dy = ph / len,
        width = len * 0.065
      const g = c.createLinearGradient(
        head.x - dx * width,
        head.y - dy * width,
        head.x + dx * width,
        head.y + dy * width,
      )
      g.addColorStop(0, 'transparent')
      g.addColorStop(0.38, 'hsla(' + hue + ',95%,75%,.10)')
      g.addColorStop(0.53, 'hsla(' + hue + ',98%,85%,.39)')
      g.addColorStop(0.57, 'hsla(' + hue + ',95%,80%,.12)')
      g.addColorStop(1, 'transparent')
      c.fillStyle = g
      c.fillRect(ax - pw, ay, pw, ph)
      c.restore()
    }
    const tail = 0.42 - 0.19 * mix
    for (let k = 0; k < 3; k++) {
      const count = 20
      for (let j = 1; j <= count; j++) {
        const v = j / count,
          a = position(t - tail * (1 - (j - 1) / count)),
          b = position(t - tail * (1 - v))
        c.lineWidth =
          (k === 0 ? 0.027 : k === 1 ? 0.009 : 0.0033) * d * (0.11 + 0.89 * v) * (0.95 - 0.23 * mix)
        c.strokeStyle =
          'hsla(' +
          hue +
          ',95%,' +
          (k === 2 ? 95 : 69) +
          '%,' +
          energy * v * v * [0.16, 0.55, 0.94][k] +
          ')'
        c.lineCap = 'round'
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(b.x, b.y)
        c.stroke()
      }
    }
    const radius = d * (0.013 + 0.005 * Math.exp(-Math.pow((t - contact) / 0.13, 2)))
    c.globalAlpha = energy
    halo(c, head.x, head.y, radius * 7, gold && ignition > .75 ? '255,179,84' : '155,147,255', 0.78)
    sparkle(c, head.x, head.y, radius * 1.9, '#fff8fe')
    for (let i = 0; i < 16; i++) {
      const phase = (rand(405 + i) + (t - launch) * 1.9) % 1
      if (phase < 0) continue
      const pt = position(t - phase * tail),
        spread = phase * d * 0.043
      c.globalAlpha = energy * (1 - phase) * 0.65
      sparkle(
        c,
        pt.x + (rand(205 + i) - 0.5) * spread,
        pt.y + (rand(305 + i) - 0.5) * spread,
        0.6 + rand(i) * 1.4,
        '#e4dcfc',
      )
    }
    c.restore()
  }
}

export function paintFrame(ctx, width, height, time, scene, assets, lion) {
  const largePortrait = scene !== 'open' && !(width >= height && height <= 520)
  const w = largePortrait ? Math.min(width * 0.82, height * 0.47, 490) : Math.min(width * 0.66, height * 0.36, 350),
    h = (w * 4) / 3
  const rect = { x: (width - w) / 2, y: height * 0.46 - h / 2, w, h }
  ctx.clearRect(0, 0, width, height)
  if (scene !== 'gold') {
    paintOpening(ctx, width, height, time, rect, assets, scene === 'openGold')
    if (scene === 'openGold' && time >= revealTiming.openingHit)
      goldShot(ctx, width, height, time - revealTiming.openingHit + revealTiming.goldHit, rect, lion)
  } else {
    space(ctx, width, height, time, 0, assets.sky)
    goldShot(ctx, width, height, time, rect, lion)
  }
}
