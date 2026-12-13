const $ = (selector) => document.querySelector(selector)
const bridge = window.webkit?.messageHandlers?.dayfold
const demo = !bridge
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const nav = {
  Overview: 'layout-dashboard',
  Timeline: 'history',
  Applications: 'panels-top-left',
  Websites: 'globe',
  Displays: 'monitor',
  Settings: 'settings',
}
const colors = ['#5989ed', '#fe8451', '#9180e5', '#5bc3a1', '#f0b941', '#df719c', '#71c3da', '#a7b2c4']
let view = 'Overview',
  offset = 0,
  state,
  groups = [],
  paused = false
const time = (t) => new Date(t).toLocaleTimeString('en-GB')
function setDay(delta) {
  offset = Math.max(0, offset + delta)
  if (demo) {
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - offset)
    const start = +day
    day.setDate(day.getDate() + 1)
    receive({ start, end: +day, rows: example(start, offset), running: !paused, connected: true })
  } else bridge.postMessage({ action: 'day', offset })
}
// Do not replace the pressed row or its group between pointer-down and click.
let pressed = false
let deferred = null
document.addEventListener('pointerdown', (e) => {
  pressed = Boolean(e.target.closest('button'))
})
function release() {
  pressed = false
  setTimeout(() => {
    if (deferred && !pressed) receive(deferred)
  }, 0)
}
document.addEventListener('pointerup', release)
document.addEventListener('pointercancel', release)
window.addEventListener('blur', release)
function receive(payload) {
  if (pressed) {
    deferred = payload
    return
  }
  deferred = null
  state = payload
  paused = !payload.running
  render()
}
function metric(label, ms, color) {
  const [h, m, s] = duration(ms)
  return `<div><div class="label"><i style="background:${color}"></i>${label}</div><strong>${h}<small>h</small> ${String(m).padStart(2, 0)}<small>m</small> ${String(s).padStart(2, 0)}<small>s</small></strong></div>`
}
function chart(rows, side) {
  const first = Math.min(...rows.map((r) => r.from)),
    last = Math.max(...rows.map((r) => r.to))
  const hour = 3600000,
    span = state.end - state.start
  const length = last - first <= 11 * hour ? 12 * hour : span
  const start = Math.max(
    state.start,
    Math.min(state.end - length, state.start + Math.floor((first - state.start) / hour) * hour),
  )
  const size = length / 48
  const bins = buckets(rows, start, start + length, size)
  const palette = new Map(
    rank(rows, (v) => v.site || v.app).map(({ name }, i) => [name, colors[i % colors.length]]),
  )
  const bars = bins
    .map((b, i) => {
      const tooltip =
        time(start + i * size) +
        ' – ' +
        time(start + (i + 1) * size) +
        '\n' +
        [...b].map(([n, t]) => n + ' · ' + format(t)).join('\n')
      return `<div class="bar" title="${esc(tooltip)}">${[...b].map(([n, t]) => `<i style="height:${(100 * t) / size}%;background:${palette.get(n)}"></i>`).join('')}</div>`
    })
    .join('')
  const ticks = Array.from(
    { length: 7 },
    (_, i) => `<span>${time(start + (i * length) / 6).slice(0, 5)}</span>`,
  ).join('')
  // Videos on different displays can overlap. Keep each interval reachable by the pointer.
  const playback = rank(side, (v) => v.display)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, list }) => {
      const strips = list
        .map((r) => {
          const title = r.value.site + ' · ' + name + ' · ' + time(r.from) + ' – ' + time(r.to)
          return `<i title="${esc(title)}" style="left:${(100 * (r.from - start)) / length}%;width:${(100 * (r.to - r.from)) / length}%"></i>`
        })
        .join('')
      return `<div class="playback" aria-label="Concurrent playback on ${esc(name)}">${strips}</div>`
    })
    .join('')
  return `<div class="plot">${bars}</div>${playback}<div class="ticks">${ticks}</div>`
}
function list(title, rows, key, limit = Infinity, link) {
  const items = rank(rows, key).slice(0, limit)
  return (
    `<article><h2>${title}${link ? `<button data-nav="${link}">View all ${icon('chevron-right', 13)}</button>` : ''}</h2>` +
    (items
      .map(({ name, list, time }, i) => {
        const index = groups.push({ name, list }) - 1
        return `<button class="row" data-group="${index}"><i style="background:${colors[i % colors.length]}"></i><b>${esc(name)}</b><span class="meter"><i style="background:${colors[i % colors.length]};width:${(time / items[0].time) * 100}%"></i></span><span>${format(time)}</span></button>`
      })
      .join('') || '<p>No matching activity this day.</p>') +
    '</article>'
  )
}
function sessions(rows) {
  return (
    `<div class="sessions">` +
    [...rows]
      .sort((a, b) => b.from - a.from)
      .map(
        ({ from, to, value: v }) =>
          `<div><span>${time(from)} – ${time(to)}</span><b>${esc(v.site || v.app)}</b><span>${esc(v.display)} · ${v.kind}</span><b>${format(to - from)}</b></div>`,
      )
      .join('') +
    '</div>'
  )
}
function settings() {
  const recording = demo
    ? 'This demo uses sample data. Its controls never record your activity.'
    : state.running
      ? 'Recording on this Mac.'
      : 'Tracking is paused. Start tracking to record activity and check the browser connection.'
  const signal = !state.running ? 'Paused' : state.connected ? 'Browser connected' : 'No browser signal'
  return `<article><h2>Recording</h2><p>${recording} Focus time stops after five minutes without input, unless a supported video is playing in the focused tab.</p>
  <button class="primary" data-action="toggle">${paused ? 'Start tracking' : 'Pause tracking'}</button>
  <h2>Browser extension${demo ? '' : `<span class="connection"><i class="${state.connected && state.running ? 'live' : ''}"></i>${signal}</span>`}</h2>
  <p>Without the extension, Dayfold records app time only. Connect Helium or Chrome to track domains and visible video on another display.</p>
  ${
    demo
      ? ''
      : `<ol class="instructions"><li>Choose <b>Set up Helium &amp; Chrome</b> below. Finder will reveal the Dayfold Extension folder.</li>
  <li>In the browser, open <b>Extensions → Manage Extensions</b> and turn on <b>Developer mode</b>.</li>
  <li>Choose <b>Load unpacked</b>, select that folder and reload your open tabs. While recording, look for <b>Browser connected</b> above.</li></ol>
  <button class="primary" data-action="setup">Set up Helium &amp; Chrome</button>`
  }
  <h2>Local history</h2><p>Dayfold saves app names, website domains, display numbers and times here on your Mac. It does not store full URLs, page titles, screenshots or keystrokes.</p>
  ${demo ? '' : '<button class="danger" data-action="erase">Delete all history…</button>'}</article>`
}
function update(selector, html) {
  const parent = $(selector)
  if (parent._html === html) return
  parent._html = html
  const active = parent.contains(document.activeElement) ? document.activeElement : null
  const focusIndex = active ? [...parent.querySelectorAll('button')].indexOf(active) : -1
  parent.innerHTML = html
  if (focusIndex >= 0) parent.querySelectorAll('button')[focusIndex]?.focus({ preventScroll: true })
}
function render() {
  const { start, rows, running, error } = state
  const focus = rows.filter((r) => r.value.kind === 'focus'),
    side = rows.filter((r) => r.value.kind === 'side')
  const sites = focus.filter((r) => r.value.site)
  const byName = (v) => v.site || v.app
  groups = []
  update(
    'nav',
    Object.entries(nav)
      .map(
        ([name, path]) =>
          `<button aria-label="${name}" data-nav="${name}" class="${view === name ? 'active' : ''}">${icon(path)}${name}</button>`,
      )
      .join(''),
  )
  update(
    '#bottom',
    `<button aria-label="${paused ? 'Start tracking' : 'Pause tracking'}" data-action="toggle"><i class="${running ? 'live' : ''}"></i>${running ? (demo ? 'Demo mode' : 'Tracking') : 'Paused'} ${icon(running ? 'pause' : 'play', 14)}</button>`,
  )
  $('h1').textContent = view
  update(
    '#date',
    view === 'Settings'
      ? ''
      : `<button aria-label="Previous day" data-action="prev">${icon('chevron-left')}</button><button data-action="today" title="Return to today">${icon('calendar-days', 15)}${offset === 0 ? 'Today, ' : ''}${new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: offset > 300 ? 'numeric' : undefined })}</button><button aria-label="Next day" data-action="next" ${offset === 0 ? 'disabled' : ''}>${icon('chevron-right')}</button>`,
  )
  let html = ''
  if (view === 'Settings') html = settings()
  else if (!rows.length)
    html = `<article class="empty">${icon('timer', 44)}<h2>${offset ? 'No activity on this day' : running ? 'Listening for activity' : 'Your day starts here'}</h2><p>${offset ? 'Try another date.' : 'Dayfold starts paused on launch. Start tracking for app time. To include websites and video on another display, connect Helium or Chrome in Settings.'}</p><button class="primary" data-action="${offset ? 'today' : running ? 'settings' : 'toggle'}">${offset ? 'Back to today' : running ? 'Open settings' : 'Start tracking'}</button></article>`
  else if (view === 'Overview')
    html = `<article class="summary"><div class="metrics">${metric('In focus', union(focus), colors[0])}${metric('On the side', union(side), colors[1])}<div><div class="label">${icon('globe', 15)} Websites</div><strong>${new Set(sites.map((r) => r.value.site)).size}</strong></div></div><h2>Focus activity <span class="legend"><i></i>Side playback</span></h2>${focus.length ? chart(focus, side) : '<p>No foreground activity.</p>'}</article><div class="split">${list('In focus', focus, byName, 5, 'Timeline')}${list('On the side', side, byName, 5, 'Displays')}</div>`
  else if (view === 'Timeline') html = '<article>' + sessions(rows) + '</article>'
  else if (view === 'Applications') html = list('Focused apps', focus, (v) => v.app)
  else if (view === 'Websites')
    html = list('Focused websites', sites, byName) + list('Video on the side', side, byName)
  else
    html =
      list('Focused display', focus, (v) => v.display) +
      list('Alongside focus', side, (v) => v.display) +
      list(
        'Playback while idle',
        rows.filter((r) => r.value.kind === 'playback'),
        (v) => v.display,
      )
  if (!demo && !offset && rows.length && view !== 'Settings') {
    if (!running)
      html =
        '<div class="notice">Recording is paused.<button data-action="toggle">Start tracking</button></div>' +
        html
    else if (!state.connected)
      html =
        '<div class="notice">Tracking apps only.<button data-action="settings">Connect your browser →</button></div>' +
        html
  }
  update('section', (error ? `<p class="danger">${esc(error)}</p>` : '') + html)
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const { nav, action, group } = btn.dataset
  if (nav || action === 'settings') {
    view = nav || 'Settings'
    render()
    window.scrollTo(0, 0)
  }
  if (group !== undefined) {
    const g = groups[group]
    $('#detail').innerHTML = '<h2>' + esc(g.name) + '</h2>' + sessions(g.list)
    $('dialog').showModal()
  }
  if (btn.id === 'close') $('dialog').close()
  if (action === 'prev' || action === 'next' || action === 'today')
    setDay(action === 'prev' ? 1 : action === 'next' ? -1 : -offset)
  if (['toggle', 'setup', 'erase'].includes(action)) {
    if (demo) {
      paused = !paused
      setDay(0)
    } else bridge.postMessage({ action })
  }
})
$('dialog').addEventListener('close', () => {
  if (!$('dialog').open) $('#detail').replaceChildren()
})
if (!demo) document.body.classList.add('native')
setDay(0)
