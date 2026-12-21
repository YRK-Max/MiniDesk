const test = require('node:test')
const assert = require('node:assert/strict')
const { previewMetrics, connection } = require('../src/connection.cts')
const { readMessage } = require('../src/channel.cts')
const profile = () => ({ scale: 1, quality: 83, fps: 20 })
test('preview rates use elapsed time, age out after five samples and reset on reconnect', () => {
  let now = 0
  const stream = previewMetrics(profile, () => now)
  assert.equal(stream.read().fps, null)
  stream.sent(1000)
  stream.sent(2000)
  stream.acknowledged(22)
  stream.acknowledged(28)
  now = 2000
  stream.sample()
  assert.deepEqual(stream.read(), { fps: 1, kbps: 12, ackMs: 25, profile: profile() })
  assert.equal(previewMetrics(profile).read().ackMs, null)
  for (let i = 0; i < 5; i++) {
    now += 1000
    stream.sample()
  }
  assert.deepEqual(stream.read(), { fps: 0, kbps: 0, ackMs: null, profile: profile() })
})
test('diagnostics ignore other sessions and disconnected sockets', () => {
  const session = { edge: { mode: 'ssh', source: { verified: () => true } } }
  const view = { session, route: '/desk/view', readyState: 1, preview: previewMetrics(profile) }
  const term = { session, route: '/desk/term', readyState: 1 }
  const report = connection(
    session,
    [
      { ...view, session: {} },
      { ...term, readyState: 3 },
    ],
    false
  )
  assert.deepEqual(report, { mode: 'ssh', verified: true, terminal: false, preview: null })
  assert.deepEqual(connection(session, [view, term], false), {
    ...report,
    terminal: true,
    preview: view.preview.read(),
  })
})
test('channel envelopes require string message types and keep payloads untouched', () => {
  for (const input of ['null', '3', '{}', '[]', '{"type":false}'])
    assert.equal(readMessage(input), null)
  assert.throws(() => readMessage('{'), SyntaxError)
  const message = { type: 'input', text: '中文\r\n' }
  assert.deepEqual(readMessage(Buffer.from(JSON.stringify(message))), message)
})
