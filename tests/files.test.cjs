const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { fixture, launchClient } = require('./helper.cjs')
const { once } = require('node:events')
const { execFileSync } = require('node:child_process')
function unzip(file, entry) {
  if (process.platform !== 'win32')
    return execFileSync('unzip', entry ? ['-p', file, entry] : ['-Z1', file]).toString()
  return require('../src/platform').powershell(
    `
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $zip=[IO.Compression.ZipFile]::OpenRead($env:MD_ZIP)
 try {
 if ($env:MD_ENTRY) {
   $reader=[IO.StreamReader]::new($zip.GetEntry($env:MD_ENTRY).Open())
   try { $reader.ReadToEnd() } finally { $reader.Dispose() }
 } else { $zip.Entries.FullName }
 } finally { $zip.Dispose() }`,
    { MD_ZIP: file, MD_ENTRY: entry || '' }
  )
}
const { createService } = require('../src/service')
const { inspect, openChecked } = require('../src/files/access')
const { range } = require('../src/files/download')
const { prepare } = require('../src/files/listing')
const port = 29579,
  origin = 'http://127.0.0.1:' + port
const password = 'fixture-only-passwordA1!'
function fileFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-files-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const root = path.join(fs.realpathSync(dir), 'root')
  fs.mkdirSync(path.join(root, 'folder', 'empty'), { recursive: true })
  fs.writeFileSync(path.join(root, 'folder', 'file.txt'), 'nested')
  fs.writeFileSync(path.join(root, 'folder', '.env'), 'hidden')
  fs.writeFileSync(path.join(root, 'folder', 'private.pem'), 'hidden')
  fs.writeFileSync(path.join(root, 'empty.txt'), '')
  fs.writeFileSync(path.join(root, '报告 1.txt'), '0123456789')
  fs.writeFileSync(path.join(dir, 'outside'), 'private')
  fs.symlinkSync(
    dir,
    path.join(root, 'folder', 'outside'),
    process.platform === 'win32' ? 'junction' : 'dir'
  )
  fs.linkSync(path.join(dir, 'outside'), path.join(root, 'folder', 'hardlink'))
  return { root, dir }
}
test('blocked names, symlinks, hardlinks and replacement after selection', async (t) => {
  const { root } = fileFixture(t)
  for (const parts of [
    ['..'],
    ['folder/outside'],
    ['folder', 'outside'],
    ['folder', 'hardlink'],
    ['folder', 'private.pem'],
    ['folder', '.env'],
    ['folder', '..'],
  ])
    await assert.rejects(inspect(root, parts), { status: 403 })
  const file = await inspect(root, ['empty.txt'])
  fs.writeFileSync(file.file, 'changed')
  await assert.rejects(openChecked(file), { status: 409 })
  const job = await prepare(await inspect(root, []), ['folder'])
  assert.deepEqual(job.items.map((i) => i.relative).sort(), [
    'folder',
    'folder/empty',
    'folder/file.txt',
  ])
})
test('single byte ranges', () => {
  assert.deepEqual(range('bytes=-3', 10), { start: 7, end: 9 })
  assert.deepEqual(range('bytes=3-', 10), { start: 3, end: 9 })
  for (const h of ['bytes=1-0', 'bytes=-', 'bytes=11-', 'bytes=0-4,6-7'])
    assert.throws(() => range(h, 10), { status: 416 })
})
test('file verification, download resume, session boundaries and audit', async (t) => {
  const { root } = fileFixture(t)
  const app = createService({
    origin,
    security: await fixture(password),
    fileRoots: [{ name: 'test', path: root }],
    browser: { async shutdown() {} },
  })
  app.server.listen(port, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  let cookie = ''
  const post = (route, data = {}) =>
    fetch(origin + '/desk/' + route, {
      method: 'POST',
      headers: { cookie, origin },
      body: JSON.stringify(data),
    })
  const get = (url, headers = {}) =>
    fetch(origin + '/desk/' + url, { headers: { cookie, ...headers } })
  const login = async () => {
    const r = await post('login', { username: 'tester', password })
    cookie = r.headers.get('set-cookie').split(';')[0]
  }
  assert.equal((await post('files/roots')).status, 401)
  await login()
  assert.equal((await post('files/roots')).status, 403)
  assert.equal((await post('files-enable', { password: 'wrong' })).status, 403)
  assert.equal((await post('files-enable', { password })).status, 204)
  const data = { root: 0, parts: [], names: ['报告 1.txt'] }
  const { url } = await (await post('files/prepare', data)).json()
  let r = await get(url, { range: 'bytes=2-6' })
  assert.equal(r.status, 206)
  assert.equal(r.headers.get('content-range'), 'bytes 2-6/10')
  assert.equal(await r.text(), '23456')
  assert.equal((await get(url, { range: 'bytes=100-' })).status, 416)
  assert.equal(await (await get(url)).text(), '0123456789')
  const job = await (await post('files/prepare', { ...data, names: ['empty.txt'] })).json()
  assert.equal(await (await get(job.url)).text(), '')
  const info = await (await post('security')).json()
  assert.ok(info.events.some((e) => e.action.includes('文件下载完成')))
  assert.ok(!JSON.stringify(info).includes('报告'))
  const first = cookie
  cookie = ''
  await login()
  await post('files-enable', { password })
  assert.equal((await get(url)).status, 404)
  cookie = first
  fs.writeFileSync(path.join(root, 'large.bin'), '')
  fs.truncateSync(path.join(root, 'large.bin'), 32 * 1024 * 1024)
  const large = await (await post('files/prepare', { ...data, names: ['large.bin'] })).json()
  const full = await get(large.url)
  let received = 0
  for await (const chunk of full.body) received += chunk.length
  assert.equal(received, 32 * 1024 * 1024)
  r = await get(large.url)
  assert.equal(r.status, 200)
  await post('logout')
  await assert.rejects(r.arrayBuffer())
  assert.equal((await get(url)).status, 401)
})
test('Chrome file panel, native downloads and filtered ZIP', async (t) => {
  const { root } = fileFixture(t)
  const url = 'http://127.0.0.1:29580'
  const app = createService({
    origin: url,
    security: await fixture(password),
    fileRoots: [{ name: '测试', path: root }],
    browser: { async shutdown() {} },
    terminal() {},
  })
  app.server.listen(29580, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.stop())
  const b = await launchClient()
  t.after(() => b.close())
  const page = await b.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(url + '/desk/')
  await page.fill('#username', 'tester')
  await page.fill('#key', password)
  await page.click('#login button')
  await page.click('#files')
  await page.fill('#filePassword', password)
  await page.click('#fileVerify button')
  await page.click('.fileEntry')
  await page.waitForSelector('#fileRows tr:has-text("file.txt")')
  assert.equal(await page.locator('#fileRows tr').count(), 2)
  await page.click('#fileUp')
  await page.waitForSelector('.fileEntry')
  await page.fill('#fileSearch', '报告')
  assert.equal(await page.locator('#fileRows tr').count(), 1)
  const save = async (selector) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(selector)])
    assert.equal(await d.failure(), null)
    return d
  }
  const single = await save('#fileRows button')
  assert.equal(single.suggestedFilename().normalize(), '报告 1.txt')
  assert.equal(fs.readFileSync(await single.path(), 'utf8'), '0123456789')
  await page.fill('#fileSearch', '')
  await page.selectOption('#fileOrder', 'largest')
  assert.equal(
    await page.locator('#fileRows tr:first-child td:nth-child(2)').innerText(),
    '报告 1.txt'
  )
  const folderZip = await save('#fileRows tr:has(.fileEntry) td:last-child button')
  assert.equal(folderZip.suggestedFilename(), 'folder.zip')
  assert.equal(unzip(await folderZip.path(), 'folder/file.txt'), 'nested')
  await page.click('#fileAll')
  const multi = await save('#fileSave')
  const zip = await multi.path()
  assert.equal(unzip(zip, 'folder/file.txt'), 'nested')
  const list = unzip(zip)
  assert.ok(list.includes('folder/empty/'))
  assert.ok(!/private|outside|hardlink|\.env/.test(list))
  await page.click('#fileClose')
  await page.click('#files')
  await page.waitForSelector('.fileEntry')
  assert.equal(await page.isVisible('#filePassword'), false)
})
test('disk root permits regular downloads and excludes runtime data from listing, paths and ZIPs', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-disk-')))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dataDir = path.join(dir, 'state')
  fs.mkdirSync(dataDir)
  fs.writeFileSync(path.join(dataDir, 'config.json'), 'private')
  fs.writeFileSync(path.join(dir, 'public.txt'), 'ok')
  const disk = path.parse(dir).root
  const parts = path.relative(disk, dir).split(path.sep)
  const parent = await inspect(disk, parts, { dataDir })
  const { list } = require('../src/files/listing')
  assert.deepEqual(
    (await list(parent)).map((e) => e.name),
    ['public.txt']
  )
  const job = await prepare(parent, ['public.txt'])
  const handle = await openChecked(job.items[0])
  try {
    assert.equal(await handle.readFile('utf8'), 'ok')
  } finally {
    await handle.close()
  }
  await assert.rejects(inspect(disk, [...parts, 'state', 'config.json'], { dataDir }), {
    status: 403,
  })
  await assert.rejects(prepare(parent, ['state']), { status: 403 })
  const zip = await prepare(await inspect(disk, parts.slice(0, -1), { dataDir }), [parts.at(-1)])
  assert.equal(zip.items.length, 2)
  if (process.platform !== 'win32') await assert.rejects(inspect('/', ['dev']), { status: 403 })
})
