// The server, signing key and two application bundles exist only for this test.
// Nothing is published or read from the user's Dayfold profile or Keychain.
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const root = fs.mkdtempSync(fs.realpathSync('build') + '/upgrade-')
const installed = root + '/DayfoldFixture.app'
const contents = installed + '/Contents'
const plist = contents + '/Info.plist'
const sparkle = 'build/deps/sparkle'
const identifier = 'local.dayfold.fixture.' + crypto.randomUUID().toLowerCase()
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
const asBase64 = (bytes) => Buffer.from(bytes, 'base64url').toString('base64')
const run = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8' }).trim()
const set = (key, value, type = '-string') => run('plutil', '-replace', key, type, value, plist)
let mode, app
const server = http.createServer((req, res) => {
  const name = req.url.slice(1).split('?')[0]
  if (!['appcast.xml', 'Dayfold-Mac.dmg'].includes(name)) {
    res.writeHead(404).end()
    return
  }
  let file = fs.readFileSync(root + '/feed/' + name)
  if (mode === 'feed' && name === 'appcast.xml')
    file = Buffer.from(file.toString().replace('<title>', '<title>CHANGED '))
  if (mode === 'image' && name.endsWith('.dmg')) file[1024] ^= 1
  res
    .writeHead(200, {
      'content-type': name.endsWith('.xml') ? 'application/xml' : 'application/octet-stream',
      'cache-control': 'no-store',
      'content-length': file.length,
    })
    .end(file)
})
async function exercise(scenario) {
  mode = scenario
  fs.rmSync(root + '/event', { force: true })
  const checks = scenario === 'valid' ? ['--scheduled'] : ['-SUEnableAutomaticChecks', 'NO']
  app = spawn(contents + '/MacOS/DayfoldFixture', ['-AppleLanguages', '(en)', ...checks], {
    stdio: 'inherit',
  })
  const end = Date.now() + 60000
  let event = ''
  while (Date.now() < end) {
    if (fs.existsSync(root + '/event')) event = fs.readFileSync(root + '/event', 'utf8')
    if (event === 'relaunched' || event.startsWith('rejected ')) break
    await delay(120)
  }
  console.log(scenario, event)
  if (mode === 'valid') assert.equal(event, 'relaunched')
  else if (mode === 'feed') assert.match(event, /^rejected SUSparkleErrorDomain 1000 .*improperly signed/)
  else assert.match(event, /^rejected SUSparkleErrorDomain 4005 .*improperly signed/)
  assert.equal(run('plutil', '-extract', 'CFBundleVersion', 'raw', plist), mode === 'valid' ? '2' : '1')
  await delay(300)
}
async function test() {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const prefix = 'http://127.0.0.1:' + server.address().port + '/'
  fs.mkdirSync(contents + '/MacOS', { recursive: true })
  fs.mkdirSync(contents + '/Frameworks')
  fs.mkdirSync(root + '/feed')
  fs.copyFileSync('App/Info.plist', plist)
  set('CFBundleName', 'DayfoldFixture')
  set('CFBundleExecutable', 'DayfoldFixture')
  set('CFBundleIdentifier', identifier)
  set('SUFeedURL', prefix + 'appcast.xml')
  set('SUPublicEDKey', asBase64(publicKey.export({ format: 'jwk' }).x))
  run('ditto', sparkle + '/Sparkle.framework', contents + '/Frameworks/Sparkle.framework')
  run(
    'swiftc',
    '-parse-as-library',
    '-F',
    sparkle,
    '-framework',
    'Sparkle',
    '-Xlinker',
    '-rpath',
    '-Xlinker',
    '@executable_path/../Frameworks',
    'tests/Upgrade.swift',
    '-o',
    contents + '/MacOS/DayfoldFixture',
  )
  for (const version of ['2', '1']) {
    set('CFBundleVersion', version)
    run('codesign', '-s', '-', '-f', installed)
    if (version === '2') {
      run(
        'hdiutil',
        'create',
        '-quiet',
        '-format',
        'UDZO',
        '-srcfolder',
        installed,
        root + '/feed/Dayfold-Mac.dmg',
      )
      execFileSync(
        sparkle + '/bin/generate_appcast',
        ['--ed-key-file', '-', '--maximum-deltas', '0', '--download-url-prefix', prefix, root + '/feed'],
        { input: asBase64(privateKey.export({ format: 'jwk' }).d) + '\n' },
      )
    }
  }
  for (const scenario of ['feed', 'image', 'valid']) await exercise(scenario)
  run('codesign', '--verify', '--deep', '--strict', installed)
  console.log('Passed scheduled update offer, signed installation, relaunch and tamper rejection')
}
test()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    server.close()
    if (app && app.exitCode === null) app.kill()
    fs.rmSync(root, { recursive: true, force: true })
  })
