"use client"

import { useEffect, useRef } from "react"

/** Low-res fog buffer. Ignores devicePixelRatio so mobile does not render 2–3× pixels. */
const FOG_W = 160
const FOG_H = 214
const YFRAC = 0.60
const GAIN = 0.78
const SR = 210
const SG = 216
const SB = 222
const MASK_SRC = "/images/sky-mask.png"

/**
 * On a 390×844 cover crop of the 864×1152 still, 92% horizontal aligns with x=224,
 * keeping the carved leaf and gloved hand in frame on 9:16 phones.
 */
const BG_OBJECT_POSITION = "92% 50%"

function fade(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function hash3(ix: number, iy: number, iz: number, seed: number) {
  let n =
    (Math.imul(ix | 0, 374761393) +
      Math.imul(iy | 0, 668265263) +
      Math.imul(iz | 0, 1274126177) +
      Math.imul(seed | 0, 1103515245)) >>>
    0
  n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0
  n = (n ^ (n >>> 16)) >>> 0
  return n / 4294967295
}

function vnoise3(x: number, y: number, z: number, seed: number) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const z0 = Math.floor(z)
  const xf = fade(x - x0)
  const yf = fade(y - y0)
  const zf = fade(z - z0)
  const c = (dx: number, dy: number, zi: number) => hash3(x0 + dx, y0 + dy, zi, seed)
  const x00 = c(0, 0, z0) + (c(1, 0, z0) - c(0, 0, z0)) * xf
  const x10 = c(0, 1, z0) + (c(1, 1, z0) - c(0, 1, z0)) * xf
  const x01 = c(0, 0, z0 + 1) + (c(1, 0, z0 + 1) - c(0, 0, z0 + 1)) * xf
  const x11 = c(0, 1, z0 + 1) + (c(1, 1, z0 + 1) - c(0, 1, z0 + 1)) * xf
  const y0v = x00 + (x10 - x00) * yf
  const y1v = x01 + (x11 - x01) * yf
  return y0v + (y1v - y0v) * zf
}

function fbm(x: number, y: number, z: number, seed: number, octaves: number) {
  let v = 0
  let a = 0.5
  let freq = 1
  let tot = 0
  for (let i = 0; i < octaves; i++) {
    v += a * vnoise3(x * freq, y * freq, z * freq * 0.85 + i * 19.17, seed + i * 97)
    tot += a
    a *= 0.5
    freq *= 2.03
  }
  return v / tot
}

function fogDensity(x: number, y: number, t: number) {
  // Faster incommensurate drift so banks visibly travel, plus a slow aperiodic
  // swell (two low-frequency FBMs, never a sine pulse) so density thickens then
  // thins irregularly. Peak alpha is capped so the UI stays readable.
  const warp = fbm(x * 0.55 + t * 0.018, y * 0.55 + t * 0.014, t * 0.016, 404, 3)
  const bank = fbm(x * 0.72 + warp * 0.65 + t * 0.058, y * 0.72 + t * 0.072, t * 0.034, 110, 3)
  const mid = fbm(x * 1.7 + warp * 0.30 - t * 0.038, y * 1.55 + t * 0.048, t * 0.028, 202, 3)
  const fine = fbm(x * 4.2 + t * 0.062, y * 3.6 + t * 0.028, t * 0.040, 303, 3)
  let d = 0.5 * bank + 0.32 * mid + 0.18 * fine
  d = Math.max(0, Math.min(1, (d - 0.26) / 0.54))
  d = d * d * (3 - 2 * d)
  const env = fbm(x * 0.45 + t * 0.012, y * 0.40 + t * 0.016, t * 0.028, 505, 3)
  const swell = fbm(x * 0.16 + t * 0.0058, y * 0.14 + t * 0.0044, t * 0.0072, 808, 3)
  const swell2 = fbm(x * 0.09 - t * 0.0033, y * 0.11 + t * 0.0026, t * 0.0051, 909, 2)
  let breath = 0.62 * swell + 0.38 * swell2
  breath = breath * breath * (3 - 2 * breath)
  return d * (0.28 + 0.42 * env + 0.7 * breath)
}

function loadMask(width: number, height: number): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const off = document.createElement("canvas")
        off.width = width
        off.height = height
        const octx = off.getContext("2d")
        if (!octx) {
          resolve(null)
          return
        }
        octx.drawImage(img, 0, 0, width, height)
        resolve(octx.getImageData(0, 0, width, height).data)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = MASK_SRC
  })
}

/**
 * Fixed home-page art: approved carved-leaf still, non-repeating silver fog in the
 * sky opening and softly across the wall above the hood and the left slab, and a
 * 40% navy veil. Pointer-events none so it never blocks the UI.
 */
export function BackgroundArt() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    canvas.width = FOG_W
    canvas.height = FOG_H
    const ctx = canvas.getContext("2d", { alpha: true })
    if (!ctx) return

    const reduceMq = window.matchMedia("(prefers-reduced-motion: reduce)")
    let mask: Uint8ClampedArray | null = null
    let running = false
    let t0 = 0
    let pausedAt = 0
    let raf = 0
    let cancelled = false

    const prefersReduce = () => reduceMq.matches

    function drawFog(t: number) {
      if (!ctx) return
      const img = ctx.createImageData(FOG_W, FOG_H)
      const data = img.data
      const yMax = Math.ceil(FOG_H * YFRAC)
      for (let y = 0; y < yMax; y++) {
        const yn = y / (FOG_H - 1)
        for (let x = 0; x < FOG_W; x++) {
          const i = (y * FOG_W + x) * 4
          const m = mask ? mask[i] / 255 : yn < 0.38 ? 1 : 0
          if (m < 0.02) continue
          const d = fogDensity(x / (FOG_W - 1), yn, t)
          const a = Math.max(0, Math.min(0.88, d * m * GAIN))
          if (a < 0.01) continue
          data[i] = SR
          data[i + 1] = SG
          data[i + 2] = SB
          data[i + 3] = Math.round(a * 255)
        }
      }
      ctx.putImageData(img, 0, 0)
    }

    function tick(now: number) {
      if (!running) return
      drawFog((now - t0) / 1000)
      raf = requestAnimationFrame(tick)
    }

    function setMotion(on: boolean) {
      if (on && !prefersReduce()) {
        if (!running) {
          t0 = performance.now() - pausedAt * 1000
          running = true
          raf = requestAnimationFrame(tick)
        }
      } else if (running) {
        pausedAt = (performance.now() - t0) / 1000
        running = false
        if (raf) cancelAnimationFrame(raf)
        raf = 0
      }
    }

    function onVisibility() {
      if (document.hidden) setMotion(false)
      else if (!prefersReduce()) setMotion(true)
    }

    function onReduceChange() {
      if (prefersReduce()) {
        setMotion(false)
        drawFog(pausedAt)
      } else if (!document.hidden) {
        setMotion(true)
      }
    }

    document.addEventListener("visibilitychange", onVisibility)
    if (typeof reduceMq.addEventListener === "function") {
      reduceMq.addEventListener("change", onReduceChange)
    } else {
      reduceMq.addListener(onReduceChange)
    }

    loadMask(FOG_W, FOG_H).then((loaded) => {
      if (cancelled) return
      mask = loaded
      drawFog(0)
      if (!prefersReduce() && !document.hidden) setMotion(true)
    })

    return () => {
      cancelled = true
      setMotion(false)
      document.removeEventListener("visibilitychange", onVisibility)
      if (typeof reduceMq.removeEventListener === "function") {
        reduceMq.removeEventListener("change", onReduceChange)
      } else {
        reduceMq.removeListener(onReduceChange)
      }
    }
  }, [])

  return (
    <div className="pointer-events-none fixed inset-0" aria-hidden="true">
      <picture>
        <source srcSet="/images/bg-leaf.webp" type="image/webp" />
        <img
          src="/images/bg-leaf.jpg"
          alt=""
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
          style={{ objectPosition: BG_OBJECT_POSITION }}
        />
      </picture>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-[#001F3F]/40" />
    </div>
  )
}
