const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

// Keep the source usable via file://. For the hosted site, deliver each family
// in its own render-blocking stylesheet so it is available at first paint.
function buildSite(out) {
  const styles = new Map()
  for (const file of ['serif.css', 'dashboard/sans.css']) {
    const source = path.join('site', file)
    const css = fs.readFileSync(source, 'utf8').replace(/url\(([\w-]+\.woff2)\)/g, (_, name) => {
      const font = fs.readFileSync(path.join(path.dirname(source), name))
      return 'url(data:font/woff2;base64,' + font.toString('base64') + ')'
    })
    const hash = createHash('sha256').update(css).digest('hex').slice(0, 16)
    const output = path.basename(file, '.css') + '.' + hash + '.font.css'
    styles.set(path.basename(file), output)
    fs.mkdirSync(path.join(out, path.dirname(file)), { recursive: true })
    fs.writeFileSync(path.join(out, path.dirname(file), output), css)
  }

  for (const dir of ['', 'dashboard']) {
    const source = path.join('site', dir)
    let html = fs.readFileSync(path.join(source, 'index.html'), 'utf8')
    for (const [file, output] of styles) html = html.replace(file, output)
    fs.writeFileSync(path.join(out, dir, 'index.html'), html)
    for (const name of fs.readdirSync(source)) {
      if (styles.has(name) || !/^[\w-]+\.(?:css|js|svg|webp)$|^[\w-]+-LICENSE\.txt$/.test(name)) continue
      fs.copyFileSync(path.join(source, name), path.join(out, dir, name))
    }
  }
  fs.copyFileSync('LICENSE', path.join(out, 'LICENSE.txt'))
  fs.copyFileSync('site/vercel.json', path.join(out, 'vercel.json'))
  if (fs.existsSync('site/Dayfold-Mac.dmg'))
    fs.copyFileSync('site/Dayfold-Mac.dmg', path.join(out, 'Dayfold-Mac.dmg'))
}

if (require.main === module) {
  fs.rmSync('build/site', { recursive: true, force: true })
  buildSite('build/site')
}
module.exports = buildSite
