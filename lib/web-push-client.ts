"use client"

/** Browser side of Web Push. Every function is a no-op outside a capable browser. */

import { isAllowedPushHost } from "@/lib/web-push-shared"

export const PUSH_PROMPT_DISMISSED_KEY = "bt:web-push-prompt-dismissed"
export const PUSH_CHANGED_EVENT = "bt:web-push-changed"

/** Push opt-in is production-only. Preview `*.vercel.app` hosts and (in production builds) localhost cannot subscribe. */
export function isPushHostAllowed(): boolean {
  if (typeof window === "undefined") return false
  return isAllowedPushHost(window.location.hostname, { allowLocalhost: process.env.NODE_ENV !== "production" })
}

export type PushStatus = {
  supported: boolean
  inMiniApp: boolean
  iosNeedsInstall: boolean
  permission: "default" | "granted" | "denied"
  subscribed: boolean
}

export function isPushCapable(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    isPushHostAllowed()
  )
}

function isIos(): boolean {
  const ua = navigator.userAgent || ""
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true
}

let miniAppPromise: Promise<boolean> | null = null
/** True inside Farcaster / Base App (they have their own notifications) or any framed host. */
export function detectMiniApp(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(true)
  if (!miniAppPromise) {
    if ((window as any).ReactNativeWebView || window.parent !== window) {
      miniAppPromise = Promise.resolve(true)
    } else {
      miniAppPromise = import("@farcaster/miniapp-sdk")
        .then(({ sdk }) => sdk.isInMiniApp())
        .catch(() => false)
    }
  }
  return miniAppPromise
}

export async function registerPushWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushCapable()) return null
  if (await detectMiniApp()) return null
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" })
  } catch (err) {
    console.warn("[web-push] service worker registration failed:", err)
    return null
  }
}

async function existingSubscription(): Promise<PushSubscription | null> {
  if (!isPushCapable()) return null
  const reg = await navigator.serviceWorker.getRegistration("/")
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function getPushStatus(): Promise<PushStatus> {
  const supported = isPushCapable()
  const inMiniApp = await detectMiniApp()
  const permission = supported ? (Notification.permission as PushStatus["permission"]) : "denied"
  const subscribed = supported && !inMiniApp ? Boolean(await existingSubscription().catch(() => null)) : false
  return { supported, inMiniApp, // iOS/iPadOS only allow Web Push from a Home Screen install (16.4+).
    iosNeedsInstall: isIos() && !isStandalone(), permission, subscribed }
}

function base64UrlToBytes(b64: string): ArrayBuffer {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"))
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out.buffer
}

async function publicKey(): Promise<string | null> {
  const inlined = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (inlined) return inlined
  try {
    const res = await fetch("/api/web-push/key", { cache: "no-store" })
    if (!res.ok) return null
    return (await res.json())?.publicKey ?? null
  } catch {
    return null
  }
}

function announce() {
  window.dispatchEvent(new Event(PUSH_CHANGED_EVENT))
}

/** Must be called from a user gesture (Safari requires it for the permission prompt). */
export async function enablePush(): Promise<{ ok: boolean; reason?: string }> {
  if (!isPushHostAllowed()) return { ok: false, reason: "host" }
  if (!isPushCapable()) return { ok: false, reason: "unsupported" }
  if (await detectMiniApp()) return { ok: false, reason: "mini-app" }
  const permission = await Notification.requestPermission()
  if (permission !== "granted") {
    announce()
    return { ok: false, reason: permission }
  }
  const reg = (await registerPushWorker()) ?? null
  if (!reg) return { ok: false, reason: "worker" }
  await navigator.serviceWorker.ready
  const key = await publicKey()
  if (!key) return { ok: false, reason: "not-configured" }
  let sub = await reg.pushManager.getSubscription()
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(key) })
  }
  const res = await fetch("/api/web-push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ subscription: sub.toJSON(), origin: window.location.origin }),
  })
  announce()
  return res.ok ? { ok: true } : { ok: false, reason: `server ${res.status}` }
}

export async function disablePush(): Promise<boolean> {
  const sub = await existingSubscription().catch(() => null)
  if (!sub) {
    announce()
    return true
  }
  await fetch("/api/web-push/unsubscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  }).catch(() => {})
  const ok = await sub.unsubscribe().catch(() => false)
  announce()
  return ok
}

export function markPromptDismissed() {
  try {
    localStorage.setItem(PUSH_PROMPT_DISMISSED_KEY, "1")
  } catch {}
}

export function promptDismissed(): boolean {
  try {
    return localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) === "1"
  } catch {
    return true
  }
}
