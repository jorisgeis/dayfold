const api = globalThis.browser || chrome
let port,
  running = false,
  again = false,
  lastFocus,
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
    if (!active) lastFocus = undefined
    badge(active)
    if (active) schedule(resumed ? 0 : 950)
    else schedule(1000)
  })
  channel.onDisconnect.addListener(() => {
    void api.runtime.lastError
    clearTimeout(heartbeat)
    running = false
    lastFocus = undefined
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
function hostname(url) {
  if (!/^https?:\/\//i.test(url)) return ''
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
async function selection() {
  const options = { populate: false, windowTypes: ['normal', 'popup'] }
  let w = await api.windows.getLastFocused(options)
  // Helium can return an unfocused window after switching back from
  // another app. Resolve that case from window flags without loading tabs.
  if (!w?.focused) {
    const windows = await api.windows.getAll(options)
    w = windows.find((window) => window.focused)
  }
  if (!w) return { incomplete: Boolean(lastFocus) }
  if (w.incognito || w.state === 'minimized') return {}
  const [tab] = await api.tabs.query({ active: true, windowId: w.id })
  // Activation can precede the URL. Retry missing metadata briefly, but
  // immediately end a visit on an explicit internal or private page.
  const incomplete = lastFocus && !tab?.incognito && !tab?.url && !tab?.pendingUrl
  return { w, tab, incomplete }
}
async function probeVideo(tabId) {
  let timeout
  try {
    return await Promise.race([
      api.tabs.sendMessage(tabId, { type: 'video' }, { frameId: 0 }),
      new Promise((resolve) => (timeout = setTimeout(() => resolve(false), 250))),
    ])
  } catch {
    // No content script on restricted pages or during navigation.
    return false
  } finally {
    clearTimeout(timeout)
  }
}
async function describe(w, tab) {
  if (!w?.focused || w.incognito || !tab || tab.incognito) return
  // An uncommitted navigation may continue a known host in this window.
  // Never create a new visit based solely on a pending URL.
  let domain = hostname(tab.url)
  if (!tab.url && lastFocus?.id === w.id && hostname(tab.pendingUrl) === lastFocus.domain) {
    domain = lastFocus.domain
  }
  if (!domain) return
  return {
    domain,
    focused: true,
    x: w.left,
    y: w.top,
    w: w.width,
    h: w.height,
    // Used only to keep the focused tab active through the idle timeout.
    video: Boolean(tab.url && (await probeVideo(tab.id))),
  }
}
let busy = false
let revision = 0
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
  const version = revision
  const channel = port
  try {
    let snapshot = await selection()
    for (const delay of [35, 85]) {
      if (!snapshot.incomplete) break
      await new Promise((resolve) => setTimeout(resolve, delay))
      if (version !== revision || !running || port !== channel) return
      snapshot = await selection()
    }
    const page = await describe(snapshot.w, snapshot.tab)
    if (version !== revision || !running || port !== channel) return
    channel.postMessage(page ? [page] : [])
    lastFocus = page && { id: snapshot.w.id, domain: page.domain }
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
function selectionChanged() {
  revision++
  changed()
}
api.tabs.onActivated.addListener(selectionChanged)
api.tabs.onUpdated.addListener((id, info, tab) => {
  if (!tab.active) return
  if (info.url) selectionChanged()
  else if (info.status) changed()
})
api.windows.onFocusChanged.addListener(selectionChanged)
api.windows.onRemoved.addListener(selectionChanged)
api.windows.onBoundsChanged?.addListener(changed)
api.alarms.onAlarm.addListener(connect)
api.alarms.create('reconnect', { periodInMinutes: 1 })
api.action.onClicked.addListener(connect)
connect()
