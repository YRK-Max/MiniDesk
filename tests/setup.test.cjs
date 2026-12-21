const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync, execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { paths, defaults, validate, load, root } = require('../src/config.cts')
const { openStore } = require('../src/security/store.cts')
const { createService } = require('../src/service.cts')
const { once } = require('node:events')
const { plist } = require('../scripts/agent')
test('strict configuration and safe defaults', () => {
  const c = validate(defaults)
  assert.equal(c.origin, 'http://127.0.0.1:8750')
  assert.equal(c.files.enabled, false)
  assert.equal(c.browser.enabled, false)
  assert.equal(
    validate({ ...defaults, server: { port: 3100, origin: null } }).origin,
    'http://127.0.0.1:3100'
  )
  for (const origin of [
    'http://example.org',
    'https://example.org/desk/',
    'https://a:b@example.org',
  ])
    assert.throws(() => validate({ ...defaults, server: { port: 8750, origin } }))
  assert.throws(() => validate({ ...defaults, files: { enabled: true, roots: [] } }))
  assert.throws(() =>
    validate({
      ...defaults,
      files: { enabled: true, roots: [{ name: 'home', path: os.homedir() }] },
    })
  )
  assert.throws(() => validate({ ...defaults, password: 'plaintext' }))
  const disk = path.parse(root).root
  const withFolder = (folder) =>
    validate({ ...defaults, files: { enabled: true, roots: [{ name: disk, path: folder }] } })
  assert.throws(() => withFolder(disk), /根目录/)
  assert.throws(() => withFolder(disk + 'folder' + path.sep + '..'), /根目录/)
  assert.throws(() => withFolder(root))
  assert.throws(() => withFolder(paths().dir))
  assert.throws(() => paths(root))
})
test('clean setup, permissions, disabled modules and live local password reset', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'md-setup-'))
  const dir = path.join(parent, 'state')
  const target = paths(dir)
  const run = (name, input, args = []) =>
    spawnSync(process.execPath, ['scripts/' + name + '.js', '--password-stdin', ...args], {
      input,
      encoding: 'utf8',
      env: { ...process.env, MINIDESK_HOME: dir },
    })
  const secret = () => 'Aa1!' + randomBytes(24).toString('hex')
  const first = secret(),
    next = secret()
  const setup = () => run('setup', first, ['--username', 'tester', '--port', '29582'])
  try {
    assert.throws(() => load(target))
    const r = setup()
    assert.equal(r.status, 0, r.stderr)
    assert.notEqual(setup().status, 0)
    for (const file of [target.database, target.file]) {
      if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
      assert.equal(fs.readFileSync(file).includes(first), false)
    }
    if (process.platform === 'win32') {
      const { powershell } = require('../src/platform.cts')
      assert.equal(
        powershell(
          `
        $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl=Get-Acl -LiteralPath $env:MD_PATH
        $acl.AreAccessRulesProtected -and ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq $sid.Value)
      `,
          { MD_PATH: dir }
        ),
        'True'
      )
    }
    const raw = JSON.parse(fs.readFileSync(target.file))
    const disk = { name: 'Disk', path: path.parse(dir).root }
    const folder = { name: 'Shared', path: path.join(parent, 'share') }
    for (const roots of [[disk], [disk, folder]]) {
      fs.writeFileSync(target.file, JSON.stringify({ ...raw, files: { enabled: true, roots } }))
      assert.deepEqual(load(target).files, { enabled: roots.length === 2, roots: roots.slice(1) })
    }
    fs.writeFileSync(target.file, JSON.stringify(raw))
    const c = load(target)
    if (process.platform === 'darwin')
      execFileSync('/usr/bin/plutil', ['-lint', '-'], { input: plist(target).content })
    const app = createService({
      origin: c.origin,
      security: { store: openStore(target.database) },
      terminal() {},
    })
    app.server.listen(c.server.port, '127.0.0.1')
    await once(app.server, 'listening')
    try {
      let cookie = ''
      const post = (route, body = {}) =>
        fetch(c.origin + '/desk/' + route, {
          method: 'POST',
          headers: { cookie, origin: c.origin },
          body: JSON.stringify(body),
        })
      const login = (password) => post('login', { username: 'tester', password })
      const signed = await login(first)
      assert.equal(signed.status, 200)
      cookie = signed.headers.get('set-cookie').split(';')[0]
      assert.equal((await signed.json()).workspace.browser, false)
      assert.equal((await post('files-enable', { password: first })).status, 403)
      assert.equal((await post('files/roots')).status, 403)
      assert.equal(run('reset-password', next).status, 0)
      assert.equal((await post('check')).status, 403)
      assert.equal((await login(first)).status, 403)
      assert.equal((await login(next)).status, 200)
    } finally {
      await app.stop()
    }
  } finally {
    fs.rmSync(parent, { recursive: true, force: true })
  }
})
