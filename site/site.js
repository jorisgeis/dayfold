document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)))
const menu = document.querySelector('#menu')
function toggle(open) {
  menu.setAttribute('aria-expanded', String(open))
  document.querySelector('nav').classList.toggle('open', open)
}
menu.onclick = () => toggle(menu.getAttribute('aria-expanded') !== 'true')
document.querySelector('nav').onclick = () => toggle(false)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggle(false)
})
const exampleRange = document.querySelector('.scrubber input')
function changeExample() {
  const elapsed = Number(exampleRange.value)
  const editor = Math.min(30, elapsed)
  const review = elapsed - editor
  const tracks = document.querySelectorAll('.track>div')
  tracks[0].style.setProperty('--portion', (editor / 30) * 100 + '%')
  tracks[1].style.setProperty('--portion', (review / 30) * 100 + '%')
  tracks[0].querySelector('b').textContent = editor + 'm'
  tracks[1].querySelector('b').textContent = review + 'm'
  document.querySelector('.total b').textContent = elapsed === 60 ? '1h 00m 00s' : elapsed + 'm 00s'
}
exampleRange.oninput = changeExample
changeExample()
