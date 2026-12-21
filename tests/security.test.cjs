const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { openStore } = require('../src/security/store.cts')
const { credentials, initialize } = require('../src/security/password.cts')
const { createLimits } = require('../src/security/limits.cts')
const { redact, displayUrl } = require('../src/security/redact.cts')
test('account creation and password changes survive restart', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-login-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'security.sqlite')
  let { db } = openStore(file)
  await initialize(db, 'tester', 'first-test-passwordA1!')
  await assert.rejects(initialize(db, 'tester', 'new-test-passwordA1!'))
  let account = credentials(db)
  assert.equal(await account.verify('other', 'first-test-passwordA1!'), false)
  assert.equal(await account.verify('tester', 'first-test-passwordA1!'), true)
  await account.change('new-test-passwordA1!')
  db.close()
  ;({ db } = openStore(file))
  account = credentials(db)
  assert.equal(await account.verify('tester', 'first-test-passwordA1!'), false)
  assert.equal(await account.verify('tester', 'new-test-passwordA1!'), true)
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
test('new passwords require ten characters and all four character classes', () => {
  const { validPassword } = require('../src/security/password.cts')
  assert.ok(validPassword('Aa1234567!'))
  assert.ok(validPassword('Abcdefgh1。'))
  assert.ok(validPassword('Aa1!' + 'z'.repeat(124)))
  for (const invalid of [
    'Aa123456!',
    'aa1234567!',
    'AA1234567!',
    'Aabcdefghi!',
    'Aa12345678',
    'Aa123456 7',
    'Aa1234567中',
    ' Aa1234567!',
    'Aa1234567! ',
    'Aa1234567\n!',
    'Aa1!' + 'z'.repeat(125),
    null,
  ])
    assert.equal(validPassword(invalid), false)
})
