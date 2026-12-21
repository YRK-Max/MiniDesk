const test = require('node:test')
const assert = require('node:assert/strict')
const { fixture } = require('./helper.cjs')
const { createAuth } = require('../src/auth.cts')
const { rect } = require('../src/browser/encoder.cts')
const { size } = require('../src/browser/index.cts')
const { serve } = require('../src/assets.cts')
test('production cookie and session lifecycle', async () => {
  const auth = createAuth({ secure: true, ...(await fixture('example-password-testA1!')) })
  const req = {
    url: '/desk/login',
    headers: {},
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(
        JSON.stringify({ username: 'tester', password: 'example-password-testA1!' })
      )
    },
  }
  let cookie
  await auth.api(
    req,
    {
      setHeader(k, v) {
        cookie = v
      },
      writeHead(n) {
        assert.equal(n, 200)
        return this
      },
      end() {},
    },
    { device: 'test', source: '127.0.0.1' }
  )
  assert.match(cookie, /^__Host-minidesk=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict;/)
  req.headers.cookie = 'other=1; ' + cookie.split(';')[0]
  const user = auth.get(req)
  assert.ok(user)
  assert.equal(auth.valid(user, user.active + 900000), false)
  assert.equal(auth.get(req), null)
  auth.close()
})
test('private files cannot be served', () => {
  for (const path of [
    'key.sha256',
    'data/security.sqlite',
    'app.log',
    'server.js',
    'src/config.cts',
    'src/terminal.cts',
    'app.ts',
    'setup.ts',
    'public/shared.ts',
    'remote-status.ts',
    'src/security/password.cts',
    '../key.sha256',
    'tests/browser.cjs',
  ])
    assert.equal(serve('/desk/' + path, {}), false)
})
test('unchanged pixels skip a frame, changes include the right edge', () => {
  const w = 65,
    h = 8
  const a = Buffer.alloc(w * h * 3),
    b = Buffer.from(a)
  assert.equal(rect(a, b, w, h), null)
  a[a.length - 1] = 1
  const patch = rect(a, b, w, h)
  assert.equal(patch.top, h - 1)
  assert.equal(patch.left + patch.width, w)
  assert.deepEqual(rect(a, null, w, h), { left: 0, top: 0, width: w, height: h })
})
test('fit maintains aspect ratio', () => {
  assert.deepEqual(size({ width: 720, height: 714 }), { width: 720, height: 714 })
  assert.deepEqual(size({ width: 3840, height: 2160 }), { width: 1920, height: 1080 })
})
