const api = globalThis.browser || chrome
let port,
  running = false,
  again = false,
  heartbeat
function badge(active) {
  api.action.setBadgeText({ text: active ? '' : 'off' })
  api.action.setTitle({
    title: active ? 'Dayfold connected' : 'Dayfold disconnected or paused. Start tracking in the Mac app.',
  })
}
function connect() {
  if (port) return
  const channel = api.runtime.connectNative('local.dayfold.bridge')
  port = channel
  channel.onMessage.addListener((active) => {
    const resumed = active && !running
    running = active
    badge(active)
    if (active) schedule(resumed ? 0 : 950)
    else schedule(1000)
  })
  channel.onDisconnect.addListener(() => {
    void api.runtime.lastError
    clearTimeout(heartbeat)
    running = false
    port = null
    badge(false)
    setTimeout(connect, 10000)
  })
  channel.postMessage([])
}
function schedule(delay = 950) {
  clearTimeout(heartbeat)
  heartbeat = setTimeout(sample, delay)
}
let busy = false
async function sample() {
  if (!port) return
  if (busy) {
    again = true
    return
  }
  if (!running) {
    port.postMessage([])
    return
  }
  busy = true
  try {
    const [windows, tabs] = await Promise.all([
      api.windows.getAll({ windowTypes: ['normal', 'popup'] }),
      api.tabs.query({ active: true }),
    ])
    // Some browser builds label more than one window focused during a switch.
    const focusedWindows = windows.filter((w) => w.focused)
    const activeId =
      focusedWindows.length > 1 ? (await api.windows.getLastFocused()).id : focusedWindows[0]?.id
    const reports = await Promise.all(
      windows
        .filter((w) => !w.incognito && w.state !== 'minimized')
        .map(async (w) => {
          const tab = tabs.find((t) => t.windowId === w.id)
          if (!tab || tab.incognito || !/^https?:\/\//i.test(tab.url)) return
          const domain = new URL(tab.url).hostname
          if (!domain) return
          let video = false
          try {
            video = await Promise.race([
              api.tabs.sendMessage(tab.id, { type: 'video' }, { frameId: 0 }),
              new Promise((resolve) => setTimeout(() => resolve(false), 250)),
            ])
          } catch {} // No content script on restricted pages or during navigation.
          if (w.id !== activeId && !video) return
          let player
          if (video) {
            const zoom = await api.tabs.getZoom(tab.id).catch(() => 1)
            player = {
              x: w.left + video.x * zoom,
              y: w.top + w.height - (video.bottom + video.h) * zoom,
              w: video.w * zoom,
              h: video.h * zoom,
            }
          }
          return {
            domain,
            focused: w.id === activeId,
            x: w.left,
            y: w.top,
            w: w.width,
            h: w.height,
            video: Boolean(video),
            player,
          }
        }),
    )
    if (!again) port?.postMessage(reports.filter(Boolean))
  } catch {
    schedule()
  } finally {
    busy = false
    if (again) {
      again = false
      sample()
    }
  }
}
function changed() {
  if (running) sample()
}
api.tabs.onActivated.addListener(changed)
api.tabs.onUpdated.addListener((id, info) => {
  if (info.url || info.status === 'complete') changed()
})
api.windows.onFocusChanged.addListener(changed)
api.windows.onRemoved.addListener(changed)
api.windows.onBoundsChanged?.addListener(changed)
api.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'media' && sender.tab?.active) changed()
})
api.alarms.onAlarm.addListener(connect)
api.alarms.create('reconnect', { periodInMinutes: 1 })
api.action.onClicked.addListener(connect)
connect()
