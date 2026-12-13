const concept = new URLSearchParams(location.search).get('design')
const hero = document.querySelector('.hero')
if (concept === 'overlap') {
  document.body.classList.add('overlap')
  const stack = document.createElement('div')
  stack.className = 'intro'
  stack.append(...hero.children)
  stack.querySelector('h1').innerHTML = 'Two screens.<br><em>One timeline.</em>'
  stack.querySelector('p').textContent =
    'Track the app in front and the video on your other monitor. See exactly when they overlap.'
  const clock = document.createElement('div')
  clock.className = 'board'
  clock.innerHTML = `<div class="readout"><span>Sample session</span><strong>14:42</strong></div>
  <div class="line"><small>01 &nbsp; In focus</small><span><b>VS Code</b><time></time></span></div>
  <div class="line"><small>02 &nbsp; On the side</small><span><b>YouTube</b><time></time></span></div>
  <input type="range" min="0" max="60" value="42" aria-label="Minutes elapsed"><div class="ruler"><span>14:00</span><span>15:00</span></div>`
  hero.append(stack, clock)
  const input = clock.querySelector('input')
  function scrub() {
    const n = +input.value
    clock.querySelector('strong').textContent = n === 60 ? '15:00' : '14:' + String(n).padStart(2, 0)
    clock.querySelectorAll('.line span').forEach((el, i) => {
      const minutes = Math.max(0, n - i * 30)
      el.querySelector('time').textContent = minutes + 'm'
      el.style.setProperty('--pos', (minutes / (60 - i * 30)) * 100 + '%')
    })
  }
  input.oninput = scrub
  scrub()
}
if (concept === 'privacy') {
  document.body.classList.add('private')
  hero.querySelector('h1').innerHTML = 'Your time is<br><em>your business.</em>'
  hero.querySelector('p').textContent =
    'Screen time for every display, saved only on your Mac. No account, screenshots or cloud sync.'
  const caption = document.createElement('div')
  caption.innerHTML = icon('lock-keyhole', 15) + ' Stored locally'
  caption.className = 'local'
  hero.prepend(caption)
}
