const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const sharp = require('sharp')
const { createMetrics } = require('../src/metrics.cts')
const { stream } = require('../src/browser/frames.cts')
const { encodeHeader, decodeHeader } = require('../public/frame-codec.mjs')

test('rates use measured time across five samples, failures survive idle periods', () => {
  let reading = { time: 0, cpu: 0, active: 0 }
  const m = createMetrics(() => reading)
  assert.equal(m.snapshot([]).cpu, null)
  m.sent(2500)
  m.sent(1500)
  m.acknowledged(20)
  m.acknowledged(60)
  m.skipped()
  m.failure('channel')
  reading = { time: 2000, cpu: 3000, active: 200 }
  m.sample()
  const clients = [
    { readyState: 1, route: '/desk/term' },
    { readyState: 1, route: '/desk/view' },
    { readyState: 3, route: '/desk/term' },
  ]
  assert.deepEqual(m.snapshot(clients), {
    cpu: 150,
    loop: 10,
    windowMs: 2000,
    fps: 1,
    kbps: 16,
    skipped: 1,
    ackMs: 40,
    terminals: 1,
    views: 1,
    errors: { channel: 1, encoding: 0, timeout: 0 },
  })
  for (let i = 0; i < 5; i++) {
    reading = { ...reading, time: reading.time + 1000 }
    m.sample()
  }
  const idle = m.snapshot([])
  assert.equal(idle.windowMs, 5000)
  assert.equal(idle.fps, 0)
  assert.equal(idle.ackMs, null)
  assert.equal(idle.errors.channel, 1)
  assert.equal(idle.skipped, 0)
})

test('frame protocol preserves network byte order and rejects truncated or invalid frames', () => {
  const h = encodeHeader(257, 800, 600, { left: 10, top: 20, width: 790, height: 580 })
  assert.deepEqual([...h.slice(0, 8)], [0, 0, 1, 1, 3, 32, 2, 88])
  const packet = Uint8Array.from([...h, 1])
  assert.deepEqual(decodeHeader(packet.buffer), {
    id: 257,
    w: 800,
    h: 600,
    x: 10,
    y: 20,
    width: 790,
    height: 580,
  })
  assert.throws(() => decodeHeader(h.buffer), RangeError)
  packet[12] = 255
  assert.throws(() => decodeHeader(packet.buffer), RangeError)
})

test('encoded frames record actual payload sizes, coalescing and unique acknowledgements', async (t) => {
  const socket = new EventEmitter()
  socket.readyState = 1
  socket.send = (packet) => socket.emit('packet', packet)
  socket.close = () => socket.emit('close')
  t.after(() => socket.close())
  let time = 0
  const metrics = createMetrics(() => ({ time, cpu: 0, active: 0 }))
  const frames = stream(socket, metrics)
  const image = await sharp({ create: { width: 80, height: 64, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer()
  const sent = once(socket, 'packet', { signal: AbortSignal.timeout(5000) })
  frames.push(image)
  const [packet] = await sent
  const { id, w, h } = decodeHeader(Uint8Array.from(packet).buffer)
  assert.equal(w, 80)
  assert.equal(h, 64)
  frames.push(image)
  frames.push(image)
  frames.ack(id + 1)
  time = 1000
  metrics.sample()
  assert.equal(metrics.snapshot([]).ackMs, null)
  frames.ack(id)
  time = 2000
  metrics.sample()
  const report = metrics.snapshot([])
  assert.equal(report.fps, 0.5)
  assert.equal(report.kbps, Math.round(((packet.length * 8) / 2000) * 10) / 10)
  assert.equal(report.skipped, 1)
  assert.ok(report.ackMs !== null)
})
