/** Lets global overlays stay off the Super Toby controls while a run is open. */
const EVENT = "bt-game-playing"

export function setGamePlaying(playing: boolean) {
  if (typeof document === "undefined") return
  if (playing) document.body.dataset.gamePlaying = "1"
  else delete document.body.dataset.gamePlaying
  window.dispatchEvent(new Event(EVENT))
}

export function isGamePlaying() {
  return typeof document !== "undefined" && document.body.dataset.gamePlaying === "1"
}

export function subscribeGamePlaying(onChange: () => void) {
  if (typeof window === "undefined") return () => {}
  window.addEventListener(EVENT, onChange)
  return () => window.removeEventListener(EVENT, onChange)
}
