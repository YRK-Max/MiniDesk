const test = require('node:test')
const assert = require('node:assert/strict')
const { readdirSync } = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { serve } = require('../src/assets.cts')
const { createLog } = require('../src/log.cts')

test('browser modules are valid JavaScript and use only public module paths', () => {
  const routes = new Set(['/desk/frame-codec.mjs', '/desk/password-policy.mjs'])
  const scripts = readdirSync(join(__dirname, '../public')).filter((file) => file.endsWith('.ts'))
  for (const file of scripts) routes.add('/desk/' + file.slice(0, -3) + '.js')
  assert.ok(routes.has('/desk/app.js') && routes.has('/desk/setup.js'))
  for (const file of scripts) {
    const script = '/desk/' + file.slice(0, -3) + '.js'
    assert.equal(serve('/desk/' + file, {}), false)
    let source, contentType
    assert.equal(
      serve(script, {
        setHeader(k, v) {
          if (k === 'Content-Type') contentType = v
        },
        end(s) {
          source = s
        },
      }),
      true
    )
    assert.match(contentType, /^text\/javascript/)
    assert.doesNotMatch(source, /\brequire\(|\.cts['"]|\bimport type\b/)
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: source,
      stdio: 'pipe',
    })
    for (const [, url] of source.matchAll(/(?:from\s*|import\(\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(
        url.startsWith('./') && routes.has('/desk/' + url.slice(2)),
        script + ' imports ' + url
      )
    }
  }
})

test('service events contain only operational fields and safe error codes', () => {
  const entries = []
  const log = createLog((line) => entries.push(JSON.parse(line)))
  const secret = 'example-sensitive-string'
  log.failure(
    'files.root_unavailable',
    Object.assign(new Error(secret), { path: secret, code: 'EACCES' })
  )
  log.failure('account.request_failed', Object.assign(new Error(secret), { code: secret }))
  log.check({ https: true, ws: true, source: false, sourceHint: secret, origin: secret })
  log.source(null)
  log.retry(2000)
  log.roots(2, 2)
  assert.equal(JSON.stringify(entries).includes(secret), false)
  assert.equal(entries[0].code, 'EACCES')
  assert.equal(entries[1].code, 'Error')
  assert.equal(entries[2].level, 'warn')
  assert.equal(entries[3].verified, false)
  assert.equal(entries[4].delayMs, 2000)
  assert.equal(entries[5].level, 'info')
  for (const row of entries) assert.ok(Number.isFinite(Date.parse(row.time)))
})

test('public scripts negotiate gzip and revalidate using the content tag', () => {
  function request(headers) {
    const result = {
      statusCode: 200,
      setHeader(k, v) {
        this[k] = v
      },
      end(body) {
        this.body = body
      },
    }
    assert.ok(serve('/desk/xterm.js', result, headers))
    return result
  }
  const raw = request({ 'accept-encoding': 'br, gzip;q=0' })
  const compressed = request({ 'accept-encoding': 'gzip, deflate, br' })
  assert.equal(raw['Content-Encoding'], undefined)
  assert.equal(compressed['Content-Encoding'], 'gzip')
  assert.equal(compressed.Vary, 'Accept-Encoding')
  assert.equal(require('node:zlib').gunzipSync(compressed.body).toString(), raw.body)
  assert.ok(compressed.body.length < raw.body.length / 2)
  assert.equal(request({ 'if-none-match': raw.ETag }).statusCode, 304)
  assert.equal(request({ 'if-none-match': '"previous"' }).statusCode, 200)
})
