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
  if (!demo) $('section').scrollTop = 0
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
// WebKit marks both ends of a modal focus transfer as keyboard focus, even
// when the dialog was opened and closed with the mouse.
document.addEventListener('pointerdown', (e) => {
  document.body.classList.add('pointer-input')
  pressed = Boolean(e.target.closest('button'))
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') document.body.classList.remove('pointer-input')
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
function metrics(rows) {
  const [h, m, s] = duration(union(rows))
  const apps = new Set(rows.map((r) => r.value.app)).size
  const sites = new Set(rows.map((r) => r.value.site).filter(Boolean)).size
  return `<div class="metrics">
    <div><div class="label">${icon('timer', 15)}Time in focus</div><strong>${h}<small>h</small> ${String(m).padStart(2, 0)}<small>m</small> ${String(s).padStart(2, 0)}<small>s</small></strong></div>
    <div><div class="label">${icon('panels-top-left', 15)}Apps</div><strong>${apps}</strong></div>
    <div><div class="label">${icon('globe', 15)}Websites</div><strong>${sites}</strong></div>
  </div>`
}
function chart(rows) {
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
  return `<div class="plot">${bars}</div><div class="ticks">${ticks}</div>`
}
function list(title, rows, key, limit = Infinity, link) {
  const items = rank(rows, key).slice(0, limit)
  return (
    `<article><h2>${title}${link ? `<button data-nav="${link}">View all ${icon('chevron-right', 13)}</button>` : ''}</h2>` +
    (items
      .map(({ name, list, time }, i) => {
        const index = groups.push({ name, list }) - 1
        const color = colors[i % colors.length]
        return `<button class="row" data-group="${index}" title="${esc(name)}"><i style="background:${color}"></i><b>${esc(name)}</b><span class="meter"><i style="background:${color};width:${(time / items[0].time) * 100}%"></i></span><span>${format(time)}</span></button>`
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
      .map(({ from, to, value: v }) => {
        const range = `<span>${time(from)} – ${time(to)}</span>`
        const elapsed = `<b>${format(to - from)}</b>`
        return `<div>${range}<b>${esc(v.site || v.app)}</b><span>${esc(v.display)}</span>${elapsed}</div>`
      })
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
  return `<article><h2>Recording</h2><p>${recording} Foreground time stops after five minutes without input, unless a supported video is playing in the focused tab.</p>
  <button class="primary" data-action="toggle">${paused ? 'Start tracking' : 'Pause tracking'}</button>
  <h2>Browser extension${demo ? '' : `<span class="connection"><i class="${state.connected && state.running ? 'live' : ''}"></i>${signal}</span>`}</h2>
  <p>Connect Helium or Chrome to see time by website. Dayfold records the domain of the focused tab. Private tabs and browser settings count toward app time only.</p>
  ${
    demo
      ? ''
      : `<ol class="instructions"><li>Choose <b>Set up Helium &amp; Chrome</b> below. Finder will reveal the Dayfold Extension folder.</li>
  <li>In the browser, open <b>Extensions → Manage Extensions</b> and turn on <b>Developer mode</b>.</li>
  <li>Choose <b>Load unpacked</b> and select that folder. If Dayfold is already installed, click its reload icon instead. Reload your open tabs and look for <b>Browser connected</b> while tracking.</li></ol>
  <button class="primary" data-action="setup">Set up Helium &amp; Chrome</button>`
  }
  <h2>Local history</h2><p>${demo ? 'The Mac app' : 'Dayfold'} saves app names, website domains, display numbers and session times in a SQLite database on this Mac. History survives restarts and app updates until you delete it. There’s no account or cloud sync.</p>
  <code class="storage">~/Library/Application Support/Dayfold/history.sqlite</code>
  <p>Dayfold leaves out URL paths, page titles, screenshots and keystrokes. The database has no separate encryption.</p>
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
  const { start, running, error } = state
  const rows = state.rows.filter((r) => r.value.kind === 'focus')
  const sites = rows.filter((r) => r.value.site)
  const byApp = (v) => v.app
  const bySite = (v) => v.site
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
  const date = new Date(start).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: offset > 300 ? 'numeric' : undefined,
  })
  const label = offset ? date : 'Today, ' + date
  update(
    '#date',
    view === 'Settings'
      ? ''
      : `<button aria-label="Previous day" data-action="prev">${icon('chevron-left')}</button>
        <button data-action="today" aria-label="${label}" title="${offset ? 'Return to today' : label}">${icon('calendar-days', 15)}${!demo && !offset ? 'Today' : label}</button>
        <button aria-label="Next day" data-action="next" ${offset === 0 ? 'disabled' : ''}>${icon('chevron-right')}</button>`,
  )
  let html = ''
  if (view === 'Settings') html = settings()
  else if (!rows.length)
    html = `<article class="empty">${icon('timer', 44)}<h2>${offset ? 'No activity on this day' : running ? 'Listening for activity' : 'Your day starts here'}</h2><p>${offset ? 'Try another date.' : 'Dayfold starts paused on launch. Start tracking for app time. Connect Helium or Chrome in Settings to see time by website.'}</p><button class="primary" data-action="${offset ? 'today' : running ? 'settings' : 'toggle'}">${offset ? 'Back to today' : running ? 'Open settings' : 'Start tracking'}</button></article>`
  else if (view === 'Overview')
    html = `<article class="summary">${metrics(rows)}
      <h2>Activity<button data-nav="Timeline">View timeline ${icon('chevron-right', 13)}</button></h2>
      ${chart(rows)}</article>
      <div class="split">${list('Top apps', rows, byApp, 5, 'Applications')}${list('Top websites', sites, bySite, 5, 'Websites')}</div>`
  else if (view === 'Timeline') html = '<article>' + sessions(rows) + '</article>'
  else if (view === 'Applications') html = list('Time by app', rows, byApp)
  else if (view === 'Websites') html = list('Time by website', sites, bySite)
  else html = list('Time by display', rows, (v) => v.display)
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
    if (demo) window.scrollTo(0, 0)
    else $('section').scrollTop = 0
  }
  if (group !== undefined) {
    const g = groups[group]
    $('#detail-title').textContent = g.name
    $('#detail p').textContent = format(union(g.list)) + ' in focus'
    $('#detail-list').innerHTML = sessions(g.list)
    $('dialog').showModal()
    $('dialog').scrollTop = 0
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
$('#close').innerHTML = icon('x', 18)
$('dialog').addEventListener('close', () => {
  if ($('dialog').open) return
  // A live update may have replaced the button that opened the dialog.
  if (!document.body.classList.contains('pointer-input') && !document.activeElement?.matches('button.row')) {
    const name = $('#detail-title').textContent
    const row = [...document.querySelectorAll('button.row')].find((button) => button.title === name)
    row?.focus({ preventScroll: true })
  }
  $('#detail-title').textContent = ''
  $('#detail p').textContent = ''
  $('#detail-list').replaceChildren()
})
if (!demo) {
  document.body.classList.add('native')
  // Keep the Mac window's drag area in sync with the actual controls, including
  // wider date labels, the compact sidebar, and the session dialog.
  const interactive = [...document.querySelectorAll('section, nav, #date, #bottom, dialog')]
  const layout = new ResizeObserver(() => {
    const regions = interactive.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height]
    })
    bridge.postMessage({ action: 'layout', regions })
  })
  for (const element of interactive) layout.observe(element)
  // Keep the content keyboard-scrollable when the window header stays fixed.
  $('section').tabIndex = 0
  for (const pane of document.querySelectorAll('section, aside, dialog')) {
    let hideThumb
    pane.addEventListener('scroll', () => {
      pane.classList.add('scrolling')
      clearTimeout(hideThumb)
      hideThumb = setTimeout(() => pane.classList.remove('scrolling'), 850)
    })
  }
}
setDay(0)
