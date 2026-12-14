const api = globalThis.browser || chrome
// A stalled live stream can still advance its clock. Prefer the frame counter.
// Retain only one in-memory sample per video element.
const progress = new WeakMap()
function advancing(video) {
  const last = progress.get(video)
  const now = performance.now()
  const quality = video.getVideoPlaybackQuality?.()
  const position = quality?.totalVideoFrames
    ? quality.totalVideoFrames - quality.droppedVideoFrames
    : video.currentTime
  if (!last || position !== last.position) {
    progress.set(video, { position, at: now })
    return true
  }
  return now - last.at < 2000
}
function visibleVideo() {
  if (document.visibilityState !== 'visible') return false
  for (const video of document.querySelectorAll('video')) {
    if (
      video.paused ||
      video.ended ||
      video.seeking ||
      video.readyState < 3 ||
      video.playbackRate === 0 ||
      document.pictureInPictureElement === video ||
      video.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false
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
      advancing(video)
    )
      return true
  }
  return false
}
// Only the selected tab in the foreground window receives this request.
// There are no background media listeners or player coordinates to report.
api.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.type === 'video') respond(visibleVideo())
})
