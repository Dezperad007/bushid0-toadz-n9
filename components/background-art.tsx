"use client"

import { useEffect, useRef, useState } from "react"

/** Approved E7 loop: carved TABOSHI leaf, gloved hand, silver fog, slow gold glints in the grooves. */
const VIDEO_DESKTOP = "/video/bg-leaf-e7.mp4"
const VIDEO_MOBILE = "/video/bg-leaf-e7-720.mp4"
const POSTER_WEBP = "/images/bg-leaf-e7.webp"
const POSTER_JPG = "/images/bg-leaf-e7.jpg"

/**
 * Framing (source is 3:4 portrait, 1080×1440; sky + fog are the top ~36%, the leaf spans
 * rows 560–985 and the hand ends near row 1160):
 *  - Portrait phones: cover, anchored top/right so the sky, fog, hood, hand and the whole
 *    leaf (right edge x≈1075) stay in frame. Only the left of the cloak and the sand crop.
 *  - Landscape (≥1:1): plain cover would show only ~47% of the height, so the clip is drawn
 *    at 1240/1440 of its height (rows 0–1240: sky, fog, hood, leaf, hand; cloak hem and sand
 *    cropped), centered, with side edges feathered into a blurred, darkened poster fill.
 */
const CSS = `
.bg-art-fill{display:none;position:absolute;inset:0;width:100%;height:100%;object-fit:cover;
  transform:scale(1.15);filter:blur(46px) brightness(.6) saturate(.9)}
.bg-art-media{position:absolute;inset:0}
.bg-art-media img,.bg-art-media video{position:absolute;inset:0;width:100%;height:100%;
  object-fit:cover;object-position:100% 0%}
.bg-art-media video{opacity:0;transition:opacity 900ms ease}
.bg-art-media video[data-playing="true"]{opacity:1}
@media (min-aspect-ratio:1/1){
  .bg-art-fill{display:block}
  .bg-art-media{inset:auto;top:0;left:50%;transform:translateX(-50%);
    height:116.1vh;height:116.1dvh;aspect-ratio:3/4;
    -webkit-mask-image:linear-gradient(to right,transparent 0,#000 9%,#000 91%,transparent 100%);
    mask-image:linear-gradient(to right,transparent 0,#000 9%,#000 91%,transparent 100%)}
  .bg-art-media img,.bg-art-media video{object-fit:fill}
}
`

/**
 * Fixed home-page art: poster first (LCP), then the muted looping video once the page is
 * idle. Video is skipped for prefers-reduced-motion and data-saver, paused when the tab is
 * hidden, and the poster stays if autoplay is blocked. The video already carries the
 * drifting fog, so the old canvas fog is gone. Pointer-events none; 40% navy veil stays.
 */
export function BackgroundArt() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [reduce, setReduce] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReduce(mq.matches)
    const on = () => setReduce(mq.matches)
    if (typeof mq.addEventListener === "function") mq.addEventListener("change", on)
    else mq.addListener(on)
    return () => {
      if (typeof mq.removeEventListener === "function") mq.removeEventListener("change", on)
      else mq.removeListener(on)
    }
  }, [])

  useEffect(() => {
    if (!mounted || reduce) return
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } }
    if (nav.connection?.saveData) return
    const video = videoRef.current
    if (!video) return

    let cancelled = false
    let started = false
    let retryBound = false
    const small = window.matchMedia("(max-width: 820px), (max-height: 520px)").matches

    const tryPlay = () => {
      const p = video.play()
      if (p && typeof p.catch === "function") p.catch(() => bindRetry())
    }
    const retry = () => {
      unbindRetry()
      if (!document.hidden) tryPlay()
    }
    function bindRetry() {
      if (retryBound || cancelled) return
      retryBound = true
      for (const ev of ["pointerdown", "touchstart", "keydown"]) window.addEventListener(ev, retry, { once: true, passive: true })
    }
    function unbindRetry() {
      retryBound = false
      for (const ev of ["pointerdown", "touchstart", "keydown"]) window.removeEventListener(ev, retry)
    }
    const onPlaying = () => video.setAttribute("data-playing", "true")
    const onVisibility = () => {
      if (!started) return
      if (document.hidden) video.pause()
      else tryPlay()
    }
    const start = () => {
      if (cancelled || started) return
      started = true
      video.muted = true
      video.defaultMuted = true
      video.setAttribute("muted", "")
      video.src = small ? VIDEO_MOBILE : VIDEO_DESKTOP
      video.load()
      if (!document.hidden) tryPlay()
    }

    video.addEventListener("playing", onPlaying)
    document.addEventListener("visibilitychange", onVisibility)

    // Poster first; start the video once the page is idle so it never competes with LCP.
    let idle = 0
    let timer = 0
    const schedule = () => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
      if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 2500 })
      else timer = window.setTimeout(start, 800)
    }
    if (document.readyState === "complete") schedule()
    else window.addEventListener("load", schedule, { once: true })

    return () => {
      cancelled = true
      unbindRetry()
      window.removeEventListener("load", schedule)
      if (idle && "cancelIdleCallback" in window) (window as Window & { cancelIdleCallback: (n: number) => void }).cancelIdleCallback(idle)
      if (timer) window.clearTimeout(timer)
      video.removeEventListener("playing", onPlaying)
      document.removeEventListener("visibilitychange", onVisibility)
      video.pause()
    }
  }, [mounted, reduce])

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#001F3F]" aria-hidden="true">
      <style>{CSS}</style>
      <img src={POSTER_JPG} alt="" decoding="async" className="bg-art-fill" />
      <div className="bg-art-media">
        <picture>
          <source srcSet={POSTER_WEBP} type="image/webp" />
          <img src={POSTER_JPG} alt="" decoding="async" fetchPriority="high" />
        </picture>
        {!reduce && (
          <video ref={videoRef} muted loop playsInline preload="none" tabIndex={-1} disablePictureInPicture />
        )}
      </div>
      <div className="absolute inset-0 bg-[#001F3F]/40" />
    </div>
  )
}
