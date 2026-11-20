/* Bushido Toadz service worker: Web Push only (no fetch handler, no caching). */
const HOME = "https://bushidotoadz.world/"

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

function sameOriginUrl(url) {
  try {
    const u = new URL(url || "/", self.location.origin)
    // Only ever open our own app (this origin or the canonical domain).
    if (u.origin === self.location.origin || u.origin === new URL(HOME).origin) return u.href
  } catch (_) {}
  return new URL("/", self.location.origin).href
}

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (_) {
    data = { body: event.data ? event.data.text() : "" }
  }
  const title = data.title || "BushidØ Toadz"
  const options = {
    body: data.body || "",
    icon: data.icon || "/icon-192.png",
    badge: data.badge || "/icon-96.png",
    tag: data.tag || "bt-daily",
    renotify: false,
    data: { url: sameOriginUrl(data.url) },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = sameOriginUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      for (const client of all) {
        try {
          if (new URL(client.url).origin === new URL(target).origin) {
            await client.focus()
            if ("navigate" in client) await client.navigate(target).catch(() => {})
            return
          }
        } catch (_) {}
      }
      await self.clients.openWindow(target)
    })(),
  )
})
