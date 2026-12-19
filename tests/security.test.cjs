const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { openStore } = require('../src/security/store')
const { credentials, initialize } = require('../src/security/password')
const { createLimits } = require('../src/security/limits')
const { redact, displayUrl } = require('../src/security/redact')
test('account creation and password changes survive restart', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-login-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'security.sqlite')
  let { db } = openStore(file)
  await initialize(db, 'tester', 'first-test-password')
  await assert.rejects(initialize(db, 'tester', 'new-test-password'))
  let account = credentials(db)
  assert.equal(await account.verify('other', 'first-test-password'), false)
  assert.equal(await account.verify('tester', 'first-test-password'), true)
  await account.change('new-test-password')
  db.close()
  ;({ db } = openStore(file))
  account = credentials(db)
  assert.equal(await account.verify('tester', 'first-test-password'), false)
  assert.equal(await account.verify('tester', 'new-test-password'), true)
  db.close()
})
test('progressive throttling persists and clears', () => {
  const { db } = openStore()
  const l = createLimits(db)
  let now = Date.now()
  for (let n = 1; n <= 20; n++) {
    const delay = l.failed('127.0.0.1', now)
    if (n === 6) assert.equal(delay, 300000)
    if (n === 10) assert.equal(delay, 1800000)
    if (n === 20) assert.equal(delay, 86400000)
    assert.equal(createLimits(db).retry('127.0.0.1', now), delay)
    now += delay + 10000
  }
  assert.equal(l.blocked().length, 1)
  l.clear('127.0.0.1')
  assert.equal(l.blocked().length, 0)
  db.close()
})
test('mask known credentials without changing regular text', () => {
  assert.equal(
    displayUrl('https://u:p@example.org/?q=abc&token=test#code=1234'),
    'https://***@example.org/?q=abc&token=***#code=***'
  )
  assert.equal(redact('password=abc Bearer xyz\r\n'), 'password=*** Bearer ***\r\n')
  assert.equal(redact('hello 你好'), 'hello 你好')
})
