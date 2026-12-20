/** Lets the web-push prompt stay hidden while a share dialog is open. */
const EVENT = "bt-share-modal"

export function setShareModalOpen(open: boolean) {
  if (typeof document === "undefined") return
  if (open) document.body.dataset.shareModal = "1"
  else delete document.body.dataset.shareModal
  window.dispatchEvent(new Event(EVENT))
}

export function isShareModalOpen() {
  return typeof document !== "undefined" && document.body.dataset.shareModal === "1"
}

export function subscribeShareModal(onChange: () => void) {
  if (typeof window === "undefined") return () => {}
  window.addEventListener(EVENT, onChange)
  return () => window.removeEventListener(EVENT, onChange)
}
