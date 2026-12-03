"use client"

import { useEffect, useRef, useState } from "react"

/** Approved E7 loop: carved TABOSHI leaf, gloved hand, silver fog, slow gold glints in the grooves. */
const VIDEO_DESKTOP = "/video/bg-leaf-e7.mp4"
const VIDEO_MOBILE = "/video/bg-leaf-e7-720.mp4"
const POSTER_WEBP = "/images/bg-leaf-e7.webp"
const POSTER_JPG = "/images/bg-leaf-e7.jpg"

/**
 * Framing is full-bleed object-fit: cover.
 * Mobile/portrait stays at the live 92% 50% crop (f6332df / 17b0f9d): a 390×844
 * cover of the 3:4 source keeps the carved leaf and gloved hand in frame.
 * Landscape desktops (≥1024px wide and at least 1:1) use 92% 42% so more sky
 * and silver fog show and the wall top sits near the wordmark, matching the
 * user's desktop example at 1440×900.
 */
const BG_OBJECT_POSITION = "92% 50%"
const BG_OBJECT_POSITION_DESKTOP = "92% 42%"

const CSS = `
.bg-art-media{position:absolute;inset:0}
.bg-art-media img,.bg-art-media video{position:absolute;inset:0;width:100%;height:100%;
  object-fit:cover;object-position:${BG_OBJECT_POSITION}}
.bg-art-media video{opacity:0;transition:opacity 900ms ease}
.bg-art-media video[data-playing="true"]{opacity:1}
@media (min-aspect-ratio:1/1) and (min-width:1024px){
  .bg-art-media img,.bg-art-media video{object-position:${BG_OBJECT_POSITION_DESKTOP}}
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
