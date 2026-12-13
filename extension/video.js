const api = globalThis.browser || chrome
function visibleVideo() {
  if (document.visibilityState !== 'visible') return false
  let largest = null
  for (const video of document.querySelectorAll('video')) {
    if (
      video.paused ||
      video.ended ||
      video.readyState < 3 ||
      video.playbackRate === 0 ||
      document.pictureInPictureElement === video
    )
      continue
    const box = video.getBoundingClientRect()
    const width = Math.min(box.right, innerWidth) - Math.max(0, box.left)
    const height = Math.min(box.bottom, innerHeight) - Math.max(0, box.top)
    const style = getComputedStyle(video)
    if (
      width >= 160 &&
      height >= 90 &&
      width * height >= box.width * box.height * 0.5 &&
      style.visibility === 'visible' &&
      Number(style.opacity) > 0 &&
      (!largest || width * height > largest.w * largest.h)
    ) {
      // Anchor to the viewport bottom so the browser toolbar isn't counted as page content.
      largest = {
        x: Math.max(0, box.left),
        bottom: innerHeight - Math.min(innerHeight, box.bottom),
        w: width,
        h: height,
      }
    }
  }
  return largest
}
api.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.type === 'video') respond(visibleVideo())
})
for (const event of ['playing', 'pause', 'ended', 'waiting', 'visibilitychange']) {
  document.addEventListener(
    event,
    (e) => {
      if (event === 'visibilitychange' || e.target instanceof HTMLVideoElement) {
        try {
          api.runtime.sendMessage({ type: 'media' }).catch(() => {})
        } catch {}
      }
    },
    true,
  )
}
