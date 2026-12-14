const samplePreferences = { idleMinutes: 5, countVideo: false }
const expanded = new Set()

function setting(symbol, title, description, control = '', panel = '') {
  return `<div class="setting">
    <span class="setting-icon">${icon(symbol, 18)}</span>
    <div class="setting-copy"><h3>${title}</h3><div>${description}</div></div>
    ${control}
    ${panel}
  </div>`
}
function preferenceSwitch(action, label, checked) {
  return `<button role="switch" aria-label="${label}" aria-checked="${!!checked}" data-action="${action}"></button>`
}
function disclosure(id, label) {
  return `<button class="disclosure" data-panel="${id}" aria-controls="${id}" aria-expanded="${expanded.has(id)}">${label}${icon('chevron-down', 13)}</button>`
}
function settings() {
  const { running, away, connected, updates, idleMinutes = 5, countVideo } = state
  const heading = demo
    ? running
      ? 'Demo is running'
      : 'Demo is paused'
    : !running
      ? 'Tracking is paused'
      : away
        ? 'Away from your Mac'
        : 'Tracking is on'
  const note = demo
    ? 'Only sample data is shown.'
    : away
      ? 'Tracking resumes when you return.'
      : running
        ? 'Counting time in the app or tab in focus.'
        : 'Dayfold isn’t recording your activity.'
  const signal = !running ? 'Paused' : connected ? 'Browser connected' : 'No browser signal'
  const minutes = [1, 2, 5, 10, 15, 30]
    .map(
      (n) =>
        `<option value="${n}" ${n === idleMinutes ? 'selected' : ''}>${n} minute${n === 1 ? '' : 's'}</option>`,
    )
    .join('')
  const timeout = `<div class="timeout"><select aria-label="Idle timeout" data-action="idleMinutes">${minutes}</select>${icon('chevron-down', 14)}</div>`
  const guide = `<div class="setting-panel" id="guide" ${expanded.has('guide') ? '' : 'hidden'}>
    <ol class="instructions">
      <li>In the Mac app, choose <b>Set up Helium &amp; Chrome</b>. Finder will show the Dayfold Extension folder.</li>
      <li>Open <b>Extensions → Manage Extensions</b> in your browser and turn on <b>Developer mode</b>.</li>
      <li>Choose <b>Load unpacked</b> and select that folder. If it’s already installed, click its reload icon.</li>
      <li>Refresh your open tabs. While tracking, look for <b>Browser connected</b> here.</li>
    </ol>
    <p>Only the focused tab’s domain is recorded. Private tabs and browser settings count as app time only.</p>
  </div>`
  const history = `<div class="setting-panel" id="storage" ${expanded.has('storage') ? '' : 'hidden'}>
    <p>App names, website domains, display numbers and session times stay in a local SQLite database. It survives restarts and updates and has no separate encryption.</p>
    <code class="storage">~/Library/Application Support/Dayfold/history.sqlite</code>
    <p>No URL paths, page titles, screenshots or keystrokes are stored.</p>
    ${demo ? '' : '<button class="secondary" data-action="showHistory">Show in Finder</button>'}
  </div>`
  const version = updates
    ? `Dayfold ${esc(updates.version)} · Build ${esc(updates.build)}`
    : 'The Mac app checks for updates and asks before installing.'
  return `<div class="preferences">
    <article class="tracking-banner">
      <div><h2><i class="${away ? 'away' : running ? 'live' : ''}"></i>${heading}</h2><p>${note}</p></div>
      <button class="primary" data-action="toggle">${icon(running ? 'pause' : 'play', 14)}${running ? 'Pause tracking' : 'Start tracking'}</button>
    </article>
    <article aria-label="Tracking preferences">
      ${setting('timer', 'Idle timeout', 'Stop counting at your last input and resume when you return.', timeout)}
      ${setting('play', 'Count video time while idle', 'Only when a video plays in the focused tab in Helium or Chrome.', preferenceSwitch('countVideo', 'Count video time while idle', countVideo))}
      ${setting('puzzle', 'Browser extension', (demo ? 'Website tracking in Helium and Chrome.' : `<span class="connection"><i class="${connected && running ? 'live' : ''}"></i>${signal}</span>`) + disclosure('guide', 'Setup guide'), demo ? '' : '<button class="secondary" data-action="setup">Set up Helium &amp; Chrome</button>', guide)}
    </article>
    <article aria-label="Software updates">
      ${setting('download', 'Software updates', `<span role="status">${version}${updates?.message ? ' · ' + esc(updates.message) : ''}</span>`, demo ? '' : `<button class="secondary" data-action="checkUpdates" ${updates?.canCheck ? '' : 'disabled'}>Check now</button>`)}
      ${demo ? '' : setting('clock-3', 'Check automatically', 'Check GitHub hourly. You choose when to install.', preferenceSwitch('automaticUpdates', 'Check automatically for updates', updates?.automatic))}
    </article>
    <article aria-label="History and privacy">
      ${setting('shield-check', 'Local history', 'Only on this Mac.' + disclosure('storage', 'Storage details'), demo ? '' : '<button class="secondary erase" data-action="erase">Delete all history…</button>', history)}
    </article>
  </div>`
}

function changePreference(action, value) {
  if (!demo) bridge.postMessage({ action, value })
  else if (Object.hasOwn(samplePreferences, action)) {
    samplePreferences[action] = value
    receive({ ...state, ...samplePreferences })
  }
}
document.addEventListener('change', (event) => {
  if (event.target.matches('select[data-action="idleMinutes"]')) {
    changePreference('idleMinutes', Number(event.target.value))
  }
})
function settingClicked(button) {
  const { action, panel } = button.dataset
  if (panel) {
    if (expanded.has(panel)) expanded.delete(panel)
    else expanded.add(panel)
    render()
  } else if (button.matches('[role="switch"]')) {
    changePreference(action, button.getAttribute('aria-checked') !== 'true')
  } else if (!demo && ['setup', 'checkUpdates', 'erase', 'showHistory'].includes(action)) {
    if (action === 'setup') {
      expanded.add('guide')
      render()
    }
    bridge.postMessage({ action })
  }
}
