const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-browser-'))
const http = require('node:http')
const { createService } = require('../src/service.cts')
const { createBrowser } = require('../src/browser/index.cts')
const secret = 'Aa1!' + crypto.randomBytes(18).toString('hex')
const { fixture, launchClient } = require('./helper.cjs')
const origin = 'http://127.0.0.1:29576'
const keys = []
let app, b, page
const fixtures = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/example') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end('<title>Fixture</title>Local test site')
  }
  const file = { '/scroll': 'scroll.html', '/fixture': 'fixture.html' }[req.url]
  if (!file) return res.writeHead(404).end()
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(fs.readFileSync(path.join(__dirname, 'fixtures', file)))
})
async function launch() {
  const services = [
    { name: 'Fixture', host: '127.0.0.1', port: fixtures.address().port, quick: true },
  ]
  const { tools, defaults } = require('../src/config.cts')
  const bin = tools({ ...defaults, browser: { enabled: true } })
  app = createService({
    origin,
    services,
    security: await fixture(secret, path.join(tmp, 'security.sqlite')),
    browser: createBrowser(path.join(tmp, 'profile'), { ...bin, services, reservedPorts: [29576] }),
    terminal: (socket) =>
      socket.on('message', (data) => {
        const msg = JSON.parse(data)
        if (msg.type === 'input') keys.push(msg.text)
        if (msg.type === 'resize' && !socket.greeted) {
          socket.greeted = true
          socket.send('CopyTest')
        }
      }),
  })
  await new Promise((resolve, reject) =>
    app.server.once('error', reject).listen(29576, '127.0.0.1', resolve)
  )
}
async function run() {
  await new Promise((resolve) => fixtures.listen(0, '127.0.0.1', resolve))
  const local = '127.0.0.1:' + fixtures.address().port
  await launch()
  b = await launchClient()
  page = await b.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error('page error', e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 100))
  })
  page.setDefaultTimeout(8000)
  await page.goto(origin + '/desk/')
  await page.fill('#username', 'tester')
  await page.fill('#key', secret)
  await page.click('#login button')
  await page.waitForSelector('#status.good')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  await page.waitForFunction(() =>
    document.querySelector('.xterm-rows').textContent.includes('CopyTest')
  )
  const box = await page.locator('.xterm-screen').boundingBox()
  await page.mouse.move(box.x + 1, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 103, box.y + 8, { steps: 10 })
  await page.mouse.up()
  await page.waitForFunction(() => document.querySelector('#note').textContent.includes('已复制'))
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).trim(), 'CopyTest')
  console.log('selection auto-copy ok')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+c')
  await page.click('#chrome')
  await page.waitForSelector('#screen')
  assert.deepEqual(keys, ['\n', '\n', '\r', '\x03'])
  await page.waitForSelector('#quick button')
  assert.equal(await page.locator('#engine option').count(), 2)
  assert.equal(await page.inputValue('#engine'), 'home')
  console.log('terminal keyboard, browser login and search options ok')
  const go = async (url) => {
    await page.fill('#address', url)
    await page.press('#address', 'Enter')
  }
  const title = async (text) =>
    page.waitForFunction(
      (s) => document.querySelector('#tabs .active button')?.textContent === s,
      text
    )
  async function checkFit(label) {
    await page.waitForTimeout(700)
    const dims = await page.evaluate(() => {
      const s = document.querySelector('#screen'),
        box = document.querySelector('#stage')
      return [
        [s.width, s.height],
        [box.clientWidth, box.clientHeight],
      ]
    })
    assert.deepEqual(dims[0], dims[1], label + ' ' + JSON.stringify(dims))
    console.log(label, dims[0].join('x'))
  }
  async function color(channel) {
    await page.waitForFunction(
      (c) => {
        const canvas = document.querySelector('#screen')
        const rgb = canvas.getContext('2d').getImageData(60, 60, 1, 1).data
        // Wide-gamut Chrome captures can map CSS green to RGB(118, 251, 76).
        // Require a bright, dominant primary so stale frames still fail the test.
        const other = Math.max(rgb[(c + 1) % 3], rgb[(c + 2) % 3])
        return rgb[c] > 200 && rgb[c] - other > 120
      },
      channel,
      { timeout: 3500 }
    )
  }
  await go(local + '/scroll')
  await title('Scroll')
  await color(0)
  await page.click('#addTab')
  await page.waitForFunction(() => document.querySelectorAll('#tabs>div').length === 2)
  for (let i = 0; i < 3; i++) {
    if (i) {
      await page.click('#tabs>div:last-child button:first-child')
      await page.waitForSelector('#welcome')
      if (i === 1) await page.click('#full')
      if (i === 2) await page.click('#full')
    }
    await page.click('#tabs>div:first-child button:first-child')
    await page.waitForSelector('#welcome', { state: 'hidden' })
    await color(i ? 1 : 0)
    await page.hover('#screen')
    await page.mouse.wheel(0, 450)
    await title('Scrolled')
    await color(2)
    await page.mouse.wheel(0, -1000)
    await title('Top')
    await color(0)
    await page.click('#screen', { position: { x: 100, y: 100 } })
    await title('Clicked')
    await color(1)
  }
  await page.click('#tabs>div:last-child button:last-child')
  console.log('tab switch scroll, reverse and click pixels ok')
  if (process.env.CHECK_GOOGLE === '1' || process.argv.includes('--google')) {
    await page.selectOption('#engine', 'home')
    await go('hello')
    await page.waitForFunction(() =>
      document.querySelector('#address').value.includes('google.com/')
    )
    await page.waitForTimeout(2300)
    const url = new URL(await page.inputValue('#address'))
    console.log('Google', url.pathname, await page.textContent('#tabs .active button:first-child'))
    assert.equal(url.pathname, '/search')
    assert.equal(url.searchParams.get('q'), 'hello')
    assert.equal(await page.isVisible('#searchHelp'), false)
    await checkFit('Google initial')
    await page.click('#addTab')
    await page.waitForFunction(() => document.querySelectorAll('#tabs>div').length === 2)
    await page.click('#tabs>div:first-child button:first-child')
    await page.waitForFunction(() =>
      document.querySelector('#address').value.includes('google.com/')
    )
    await checkFit('Google switch back')
    const pixels = () => page.evaluate(() => document.querySelector('#screen').toDataURL())
    const initial = await pixels()
    await page.hover('#screen')
    await page.mouse.wheel(0, 640)
    await page.waitForTimeout(950)
    assert.notEqual(await pixels(), initial, 'Google scroll should update the actual canvas')
    await page.mouse.wheel(0, -1000)
    await page.waitForTimeout(700)
    console.log('Google scroll pixels changed')
    await page.click('#tabs>div:last-child button:last-child')
    if (process.env.SNAPSHOT)
      await page.locator('#screen').screenshot({ path: process.env.SNAPSHOT + '.google.png' })
  }
  await go(local + '/example')
  await title('Fixture')
  console.log('local site ok')
  await page.click('#addTab')
  await page.waitForFunction(() => document.querySelectorAll('#tabs>div').length === 2)
  await go('http://127.0.0.1:29576')
  await page.waitForSelector('#toast')
  assert.match(await page.textContent('#toast'), /端口/)
  await go(local + '/fixture')
  await title('Test')
  await page.click('#screen', { position: { x: 35, y: 22 } })
  await page.keyboard.type('abc')
  await page.keyboard.insertText('中文')
  await title('abc中文')
  await page.keyboard.down('Shift')
  await page.keyboard.press('KeyA')
  await page.keyboard.press('Digit1')
  await page.keyboard.up('Shift')
  await title('abc中文A!')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('xyz')
  await title('xyz')
  await page.locator('#ime').evaluate((ime) => {
    ime.dispatchEvent(new CompositionEvent('compositionstart'))
    ime.value = 'pin'
    ime.dispatchEvent(
      new InputEvent('input', { inputType: 'insertCompositionText', isComposing: true })
    )
    ime.value = '拼'
    ime.dispatchEvent(new CompositionEvent('compositionend', { data: '拼' }))
    ime.dispatchEvent(new InputEvent('input', { inputType: 'insertFromComposition', data: '拼' }))
  })
  await page.keyboard.type('z')
  await title('xyz拼z')
  console.log('text ok')
  await page.click('#screen', { position: { x: 30, y: 60 } })
  await page.waitForSelector('#transferBtn')
  const file = page.waitForEvent('filechooser')
  await page.click('#transferBtn')
  await (
    await file
  ).setFiles({ name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('sample') })
  await title('sample.txt')
  console.log('upload ok')
  await page.waitForTimeout(350)
  await page.click('#screen', { position: { x: 25, y: 97 } })
  await page.waitForSelector('#transferBtn')
  const dl = page.waitForEvent('download')
  await page.click('#transferBtn')
  const download = await dl
  assert.equal(fs.readFileSync(await download.path(), 'utf8'), 'hello')
  console.log('download ok')
  await page.click('#full')
  await page.waitForFunction(() => document.querySelector('#screen').width > 1100)
  await page.click('#full')
  await page.click('#hideChrome')
  await page.click('#chrome')
  await page.waitForSelector('#screen')
  await title('sample.txt')
  await page.click('#reload')
  await title('restored')
  await page.click('#tabs>div:first-child button:first-child')
  await title('Fixture')
  await page.click('#tabs>div:last-child button:last-child')
  await page.waitForFunction(() => document.querySelectorAll('#tabs>div').length === 1)
  await checkFit('static page after tab switch')
  await page.setViewportSize({ width: 1260, height: 808 })
  await checkFit('resize split')
  await page.click('#full')
  await checkFit('fullscreen')
  await page.click('#full')
  await checkFit('return split')
  console.log('reconnect tabs ok')
  await go(String(fixtures.address().port))
  await title('Fixture')
  assert.equal(await page.locator('#toggle').count(), 0)
  console.log('configured service in same browser ok')
  if (process.env.SNAPSHOT)
    await page.screenshot({
      path: process.env.SNAPSHOT.match(/\.(png|jpe?g)$/i)
        ? process.env.SNAPSHOT
        : process.env.SNAPSHOT + '.png',
    })
  await page.click('#tabs button:last-child')
  await page.waitForFunction(
    () => document.querySelector('#tabs button')?.textContent === '新标签页'
  )
  await go(local + '/fixture')
  await title('restored')
  console.log('last tab ok')
  await page.click('#hideChrome')
  await page.close()
  await app.stop()
  await launch()
  page = await b.newPage()
  page.setDefaultTimeout(9000)
  await page.goto(origin + '/desk/')
  await page.fill('#username', 'tester')
  await page.fill('#key', secret)
  await page.click('#login button')
  await page.click('#chrome')
  await page.waitForSelector('#screen')
  await title('restored')
  console.log('storage persisted')
  await page.click('#security')
  await page.waitForSelector('#devices .securityRow')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal(await page.isVisible('#settings'), false)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForSelector('#settings')
  await page.click('#changePassword')
  await page.fill('#currentPassword', secret)
  for (const f of ['newPassword', 'confirmPassword']) await page.fill('#' + f, 'NoSymbol01')
  await page.click('#verifyAction .primary')
  assert.match(await page.textContent('#actionError'), /特殊字符/)
  const next = 'Aa1!' + crypto.randomBytes(3).toString('hex')
  await page.fill('#newPassword', next)
  await page.fill('#confirmPassword', next)
  await page.click('#verifyAction .primary')
  await page.waitForSelector('#username')
  console.log('privacy cover and password change ok')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    await b?.close()
    await app?.stop()
    fixtures.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  })
